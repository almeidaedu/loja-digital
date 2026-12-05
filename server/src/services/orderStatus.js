// Máquina de estados do pedido: a fonte única de quais status existem e de quem
// pode levar um pedido de um status para outro. O admin (painel) e o webhook do
// Mercado Pago passam por aqui; ninguém grava `status` sem perguntar antes.
//
//   pending ─┬─> waiting_payment ─┬─> approved ──> shipped ──> delivered
//            │                    ├─> in_process ─> approved | rejected
//            │                    └─> rejected ───> (nova tentativa de pagamento)
//            └─> cancelled
//   approved | shipped | delivered ──> refunded | charged_back
//   aprovação com problema (estoque, valor) ──> stock_review ──> approved | refunded

// Mesma ordem do enum `OrderStatus` no schema.prisma.
const STATUSES = [
  'pending', 'waiting_payment', 'in_process', 'approved', 'rejected', 'cancelled',
  'shipped', 'delivered', 'refunded', 'charged_back', 'stock_review',
];

// Pode receber (nova) tentativa de pagamento.
const PAYABLE = ['pending', 'waiting_payment', 'rejected'];
// Dinheiro recebido e mantido: entra na receita.
const PAID = ['approved', 'shipped', 'delivered'];

// Para onde o pagamento leva um pedido que ainda espera pagamento. Não inclui
// `cancelled`: pagamento cancelado no MP não cancela o pedido (ver
// `paymentNotification.js`); quem cancela é o admin ou a expiração de 72h.
const FROM_PAYMENT = ['waiting_payment', 'in_process', 'approved', 'rejected', 'stock_review'];
const REVERSALS = ['refunded', 'charged_back'];

// `admin`: o que o lojista pode fazer no painel. Nunca aprova sem pagamento.
// `webhook`: o que uma notificação do Mercado Pago pode fazer. Nunca tira um
// pedido pago de pago, a não ser por estorno ou contestação.
// `checkout`: o servidor ao gerar uma cobrança (→ aguardando) ou ao achar um
// pedido pagável vencido (→ cancelado).
const TRANSITIONS = {
  pending: { admin: ['cancelled'], webhook: FROM_PAYMENT, checkout: ['waiting_payment', 'cancelled'] },
  waiting_payment: {
    admin: ['cancelled'],
    webhook: FROM_PAYMENT.filter((s) => s !== 'waiting_payment'),
    checkout: ['cancelled'],
  },
  rejected: {
    admin: ['cancelled'],
    webhook: FROM_PAYMENT.filter((s) => s !== 'rejected'),
    checkout: ['waiting_payment', 'cancelled'],
  },
  in_process: { admin: [], webhook: ['approved', 'rejected', 'stock_review'] },
  approved: { admin: ['shipped', 'refunded'], webhook: REVERSALS },
  shipped: { admin: ['delivered', 'refunded'], webhook: REVERSALS },
  delivered: { admin: ['refunded'], webhook: REVERSALS },
  stock_review: { admin: ['approved', 'refunded'], webhook: REVERSALS },
  // Pagamento que chega depois do cancelamento: o dinheiro entrou, o admin decide.
  cancelled: { admin: [], webhook: ['stock_review'] },
  refunded: { admin: [], webhook: [] },
  charged_back: { admin: [], webhook: [] },
};

function nextStatuses(from, actor) {
  return TRANSITIONS[from]?.[actor] ?? [];
}

function canTransition(from, to, actor) {
  return nextStatuses(from, actor).includes(to);
}

// Troca de status condicionada ao status lido antes: se outro processo mudou o
// pedido no meio (webhook e admin ao mesmo tempo), `count` vem 0 e nada é gravado.
async function transition(tx, orderId, from, to, data = {}) {
  const { count } = await tx.order.updateMany({
    where: { id: orderId, status: from },
    data: { ...data, status: to },
  });
  return count === 1;
}

module.exports = { STATUSES, PAYABLE, PAID, TRANSITIONS, nextStatuses, canTransition, transition };
