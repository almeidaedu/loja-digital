import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import request from 'supertest';
import { app, prisma, resetDb, createUser } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { STATUSES, PAID, TRANSITIONS, canTransition, transition } = require('../src/services/orderStatus');

async function createOrder(userId, status, totalAmount = 100) {
  return prisma.order.create({
    data: { userId, status, subtotal: totalAmount, shippingCost: 0, totalAmount },
  });
}

describe('tabela de transições', () => {
  it('cobre exatamente os status do enum do banco', async () => {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT unnest(enum_range(NULL::"OrderStatus"))::text AS s`
    );
    expect(rows.map((r) => r.s)).toEqual(STATUSES);
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...STATUSES].sort());
  });

  it('todo destino é um status conhecido', () => {
    for (const actors of Object.values(TRANSITIONS)) {
      for (const targets of Object.values(actors)) {
        for (const to of targets) expect(STATUSES).toContain(to);
      }
    }
  });

  it.each([
    ['pending', 'approved'],
    ['waiting_payment', 'approved'],
    ['rejected', 'approved'],
    ['in_process', 'approved'],
    ['cancelled', 'approved'],
  ])('admin não aprova sem pagamento: %s → %s', (from, to) => {
    expect(canTransition(from, to, 'admin')).toBe(false);
  });

  it.each([
    ['approved', 'shipped'],
    ['shipped', 'delivered'],
    ['pending', 'cancelled'],
    ['waiting_payment', 'cancelled'],
    ['stock_review', 'approved'],
    ['stock_review', 'refunded'],
    ['delivered', 'refunded'],
  ])('admin pode: %s → %s', (from, to) => {
    expect(canTransition(from, to, 'admin')).toBe(true);
  });

  it.each([
    ['delivered', 'pending'],
    ['shipped', 'approved'],
    ['refunded', 'approved'],
    ['approved', 'cancelled'],
  ])('admin não volta atrás: %s → %s', (from, to) => {
    expect(canTransition(from, to, 'admin')).toBe(false);
  });

  it('webhook nunca tira um pedido pago de pago, só por estorno ou contestação', () => {
    for (const from of PAID) {
      for (const to of STATUSES) {
        const allowed = canTransition(from, to, 'webhook');
        expect(allowed, `${from} → ${to}`).toBe(['refunded', 'charged_back'].includes(to));
      }
    }
  });

  it('webhook: pagamento depois do cancelamento vai para revisão, não para aprovado', () => {
    expect(canTransition('cancelled', 'approved', 'webhook')).toBe(false);
    expect(canTransition('cancelled', 'stock_review', 'webhook')).toBe(true);
  });

  it('mesmo status não é transição', () => {
    for (const s of STATUSES) {
      expect(canTransition(s, s, 'admin')).toBe(false);
      expect(canTransition(s, s, 'webhook')).toBe(false);
    }
  });

  it('ator ou status desconhecido → não pode', () => {
    expect(canTransition('approved', 'shipped', 'cliente')).toBe(false);
    expect(canTransition('inventado', 'shipped', 'admin')).toBe(false);
  });
});

describe('transition() no banco', () => {
  beforeEach(resetDb);

  it('só grava se o pedido ainda está no status lido', async () => {
    const { user } = await createUser();
    const order = await createOrder(user.id, 'approved');

    expect(await transition(prisma, order.id, 'waiting_payment', 'approved')).toBe(false);
    expect(await transition(prisma, order.id, 'approved', 'shipped')).toBe(true);
    expect((await prisma.order.findUnique({ where: { id: order.id } })).status).toBe('shipped');
  });
});

describe('PUT /api/admin/orders/:id/status com a máquina de estados', () => {
  beforeEach(resetDb);

  async function setup(status) {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser();
    const order = await createOrder(user.id, status);
    const put = (to) =>
      request(app).put(`/api/admin/orders/${order.id}/status`).set('Cookie', cookie).send({ status: to });
    return { order, put, cookie };
  }

  it('delivered → pending: 409 com as opções permitidas, e nada muda', async () => {
    const { order, put } = await setup('delivered');
    const res = await put('pending');
    expect(res.status).toBe(409);
    expect(res.body.allowed).toEqual(['refunded']);
    expect((await prisma.order.findUnique({ where: { id: order.id } })).status).toBe('delivered');
  });

  it('pending → approved pelo painel: 409 (aprovação só vem do pagamento)', async () => {
    const { put } = await setup('pending');
    expect((await put('approved')).status).toBe(409);
  });

  it('approved → shipped: 200 e devolve as próximas opções', async () => {
    const { put } = await setup('approved');
    const res = await put('shipped');
    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('shipped');
    expect(res.body.order.nextStatuses).toEqual(['delivered', 'refunded']);
  });

  it('a lista do painel traz nextStatuses de cada pedido', async () => {
    const { cookie } = await setup('waiting_payment');
    const res = await request(app).get('/api/admin/orders').set('Cookie', cookie);
    expect(res.body.orders[0].nextStatuses).toEqual(['cancelled']);
  });

  it('status novo do enum é aceito na validação (stock_review → approved)', async () => {
    const { put } = await setup('stock_review');
    expect((await put('approved')).status).toBe(200);
  });
});

describe('stats', () => {
  beforeEach(resetDb);

  it('receita soma aprovados, enviados e entregues; estornados ficam de fora', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser();
    await createOrder(user.id, 'approved', 100);
    await createOrder(user.id, 'shipped', 50);
    await createOrder(user.id, 'delivered', 25);
    await createOrder(user.id, 'refunded', 999);
    await createOrder(user.id, 'in_process', 10);

    const res = await request(app).get('/api/admin/stats').set('Cookie', cookie);
    expect(res.body.revenue).toBe(175);
    expect(res.body.pending).toBe(1);
  });
});

describe('CHECKs do banco', () => {
  beforeEach(resetDb);

  it('estoque negativo é recusado pelo banco', async () => {
    const product = await prisma.product.create({ data: { name: 'P', slug: 'p', price: 10, stock: 1 } });
    await expect(
      prisma.product.update({ where: { id: product.id }, data: { stock: { decrement: 2 } } })
    ).rejects.toThrow(/products_stock_not_negative/);
  });

  it('quantidade zero no carrinho é recusada pelo banco', async () => {
    const { user } = await createUser();
    const product = await prisma.product.create({ data: { name: 'P', slug: 'p', price: 10, stock: 1 } });
    await expect(
      prisma.cartItem.create({ data: { userId: user.id, productId: product.id, quantity: 0, size: 'M' } })
    ).rejects.toThrow(/cart_items_quantity_positive/);
  });
});
