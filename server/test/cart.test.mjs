import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, prisma, resetDb, createUser, createProduct } from './helpers.mjs';

beforeEach(resetDb);

const add = (cookie, body) => request(app).post('/api/cart/items').set('Cookie', cookie).send(body);

describe('POST /api/cart/items', () => {
  it('sem tamanho entra como M', async () => {
    const { cookie } = await createUser();
    const product = await createProduct();
    const res = await add(cookie, { productId: product.id });
    expect(res.status).toBe(201);
    expect(res.body.item).toMatchObject({ quantity: 1, size: 'M' });
  });

  it('S-M1: dois envios seguidos somam na mesma linha, sem 500', async () => {
    const { cookie } = await createUser();
    const product = await createProduct({ stock: 10 });
    const [a, b] = await Promise.all([
      add(cookie, { productId: product.id, quantity: 2, size: 'G' }),
      add(cookie, { productId: product.id, quantity: 3, size: 'G' }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const items = await prisma.cartItem.findMany();
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(5);
  });

  it('estoque conta o que já está no carrinho', async () => {
    const { cookie } = await createUser();
    const product = await createProduct({ stock: 3 });
    expect((await add(cookie, { productId: product.id, quantity: 2 })).status).toBe(201);
    const res = await add(cookie, { productId: product.id, quantity: 2 });
    expect(res.status).toBe(400);
    expect((await prisma.cartItem.findFirst()).quantity).toBe(2);
  });

  it('produto inativo ou inexistente → 404', async () => {
    const { cookie } = await createUser();
    const inactive = await createProduct({ active: false });
    expect((await add(cookie, { productId: inactive.id })).status).toBe(404);
    expect((await add(cookie, { productId: 99999 })).status).toBe(404);
  });
});

describe('PUT /api/cart/items/:id (S-M2)', () => {
  it('devolve o item atualizado', async () => {
    const { user, cookie } = await createUser();
    const product = await createProduct({ stock: 10 });
    const item = await prisma.cartItem.create({ data: { userId: user.id, productId: product.id, quantity: 1, size: 'M' } });

    const res = await request(app).put(`/api/cart/items/${item.id}`).set('Cookie', cookie).send({ quantity: 4 });
    expect(res.status).toBe(200);
    expect(res.body.item).toMatchObject({ id: item.id, quantity: 4 });
  });

  it('acima do estoque → 400', async () => {
    const { user, cookie } = await createUser();
    const product = await createProduct({ stock: 2 });
    const item = await prisma.cartItem.create({ data: { userId: user.id, productId: product.id, quantity: 1, size: 'M' } });

    const res = await request(app).put(`/api/cart/items/${item.id}`).set('Cookie', cookie).send({ quantity: 3 });
    expect(res.status).toBe(400);
  });

  it('item de outro usuário → 404', async () => {
    const dono = await createUser();
    const { cookie } = await createUser();
    const product = await createProduct();
    const item = await prisma.cartItem.create({ data: { userId: dono.user.id, productId: product.id, quantity: 1, size: 'M' } });

    const res = await request(app).put(`/api/cart/items/${item.id}`).set('Cookie', cookie).send({ quantity: 2 });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/cart/items/:id (S-M4)', () => {
  it('apaga o próprio item → 204', async () => {
    const { user, cookie } = await createUser();
    const product = await createProduct();
    const item = await prisma.cartItem.create({ data: { userId: user.id, productId: product.id, quantity: 1, size: 'M' } });
    expect((await request(app).delete(`/api/cart/items/${item.id}`).set('Cookie', cookie)).status).toBe(204);
  });

  it('item inexistente ou de outro usuário → 404; id inválido → 422', async () => {
    const dono = await createUser();
    const { cookie } = await createUser();
    const product = await createProduct();
    const item = await prisma.cartItem.create({ data: { userId: dono.user.id, productId: product.id, quantity: 1, size: 'M' } });

    expect((await request(app).delete(`/api/cart/items/${item.id}`).set('Cookie', cookie)).status).toBe(404);
    expect((await request(app).delete('/api/cart/items/99999').set('Cookie', cookie)).status).toBe(404);
    expect((await request(app).delete('/api/cart/items/abc').set('Cookie', cookie)).status).toBe(422);
    expect(await prisma.cartItem.count()).toBe(1);
  });
});
