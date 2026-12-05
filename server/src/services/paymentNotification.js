// Aplica ao pedido o estado de um pagamento do Mercado Pago (vindo do webhook).
// Regras:
// - cada pagamento muda o pedido e o estoque no máximo uma vez, mesmo com a
//   mesma notificação chegando várias vezes ou ao mesmo tempo;
// - só faz transições que a máquina de estados permite ao `webhook`;
// - pagamento aprovado com valor divergente ou sem estoque não vira `approved`:
//   vai para `stock_review` e o lojista decide (sem estorno automático).

const prisma = require('../config/database');
const { PAYABLE, canTransition, transition } = require('./orderStatus');
const { toCents } = require('./shipping');

// Status do pagamento no MP → status do pedido.
const MP_TO_ORDER = {
  approved: 'approved',
  authorized: 'approved',
  pending: 'waiting_payment',
  in_process: 'in_process',
  in_mediation: 'in_process',
  rejected: 'rejected',
  cancelled: 'cancelled',
  refunded: 'refunded',
  charged_back: 'charged_back',
};

class StockShortage extends Error {}

// Valor cobrado pelo MP em centavos: produtos + frete. No Checkout Pro o frete
// vai em `shipping_amount`, fora do `transaction_amount`.
const paidCents = (payment) =>
  toCents(payment.transaction_amount ?? 0) + toCents(payment.shipping_amount ?? 0);

function amountProblem(payment, order) {
  if (payment.currency_id && payment.currency_id !== 'BRL') return `moeda ${payment.currency_id}`;
  const paid = paidCents(payment);
  const expected = toCents(order.totalAmount);
  if (paid !== expected) return `valor pago ${paid / 100} ≠ total do pedido ${expected / 100}`;
  return null;
}

// Aprova e baixa o estoque juntos. Faltou estoque em qualquer item: nada é
// baixado (a transação volta inteira) e quem chamou manda para revisão.
async function approveWithStock(order, data) {
  return prisma.$transaction(async (tx) => {
    if (!(await transition(tx, order.id, order.status, 'approved', data))) return false;
    for (const item of order.items) {
      if (item.productId == null) continue; // produto apagado depois da compra
      const { count } = await tx.product.updateMany({
        where: { id: item.productId, stock: { gte: item.quantity } },
        data: { stock: { decrement: item.quantity } },
      });
      if (count === 0) throw new StockShortage(`sem estoque para "${item.productName}"`);
    }
    return true;
  });
}

/**
 * @param {object} payment  pagamento como o SDK devolve (`Payment.get`)
 * @returns {Promise<{ outcome: string, orderId?: string, status?: string, reason?: string }>}
 */
async function applyPayment(payment) {
  const orderId = payment.external_reference;
  const paymentId = String(payment.id);
  if (!orderId || !/^[0-9a-f-]{36}$/i.test(orderId)) return { outcome: 'sem-pedido' };

  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) return { outcome: 'pedido-inexistente', orderId };

  let target = MP_TO_ORDER[payment.status];
  if (!target) return { outcome: 'status-desconhecido', orderId, reason: payment.status };

  // Pagamento cancelado ou vencido no MP (Pix que expirou, Pix trocado por cartão)
  // não cancela o pedido: ele continua pagável e expira pela regra de 72h do
  // checkout. Só o pedido "em análise" volta a ser pagável, como recusado.
  if (target === 'cancelled') {
    if (order.status !== 'in_process') return { outcome: 'ignorado', orderId, status: order.status };
    target = 'rejected';
  }

  // Notificação de um pagamento que não é mais o do pedido (o cliente gerou outro
  // Pix depois): ignora, a não ser que ela aprove um pedido ainda pagável.
  const isCurrent = !order.paymentId || order.paymentId === paymentId;
  const approvesPayable = target === 'approved' && PAYABLE.includes(order.status);
  if (!isCurrent && !approvesPayable) {
    // Outro pagamento aprovado para um pedido que já não espera pagamento: o
    // cliente pagou duas vezes (ex.: Pix e cartão). O lojista precisa estornar.
    if (target === 'approved') {
      console.warn(`[webhook] POSSÍVEL PAGAMENTO EM DOBRO: pagamento ${paymentId} aprovado para o pedido ${orderId}, que está em "${order.status}" com o pagamento ${order.paymentId}.`);
    }
    return { outcome: 'pagamento-antigo', orderId };
  }

  const data = { paymentId };
  let reason;

  if (target === 'approved') {
    reason = amountProblem(payment, order);
    // Pago depois de cancelado, ou com valor/moeda errados: dinheiro entrou, o
    // pedido não pode ser aprovado sozinho.
    if (reason || !canTransition(order.status, 'approved', 'webhook')) {
      reason ??= `pagamento aprovado com o pedido em "${order.status}"`;
      target = 'stock_review';
    }
  }

  if (!canTransition(order.status, target, 'webhook')) {
    return { outcome: 'ignorado', orderId, status: order.status };
  }

  if (target === 'approved') {
    try {
      const done = await approveWithStock(order, data);
      return done ? { outcome: 'aplicado', orderId, status: 'approved' } : { outcome: 'concorrente', orderId };
    } catch (err) {
      if (!(err instanceof StockShortage)) throw err;
      reason = err.message;
      target = 'stock_review';
    }
  }

  const done = await transition(prisma, order.id, order.status, target, data);
  if (!done) return { outcome: 'concorrente', orderId };
  if (target === 'stock_review') {
    console.warn(`[webhook] pedido ${order.id} em revisão: ${reason}`);
  }
  return { outcome: 'aplicado', orderId, status: target, reason };
}

module.exports = { applyPayment, MP_TO_ORDER };
