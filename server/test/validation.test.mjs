import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import request from 'supertest';
import { app, prisma, resetDb, createUser, createProduct } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { Payment, Preference } = require('mercadopago');
const { isCpf } = require('../src/middleware/validate');

const CPF_VALIDO = '529.982.247-25';
const ADDRESS = {
  cep: '01310-100',
  street: 'Avenida Paulista',
  number: '1000',
  complement: '',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

let pixCreate;
let preferenceCreate;

beforeEach(async () => {
  await resetDb();
  // Nenhum teste fala com o Mercado Pago de verdade.
  pixCreate = vi.spyOn(Payment.prototype, 'create').mockResolvedValue({
    id: 987654321,
    status: 'pending',
    point_of_interaction: { transaction_data: { qr_code: 'copia-e-cola', qr_code_base64: 'base64' } },
  });
  preferenceCreate = vi.spyOn(Preference.prototype, 'create').mockResolvedValue({
    id: 'pref-1',
    init_point: 'https://mp/init',
    sandbox_init_point: 'https://mp/sandbox',
  });
});

async function customerWithCart(items) {
  const { user, cookie } = await createUser();
  for (const { productId, quantity, size = 'M' } of items) {
    await prisma.cartItem.create({ data: { userId: user.id, productId, quantity, size } });
  }
  return { user, cookie };
}

describe('isCpf', () => {
  it.each([
    [CPF_VALIDO, true],
    ['52998224725', true],
    ['529.982.247-24', false],
    ['111.111.111-11', false],
    ['1234567890', false],
    [undefined, false],
  ])('%s → %s', (value, expected) => {
    expect(isCpf(value)).toBe(expected);
  });
});

describe('S-C1: quantidade do carrinho', () => {
  it.each([-1, 0, 21, 1.5, 'abc'])('quantity %s → 422 e nada gravado', async (quantity) => {
    const { cookie } = await createUser();
    const product = await createProduct();
    const res = await request(app)
      .post('/api/cart/items')
      .set('Cookie', cookie)
      .send({ productId: product.id, quantity });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('quantity');
    expect(await prisma.cartItem.count()).toBe(0);
  });

  it('o golpe do item negativo não chega ao pedido', async () => {
    const { cookie } = await createUser();
    const cara = await createProduct({ price: 200 });
    const barata = await createProduct({ price: 190 });

    await request(app).post('/api/cart/items').set('Cookie', cookie).send({ productId: cara.id, quantity: 1 });
    const golpe = await request(app).post('/api/cart/items').set('Cookie', cookie).send({ productId: barata.id, quantity: -1 });
    expect(golpe.status).toBe(422);

    const order = await request(app).post('/api/orders').set('Cookie', cookie).send({ shippingAddress: ADDRESS });
    expect(order.status).toBe(201);
    expect(Number(order.body.order.subtotal)).toBe(200);
  });

  it('PUT com quantidade inválida → 422', async () => {
    const product = await createProduct();
    const { user, cookie } = await customerWithCart([]);
    const item = await prisma.cartItem.create({ data: { userId: user.id, productId: product.id, quantity: 1, size: 'M' } });
    const res = await request(app).put(`/api/cart/items/${item.id}`).set('Cookie', cookie).send({ quantity: -3 });
    expect(res.status).toBe(422);
  });

  it('tamanho fora da grade → 422', async () => {
    const { cookie } = await createUser();
    const product = await createProduct();
    const res = await request(app)
      .post('/api/cart/items')
      .set('Cookie', cookie)
      .send({ productId: product.id, quantity: 1, size: 'XXXXXXXXXXXL' });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('size');
  });
});

describe('S-C7: pagamento sem orderId', () => {
  it('Pix sem orderId → 422 e o Mercado Pago não é chamado', async () => {
    const product = await createProduct();
    const { cookie } = await customerWithCart([{ productId: product.id, quantity: 1 }]);
    await request(app).post('/api/orders').set('Cookie', cookie).send({ shippingAddress: ADDRESS });

    const res = await request(app).post('/api/payments/pix').set('Cookie', cookie).send({ payerCPF: CPF_VALIDO });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('orderId');
    expect(pixCreate).not.toHaveBeenCalled();
  });

  it('Checkout Pro sem orderId → 422 e o Mercado Pago não é chamado', async () => {
    const { cookie } = await createUser();
    const res = await request(app).post('/api/payments/preference').set('Cookie', cookie).send({});
    expect(res.status).toBe(422);
    expect(preferenceCreate).not.toHaveBeenCalled();
  });

  it('produto do carrinho sem productId → 422', async () => {
    const { cookie } = await createUser();
    const res = await request(app).post('/api/cart/items').set('Cookie', cookie).send({ quantity: 1 });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('productId');
  });
});

describe('S-I11: CPF e e-mail do Pix', () => {
  async function orderFor() {
    const product = await createProduct();
    const { cookie } = await customerWithCart([{ productId: product.id, quantity: 1 }]);
    const { body } = await request(app).post('/api/orders').set('Cookie', cookie).send({ shippingAddress: ADDRESS });
    return { cookie, orderId: body.order.id };
  }

  it.each([undefined, '', '123.456.789-00'])('CPF %s → 422, sem chamar o MP', async (payerCPF) => {
    const { cookie, orderId } = await orderFor();
    const res = await request(app).post('/api/payments/pix').set('Cookie', cookie).send({ orderId, payerCPF });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('payerCPF');
    expect(pixCreate).not.toHaveBeenCalled();
  });

  it('e-mail inválido → 422', async () => {
    const { cookie, orderId } = await orderFor();
    const res = await request(app)
      .post('/api/payments/pix')
      .set('Cookie', cookie)
      .send({ orderId, payerCPF: CPF_VALIDO, payerEmail: 'nao-e-email' });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('payerEmail');
  });

  it('dados certos chegam ao MP com o CPF só em dígitos', async () => {
    const { cookie, orderId } = await orderFor();
    const res = await request(app)
      .post('/api/payments/pix')
      .set('Cookie', cookie)
      .send({ orderId, payerCPF: CPF_VALIDO, payerEmail: 'pagador@teste.dev' });
    expect(res.status, res.text).toBe(200);
    const { body } = pixCreate.mock.calls[0][0];
    expect(body.payer.identification.number).toBe('52998224725');
    expect(body.external_reference).toBe(orderId);
  });
});

describe('S-I7: endereço do pedido', () => {
  async function orderWith(shippingAddress) {
    const product = await createProduct();
    const { cookie } = await customerWithCart([{ productId: product.id, quantity: 1 }]);
    return request(app).post('/api/orders').set('Cookie', cookie).send({ shippingAddress });
  }

  it.each([
    ['sem endereço', undefined, 'shippingAddress'],
    ['CEP curto', { ...ADDRESS, cep: '0131' }, 'shippingAddress.cep'],
    ['UF inexistente', { ...ADDRESS, state: 'XX' }, 'shippingAddress.state'],
    ['rua vazia', { ...ADDRESS, street: '   ' }, 'shippingAddress.street'],
    ['rua enorme', { ...ADDRESS, street: 'a'.repeat(500) }, 'shippingAddress.street'],
    ['sem bairro', { ...ADDRESS, neighborhood: undefined }, 'shippingAddress.neighborhood'],
  ])('%s → 422 e o carrinho continua cheio', async (_label, shippingAddress, field) => {
    const res = await orderWith(shippingAddress);
    expect(res.status).toBe(422);
    expect(res.body.field).toBe(field);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(1);
  });

  it('grava só os campos conhecidos, com o CEP em dígitos', async () => {
    const res = await orderWith({ ...ADDRESS, lixo: 'x'.repeat(10_000) });
    expect(res.status).toBe(201);
    expect(res.body.order.shippingAddress).toEqual({ ...ADDRESS, cep: '01310100' });
  });
});

describe('parâmetros de rota', () => {
  it('GET /api/orders/:id com id que não é UUID → 422, não 500', async () => {
    const { cookie } = await createUser();
    const res = await request(app).get('/api/orders/123').set('Cookie', cookie);
    expect(res.status).toBe(422);
  });

  it('status de pagamento com id não numérico → 422', async () => {
    const { cookie } = await createUser();
    const res = await request(app).get('/api/payments/status/abc').set('Cookie', cookie);
    expect(res.status).toBe(422);
  });

  it('PUT de produto com id não numérico → 422', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await request(app).put('/api/products/abc').set('Cookie', cookie).send({ stock: 1 });
    expect(res.status).toBe(422);
  });
});
