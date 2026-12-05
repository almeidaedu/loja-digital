const prisma = require('../config/database');
const { getSettings } = require('../services/settings');
const { computeOrderTotals } = require('../services/shipping');

const { PAID, canTransition, nextStatuses, transition } = require('../services/orderStatus');

async function createOrder(req, res, next) {
  try {
    // Validado em `orderRoutes.js`; grava só os campos conhecidos.
    const { cep, street, number, complement, neighborhood, city, state } = req.body.shippingAddress;
    const shippingAddress = { cep, street, number, complement: complement || '', neighborhood, city, state };

    const cartItems = await prisma.cartItem.findMany({
      where: { userId: req.user.id, product: { active: true } },
      include: { product: { select: { id: true, name: true, imageUrl: true, price: true, stock: true } } },
    });

    if (cartItems.length === 0) {
      return res.status(400).json({ message: 'Carrinho vazio.' });
    }

    for (const ci of cartItems) {
      if (ci.product.stock < ci.quantity) {
        return res.status(400).json({ message: `Estoque insuficiente para "${ci.product.name}".` });
      }
    }

    // Frete pelas configurações vigentes no momento do pedido. Antes o total era só
    // a soma dos produtos: o checkout mostrava R$ 15 de frete que ninguém cobrava.
    const { shipping } = await getSettings();
    const totals = computeOrderTotals(
      cartItems.map((ci) => ({ unitPrice: ci.product.price, quantity: ci.quantity })),
      shipping
    );

    const order = await prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          userId: req.user.id,
          ...totals,
          shippingAddress,
          items: {
            create: cartItems.map((ci) => ({
              productId: ci.product.id,
              productName: ci.product.name,
              productImage: ci.product.imageUrl,
              unitPrice: ci.product.price,
              quantity: ci.quantity,
              size: ci.size,
            })),
          },
        },
        include: { items: true },
      });

      await tx.cartItem.deleteMany({ where: { userId: req.user.id } });

      return newOrder;
    });

    res.status(201).json({ order });
  } catch (err) {
    next(err);
  }
}

async function getMyOrders(req, res, next) {
  try {
    const orders = await prisma.order.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          select: { id: true, productName: true, productImage: true, unitPrice: true, quantity: true, size: true },
        },
      },
    });
    res.json({ orders });
  } catch (err) {
    next(err);
  }
}

async function getOneOrder(req, res, next) {
  try {
    const where = req.user.role === 'admin'
      ? { id: req.params.id }
      : { id: req.params.id, userId: req.user.id };

    const order = await prisma.order.findFirst({
      where,
      include: {
        items: {
          select: { id: true, productName: true, productImage: true, unitPrice: true, quantity: true, size: true },
        },
      },
    });

    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    res.json({ order });
  } catch (err) {
    next(err);
  }
}

async function adminGetAll(req, res, next) {
  try {
    // Já convertidos para inteiro em `adminRoutes.js`.
    const { status, page = 1, limit = 20 } = req.query;

    const where = status ? { status } : {};

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: { select: { name: true, email: true } },
        },
      }),
      prisma.order.count({ where }),
    ]);

    // `nextStatuses`: as opções que o painel pode oferecer para este pedido.
    const result = orders.map(({ user, ...o }) => ({
      ...o,
      customerName: user.name,
      customerEmail: user.email,
      nextStatuses: nextStatuses(o.status, 'admin'),
    }));

    res.json({ orders: result, total, page, limit });
  } catch (err) {
    next(err);
  }
}

async function getStats(req, res, next) {
  try {
    const [totalOrders, revenueAgg, pending, delivered] = await Promise.all([
      prisma.order.count(),
      prisma.order.aggregate({
        _sum: { totalAmount: true },
        where: { status: { in: PAID } },
      }),
      prisma.order.count({ where: { status: { in: ['pending', 'waiting_payment', 'in_process'] } } }),
      prisma.order.count({ where: { status: 'delivered' } }),
    ]);

    res.json({
      totalOrders,
      revenue: Number(revenueAgg._sum.totalAmount ?? 0),
      pending,
      delivered,
    });
  } catch (err) {
    next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    // `status` e `id` validados em `adminRoutes.js`.
    const { id } = req.params;
    const to = req.body.status;

    const current = await prisma.order.findUnique({ where: { id }, select: { status: true } });
    if (!current) return res.status(404).json({ message: 'Pedido não encontrado.' });
    if (!canTransition(current.status, to, 'admin')) {
      return res.status(409).json({
        message: `Não é possível mudar de "${current.status}" para "${to}".`,
        allowed: nextStatuses(current.status, 'admin'),
      });
    }

    // Condicionado ao status lido: se o webhook mudou o pedido nesse meio-tempo, 409.
    if (!(await transition(prisma, id, current.status, to))) {
      return res.status(409).json({ message: 'O pedido mudou enquanto você editava. Recarregue a lista.' });
    }

    const order = await prisma.order.findUnique({ where: { id } });
    res.json({ order: { ...order, nextStatuses: nextStatuses(order.status, 'admin') } });
  } catch (err) {
    next(err);
  }
}

module.exports = { createOrder, getMyOrders, getOneOrder, adminGetAll, getStats, updateStatus };
