// Carrega um pedido para cobrar. Só o dono cobra, e só pedido ainda pagável
// (pendente, aguardando ou recusado): pedido pago não gera cobrança nova (S-C4).

const prisma = require('../config/database');
const { PAYABLE, transition } = require('./orderStatus');

// Pedido pagável mais velho que isso é cancelado na próxima tentativa de pagar.
// Expiração preguiçosa: sem job, quem tenta pagar é que descobre.
const PAYABLE_FOR_MS = 72 * 60 * 60 * 1000;

class PaymentRefused extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

async function loadPayableOrder(orderId, userId, { include, now = Date.now() } = {}) {
  const order = await prisma.order.findFirst({ where: { id: orderId, userId }, include });
  // Pedido de outro cliente responde igual a inexistente: não confirma que existe.
  if (!order) throw new PaymentRefused(404, 'Pedido não encontrado.');

  if (!PAYABLE.includes(order.status)) {
    throw new PaymentRefused(409, 'Este pedido não aceita mais pagamento.', { orderStatus: order.status });
  }

  if (now - order.createdAt.getTime() > PAYABLE_FOR_MS) {
    await transition(prisma, order.id, order.status, 'cancelled');
    throw new PaymentRefused(409, 'Pedido expirado. Monte o carrinho de novo para comprar.', {
      orderStatus: 'cancelled',
    });
  }

  return order;
}

module.exports = { loadPayableOrder, PaymentRefused, PAYABLE_FOR_MS };
