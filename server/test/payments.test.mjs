import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import request from 'supertest';
import { app, prisma, resetDb, createUser, createProduct } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { Payment, Preference } = require('mercadopago');
const { updateSettings } = require('../src/services/settings');

const CPF = '529.982.247-25';
const HOUR = 60 * 60 * 1000;

// Pedido direto no banco, no status pedido, como o checkout deixaria.
async function createOrder(userId, { status = 'pending', createdAt, ...rest } = {}) {
  const product = await createProduct({ price: 100, stock: 10 });
  return prisma.order.create({
    data: {
      userId,
      status,
      subtotal: 100,
      shippingCost: 0,
      totalAmount: 100,
      ...(createdAt && { createdAt }),
      ...rest,
      items: {
        create: [{ productId: product.id, productName: 'Camisa', unitPrice: 100, quantity: 1, size: 'M' }],
      },
    },
  });
}

const pix = (cookie, orderId) =>
  request(app).post('/api/payments/pix').set('Cookie', cookie).send({ orderId, payerCPF: CPF });
const preference = (cookie, orderId) =>
  request(app).post('/api/payments/preference').set('Cookie', cookie).send({ orderId });
const status = (cookie, paymentId) =>
  request(app).get(`/api/payments/status/${paymentId}`).set('Cookie', cookie);
const orderNow = (id) => prisma.order.findUnique({ where: { id } });

let pixCreate;
let pixCancel;
let paymentGet;
let preferenceCreate;
let nextPixId;

beforeEach(async () => {
  await resetDb();
  nextPixId = 5000;
  // Cada Pix novo no MP ganha outro id; o QR vale 30 min.
  pixCreate = vi.spyOn(Payment.prototype, 'create').mockImplementation(async () => ({
    id: ++nextPixId,
    status: 'pending',
    point_of_interaction: {
      transaction_data: {
        qr_code: `copia-e-cola-${nextPixId}`,
        qr_code_base64: 'base64',
        expiration_date: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      },
    },
  }));
  pixCancel = vi.spyOn(Payment.prototype, 'cancel').mockResolvedValue({ status: 'cancelled' });
  paymentGet = vi.spyOn(Payment.prototype, 'get');
  preferenceCreate = vi.spyOn(Preference.prototype, 'create').mockResolvedValue({
    id: 'pref-1',
    init_point: 'https://mp/init',
    sandbox_init_point: 'https://mp/sandbox',
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('S-C4: só pedido pagável gera cobrança', () => {
  it.each(['approved', 'shipped', 'cancelled', 'in_process', 'stock_review'])(
    'pedido %s → 409 e o MP não é chamado',
    async (orderStatus) => {
      const { user, cookie } = await createUser();
      const order = await createOrder(user.id, { status: orderStatus });

      const resPix = await pix(cookie, order.id);
      expect(resPix.status).toBe(409);
      expect(resPix.body.orderStatus).toBe(orderStatus);

      const resPref = await preference(cookie, order.id);
      expect(resPref.status).toBe(409);

      expect(pixCreate).not.toHaveBeenCalled();
      expect(preferenceCreate).not.toHaveBeenCalled();
    }
  );

  it('pedido recusado aceita nova tentativa e volta para aguardando', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id, { status: 'rejected', paymentId: '4999', paymentMethod: 'pix' });

    const res = await pix(cookie, order.id);
    expect(res.status, res.text).toBe(200);
    expect((await orderNow(order.id)).status).toBe('waiting_payment');
    // Nova tentativa: a chave inclui o pagamento anterior.
    expect(pixCreate.mock.calls[0][0].requestOptions.idempotencyKey).toBe(`pix-${order.id}-4999`);
  });
});

describe('S-I10: pedido e pagamento só do dono', () => {
  it('Pix e cartão para o pedido de outro cliente → 404', async () => {
    const { user: dono } = await createUser();
    const { cookie: outro } = await createUser();
    const order = await createOrder(dono.id);

    expect((await pix(outro, order.id)).status).toBe(404);
    expect((await preference(outro, order.id)).status).toBe(404);
    expect(pixCreate).not.toHaveBeenCalled();
    expect(preferenceCreate).not.toHaveBeenCalled();
  });

  it('status do pagamento de outro cliente → 404, sem o id do pedido', async () => {
    const { user: dono } = await createUser();
    const { cookie: outro } = await createUser();
    await createOrder(dono.id, { status: 'waiting_payment', paymentId: '777' });

    const res = await status(outro, '777');
    expect(res.status).toBe(404);
    expect(res.body.orderId).toBeUndefined();
    expect(paymentGet).not.toHaveBeenCalled();
  });
});

describe('Pix: reaproveitamento e idempotência', () => {
  it('Pix válido é devolvido de novo: MP chamado 1 vez em 2 requisições', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);

    const first = await pix(cookie, order.id);
    expect(first.status, first.text).toBe(200);
    const second = await pix(cookie, order.id);
    expect(second.status).toBe(200);

    expect(pixCreate).toHaveBeenCalledTimes(1);
    expect(second.body.reused).toBe(true);
    expect(second.body.paymentId).toBe(first.body.paymentId);
    expect(second.body.qrCode).toBe(first.body.qrCode);
  });

  it('primeiro Pix vai com chave de idempotência e sem descritor de fatura', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);

    await pix(cookie, order.id);
    const [{ body, requestOptions }] = pixCreate.mock.calls[0];
    expect(requestOptions.idempotencyKey).toBe(`pix-${order.id}-primeiro`);
    expect(body.external_reference).toBe(order.id);
    expect(body.notification_url).toMatch(/\/api\/payments\/webhook\?source_news=webhooks$/);
    expect(body.statement_descriptor).toBeUndefined();
  });

  it('Pix vencido gera outro, com outra chave', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id, {
      status: 'waiting_payment',
      paymentId: '4321',
      paymentMethod: 'pix',
      pixQrCode: 'velho',
      pixExpiration: new Date(Date.now() - 1000),
    });

    const res = await pix(cookie, order.id);
    expect(res.status, res.text).toBe(200);
    expect(res.body.reused).toBeUndefined();
    expect(pixCreate.mock.calls[0][0].requestOptions.idempotencyKey).toBe(`pix-${order.id}-4321`);
    const saved = await orderNow(order.id);
    expect(saved.paymentId).toBe(String(nextPixId));
    expect(saved.status).toBe('waiting_payment');
  });
});

