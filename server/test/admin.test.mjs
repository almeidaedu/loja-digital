import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, prisma, resetDb, createUser } from './helpers.mjs';

async function createOrder(userId, { status = 'pending', totalAmount = 100 } = {}) {
  return prisma.order.create({
    data: {
      userId,
      status,
      subtotal: totalAmount,
      shippingCost: 0,
      totalAmount,
      shippingAddress: { cep: '01310100' },
    },
  });
}

beforeEach(resetDb);

describe('S-C6: rotas do painel em /api/admin', () => {
  it('admin lista os pedidos com o nome do cliente', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser({ name: 'Maria' });
    await createOrder(user.id);

    const res = await request(app).get('/api/admin/orders?limit=5').set('Cookie', cookie);
    expect(res.status, res.text).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.limit).toBe(5);
    expect(res.body.orders[0].customerName).toBe('Maria');
  });

  it('filtra por status', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser();
    await createOrder(user.id, { status: 'approved' });
    await createOrder(user.id, { status: 'pending' });

    const res = await request(app).get('/api/admin/orders?status=approved').set('Cookie', cookie);
    expect(res.body.orders.map((o) => o.status)).toEqual(['approved']);
  });

  it('query inválida → 422', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    for (const qs of ['status=hackeado', 'page=0', 'limit=1000']) {
      const res = await request(app).get(`/api/admin/orders?${qs}`).set('Cookie', cookie);
      expect(res.status, qs).toBe(422);
    }
  });

  it('stats somam a receita dos aprovados e entregues', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser();
    await createOrder(user.id, { status: 'approved', totalAmount: 100 });
    await createOrder(user.id, { status: 'delivered', totalAmount: 50.5 });
    await createOrder(user.id, { status: 'pending', totalAmount: 999 });

    const res = await request(app).get('/api/admin/stats').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ totalOrders: 3, revenue: 150.5, pending: 1, delivered: 1 });
  });

  it('cliente comum recebe 403 em todas', async () => {
    const { cookie } = await createUser();
    const { user } = await createUser();
    const order = await createOrder(user.id);
    const calls = [
      request(app).get('/api/admin/orders'),
      request(app).get('/api/admin/stats'),
      request(app).put(`/api/admin/orders/${order.id}/status`).send({ status: 'shipped' }),
    ];
    for (const call of calls) expect((await call.set('Cookie', cookie)).status).toBe(403);
  });

  it('sem login → 401', async () => {
    expect((await request(app).get('/api/admin/orders')).status).toBe(401);
  });
});

describe('PUT /api/admin/orders/:id/status', () => {
  it('muda o status', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser();
    const order = await createOrder(user.id, { status: 'approved' });

    const res = await request(app)
      .put(`/api/admin/orders/${order.id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'shipped' });
    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('shipped');
  });

  it('status inválido → 422; id que não é UUID → 422; pedido inexistente → 404', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const { user } = await createUser();
    const order = await createOrder(user.id);

    const bad = await request(app).put(`/api/admin/orders/${order.id}/status`).set('Cookie', cookie).send({ status: 'x' });
    expect(bad.status).toBe(422);
    const notUuid = await request(app).put('/api/admin/orders/123/status').set('Cookie', cookie).send({ status: 'shipped' });
    expect(notUuid.status).toBe(422);
    const missing = await request(app)
      .put('/api/admin/orders/00000000-0000-4000-8000-000000000000/status')
      .set('Cookie', cookie)
      .send({ status: 'shipped' });
    expect(missing.status).toBe(404);
  });
});

describe('rotas removidas e inexistentes', () => {
  it('a rota antiga /api/orders/admin/all não existe mais (404 JSON, não 500)', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await request(app).get('/api/orders/admin/all').set('Cookie', cookie);
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
  });

  it('rota inexistente em /api → 404 JSON', async () => {
    const res = await request(app).get('/api/nao-existe');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: 'Rota não encontrada.' });
  });

  it('configurações e upload continuam sob /api/admin', async () => {
    const { cookie } = await createUser();
    expect((await request(app).put('/api/admin/settings').set('Cookie', cookie).send({})).status).toBe(403);
    expect((await request(app).post('/api/admin/uploads/products').set('Cookie', cookie)).status).toBe(403);
  });
});