describe('Expiração de 72h', () => {
  it('pedido de 73h → 409, vira cancelado e o MP não é chamado', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id, { createdAt: new Date(Date.now() - 73 * HOUR) });

    const res = await pix(cookie, order.id);
    expect(res.status).toBe(409);
    expect(res.body.orderStatus).toBe('cancelled');
    expect((await orderNow(order.id)).status).toBe('cancelled');
    expect(pixCreate).not.toHaveBeenCalled();
  });

  it('pedido de 71h ainda paga', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id, { createdAt: new Date(Date.now() - 71 * HOUR) });
    expect((await pix(cookie, order.id)).status).toBe(200);
  });
});

describe('Checkout Pro', () => {
  it('trocar o Pix pelo cartão cancela o Pix no MP e solta o paymentId', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);
    const first = await pix(cookie, order.id);

    const res = await preference(cookie, order.id);
    expect(res.status, res.text).toBe(200);
    expect(pixCancel).toHaveBeenCalledWith({ id: first.body.paymentId });

    const saved = await orderNow(order.id);
    expect(saved.paymentMethod).toBe('checkout_pro');
    expect(saved.paymentId).toBeNull();
    expect(saved.pixQrCode).toBeNull();
    expect(saved.mpPreferenceId).toBe('pref-1');
  });

  it('falha ao cancelar o Pix não impede o cartão', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);
    await pix(cookie, order.id);
    pixCancel.mockRejectedValueOnce(new Error('MP fora do ar'));

    expect((await preference(cookie, order.id)).status).toBe(200);
  });

  it('descritor da fatura só com ASCII, até 22 caracteres', async () => {
    await updateSettings({ brand: { name: 'Camisaria São João — Açaí & Cia Ltda' } });
    try {
      const { user, cookie } = await createUser();
      const order = await createOrder(user.id);
      expect((await preference(cookie, order.id)).status).toBe(200);
      const { statement_descriptor } = preferenceCreate.mock.calls[0][0].body;
      expect(statement_descriptor).toBe('CAMISARIA SAO JOAO ACA');
      expect(statement_descriptor).toMatch(/^[\x20-\x7E]{1,22}$/);
    } finally {
      await updateSettings({});
    }
  });
});

describe('Status do pagamento: consulta ao MP quando o webhook não chega', () => {
  it('aprovado no MP: aplica (status e estoque) e consulta no máximo 1 vez a cada 30 s', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);
    const { body } = await pix(cookie, order.id);
    paymentGet.mockResolvedValue({
      id: Number(body.paymentId),
      status: 'pending',
      external_reference: order.id,
      transaction_amount: 100,
      currency_id: 'BRL',
    });

    const r1 = await status(cookie, body.paymentId);
    expect(r1.body).toEqual({ status: 'waiting_payment', orderId: order.id });
    // Segunda pergunta logo depois: não vai ao MP.
    await status(cookie, body.paymentId);
    expect(paymentGet).toHaveBeenCalledTimes(1);

    // 31 s depois o MP já aprovou.
    paymentGet.mockResolvedValue({
      id: Number(body.paymentId),
      status: 'approved',
      external_reference: order.id,
      transaction_amount: 100,
      currency_id: 'BRL',
    });
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 1000);
    const r2 = await status(cookie, body.paymentId);
    clock.mockRestore();

    expect(r2.body.status).toBe('approved');
    expect(paymentGet).toHaveBeenCalledTimes(2);
    const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    expect((await prisma.product.findUnique({ where: { id: items[0].productId } })).stock).toBe(9);

    // Já aprovado: não consulta mais.
    await status(cookie, body.paymentId);
    expect(paymentGet).toHaveBeenCalledTimes(2);
  });

  it('MP fora do ar: responde o status do banco', async () => {
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);
    const { body } = await pix(cookie, order.id);
    paymentGet.mockRejectedValue(new Error('timeout'));

    const res = await status(cookie, body.paymentId);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('waiting_payment');
  });
});

describe('Pagamento cancelado no MP não cancela o pedido', () => {
  it('Pix cancelado depois da troca pelo cartão: pedido continua pagável', async () => {
    const { applyPayment } = require('../src/services/paymentNotification');
    const { user, cookie } = await createUser();
    const order = await createOrder(user.id);
    const { body } = await pix(cookie, order.id);
    await preference(cookie, order.id);

    const result = await applyPayment({
      id: Number(body.paymentId),
      status: 'cancelled',
      external_reference: order.id,
      transaction_amount: 100,
    });
    expect(result.outcome).toBe('ignorado');
    expect((await orderNow(order.id)).status).toBe('waiting_payment');
  });

  it('pedido em análise com pagamento cancelado volta a pagável, como recusado', async () => {
    const { applyPayment } = require('../src/services/paymentNotification');
    const { user } = await createUser();
    const order = await createOrder(user.id, { status: 'in_process', paymentId: '888' });

    const result = await applyPayment({ id: 888, status: 'cancelled', external_reference: order.id, transaction_amount: 100 });
    expect(result.status).toBe('rejected');
    expect((await orderNow(order.id)).status).toBe('rejected');
  });
});
