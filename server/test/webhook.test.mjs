import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import request from 'supertest';
import { app, prisma, resetDb, createUser, createProduct, signWebhook } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { Payment } = require('mercadopago');
const { verifyMpSignature } = require('../src/utils/mpSignatureVerify');

const PAYMENT_ID = '1319876543';

// Pedido com itens, no status pedido, como o checkout deixaria.
async function createOrder({ status = 'waiting_payment', items, totalAmount, paymentId = null } = {}) {
  const { user } = await createUser();
  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  return prisma.order.create({
    data: {
      userId: user.id,
      status,
      subtotal,
      shippingCost: 0,
      totalAmount: totalAmount ?? subtotal,
      paymentId,
      items: {
        create: items.map((i) => ({
          productId: i.productId,
          productName: i.name ?? 'Camisa',
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          size: 'M',
        })),
      },
    },
    include: { items: true },
  });
}

// O que o SDK devolve em `Payment.get`, só com os campos usados.
const mpPayment = (order, over = {}) => ({
  id: Number(PAYMENT_ID),
  status: 'approved',
  external_reference: order.id,
  transaction_amount: Number(order.totalAmount),
  currency_id: 'BRL',
  ...over,
});

function notify(dataId = PAYMENT_ID, { headers, body = { type: 'payment', data: { id: dataId } } } = {}) {
  return request(app)
    .post(`/api/payments/webhook?data.id=${dataId}&type=payment`)
    .set('Content-Type', 'application/json')
    .set(headers ?? signWebhook(dataId))
    .send(JSON.stringify(body));
}

const orderNow = (id) => prisma.order.findUnique({ where: { id } });
const stockOf = async (id) => (await prisma.product.findUnique({ where: { id } })).stock;

let paymentGet;

beforeEach(async () => {
  await resetDb();
  paymentGet = vi.spyOn(Payment.prototype, 'get');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('verifyMpSignature (S-C8)', () => {
  const now = 1_704_908_010_000;
  const ts = String(now / 1000);

  it('aceita o formato real, com vírgula', () => {
    const h = signWebhook('123', { ts });
    expect(verifyMpSignature(h['x-signature'], h['x-request-id'], '123', now)).toBe(true);
  });

  it('aceita espaço depois da vírgula', () => {
    const h = signWebhook('123', { ts });
    const spaced = h['x-signature'].replace(',', ', ');
    expect(verifyMpSignature(spaced, h['x-request-id'], '123', now)).toBe(true);
  });

  it('data.id alfanumérico vai em minúsculas no manifesto', () => {
    const h = signWebhook('abc123', { ts });
    expect(verifyMpSignature(h['x-signature'], h['x-request-id'], 'ABC123', now)).toBe(true);
  });

  it('recusa o formato com ponto e vírgula, hmac errado e id trocado', () => {
    const h = signWebhook('123', { ts });
    const rid = h['x-request-id'];
    expect(verifyMpSignature(h['x-signature'].replace(',', ';'), rid, '123', now)).toBe(false);
    expect(verifyMpSignature(`ts=${ts},v1=${'0'.repeat(64)}`, rid, '123', now)).toBe(false);
    expect(verifyMpSignature(h['x-signature'], rid, '124', now)).toBe(false);
    expect(verifyMpSignature(h['x-signature'], crypto.randomUUID(), '123', now)).toBe(false);
  });

  it('recusa ts fora da janela de 5 minutos, nos dois sentidos', () => {
    const h = signWebhook('123', { ts });
    expect(verifyMpSignature(h['x-signature'], h['x-request-id'], '123', now + 6 * 60_000)).toBe(false);
    expect(verifyMpSignature(h['x-signature'], h['x-request-id'], '123', now - 6 * 60_000)).toBe(false);
    expect(verifyMpSignature(h['x-signature'], h['x-request-id'], '123', now + 4 * 60_000)).toBe(true);
  });

  it('v1 de tamanho diferente não lança, só recusa', () => {
    expect(verifyMpSignature(`ts=${ts},v1=abc`, 'r', '123', now)).toBe(false);
  });

  it('argumento faltando → false', () => {
    expect(verifyMpSignature(undefined, 'r', '1')).toBe(false);
    expect(verifyMpSignature('ts=1,v1=a', undefined, '1')).toBe(false);
    expect(verifyMpSignature('ts=1,v1=a', 'r', undefined)).toBe(false);
  });
});

describe('POST /api/payments/webhook: portaria', () => {
  it('sem header de assinatura → 401, e o MP não é consultado', async () => {
    const res = await notify(PAYMENT_ID, { headers: {} });
    expect(res.status).toBe(401);
    expect(paymentGet).not.toHaveBeenCalled();
  });

  it('assinatura de outro secret → 401', async () => {
    const res = await notify(PAYMENT_ID, { headers: signWebhook(PAYMENT_ID, { secret: 'outro' }) });
    expect(res.status).toBe(401);
  });

  it('ts velho (notificação reenviada por terceiro) → 401', async () => {
    const old = Math.floor(Date.now() / 1000) - 3600;
    const res = await notify(PAYMENT_ID, { headers: signWebhook(PAYMENT_ID, { ts: old }) });
    expect(res.status).toBe(401);
  });

  it('sem MP_WEBHOOK_SECRET configurado → 401 (antes aceitava tudo)', async () => {
    const saved = process.env.MP_WEBHOOK_SECRET;
    const headers = signWebhook(PAYMENT_ID);
    delete process.env.MP_WEBHOOK_SECRET;
    try {
      expect((await notify(PAYMENT_ID, { headers })).status).toBe(401);
    } finally {
      process.env.MP_WEBHOOK_SECRET = saved;
    }
  });

  it('tipo diferente de payment → 200 sem consultar o MP', async () => {
    const res = await notify(PAYMENT_ID, { body: { type: 'merchant_order', data: { id: PAYMENT_ID } } });
    expect(res.status).toBe(200);
    expect(paymentGet).not.toHaveBeenCalled();
  });

  it('pagamento sem pedido conhecido → 200 (nada a fazer, não adianta reenviar)', async () => {
    paymentGet.mockResolvedValue({ id: 1, status: 'approved', external_reference: crypto.randomUUID() });
    expect((await notify()).status).toBe(200);
  });

  it('MP fora do ar → 500, para o MP reenviar', async () => {
    paymentGet.mockRejectedValue(new Error('timeout'));
    expect((await notify()).status).toBe(500);
  });

  // Erro real do banco: outro pedido já tem este paymentId (índice único).
  it('erro do banco → 500, e nada muda (nem pedido, nem estoque)', async () => {
    const product = await createProduct({ stock: 5 });
    await createOrder({ status: 'approved', paymentId: PAYMENT_ID, items: [{ productId: product.id, unitPrice: 1, quantity: 1 }] });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order));

    expect((await notify()).status).toBe(500);
    expect((await orderNow(order.id)).status).toBe('waiting_payment');
    expect(await stockOf(product.id)).toBe(5);
  });
});

describe('aprovação e estoque (S-C2, S-C3)', () => {
  it('aprova, guarda o paymentId e baixa o estoque', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 2 }] });
    paymentGet.mockResolvedValue(mpPayment(order));

    expect((await notify()).status).toBe(200);
    const after = await orderNow(order.id);
    expect(after.status).toBe('approved');
    expect(after.paymentId).toBe(PAYMENT_ID);
    expect(await stockOf(product.id)).toBe(3);
  });

  it('3 notificações em sequência → estoque baixa uma vez', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 2 }] });
    paymentGet.mockResolvedValue(mpPayment(order));

    for (let i = 0; i < 3; i += 1) expect((await notify()).status).toBe(200);
    expect(await stockOf(product.id)).toBe(3);
  });

  it('3 notificações ao mesmo tempo → estoque baixa uma vez', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 2 }] });
    paymentGet.mockResolvedValue(mpPayment(order));

    const results = await Promise.all([notify(), notify(), notify()]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await stockOf(product.id)).toBe(3);
    expect((await orderNow(order.id)).status).toBe('approved');
  });

  it('item de produto apagado (productId nulo) não trava a aprovação', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({
      items: [
        { productId: product.id, unitPrice: 100, quantity: 1 },
        { productId: null, unitPrice: 50, quantity: 1, name: 'Produto removido' },
      ],
    });
    paymentGet.mockResolvedValue(mpPayment(order));

    await notify();
    expect((await orderNow(order.id)).status).toBe('approved');
    expect(await stockOf(product.id)).toBe(4);
  });

  it('Checkout Pro: frete em shipping_amount conta no valor pago', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 1 }], totalAmount: 115 });
    paymentGet.mockResolvedValue(mpPayment(order, { transaction_amount: 100, shipping_amount: 15 }));

    await notify();
    expect((await orderNow(order.id)).status).toBe('approved');
  });
});

describe('aprovação com problema vai para revisão (S-I3)', () => {
  it('valor pago diferente do total → stock_review, estoque intacto', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 200, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order, { transaction_amount: 10 }));

    expect((await notify()).status).toBe(200);
    expect((await orderNow(order.id)).status).toBe('stock_review');
    expect(await stockOf(product.id)).toBe(5);
  });

  it('moeda diferente de BRL → stock_review', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order, { currency_id: 'USD' }));

    await notify();
    expect((await orderNow(order.id)).status).toBe('stock_review');
  });

  it('falta estoque de um item → stock_review e NENHUM item é baixado', async () => {
    const tem = await createProduct({ stock: 5 });
    const falta = await createProduct({ stock: 1 });
    const order = await createOrder({
      items: [
        { productId: tem.id, unitPrice: 100, quantity: 2 },
        { productId: falta.id, unitPrice: 100, quantity: 3 },
      ],
    });
    paymentGet.mockResolvedValue(mpPayment(order));

    expect((await notify()).status).toBe(200);
    expect((await orderNow(order.id)).status).toBe('stock_review');
    expect(await stockOf(tem.id)).toBe(5);
    expect(await stockOf(falta.id)).toBe(1);
  });

  it('pagamento aprovado de pedido já cancelado → stock_review', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ status: 'cancelled', items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order));

    await notify();
    expect((await orderNow(order.id)).status).toBe('stock_review');
    expect(await stockOf(product.id)).toBe(5);
  });
});

describe('ordem e repetição das notificações (S-C5, S-I1)', () => {
  it('cancelled depois de approved → continua approved', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order));
    await notify();

    paymentGet.mockResolvedValue(mpPayment(order, { status: 'cancelled' }));
    expect((await notify()).status).toBe(200);
    expect((await orderNow(order.id)).status).toBe('approved');
  });

  it('pending atrasado depois de approved → continua approved', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order));
    await notify();
    paymentGet.mockResolvedValue(mpPayment(order, { status: 'pending' }));
    await notify();
    expect((await orderNow(order.id)).status).toBe('approved');
  });

  it('estorno de pedido aprovado → refunded', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ status: 'approved', paymentId: PAYMENT_ID, items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order, { status: 'refunded' }));

    await notify();
    expect((await orderNow(order.id)).status).toBe('refunded');
  });

  it('notificação de um Pix antigo (outro paymentId) não mexe no pedido', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ paymentId: '999', items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order, { status: 'rejected' }));

    await notify();
    const after = await orderNow(order.id);
    expect(after.status).toBe('waiting_payment');
    expect(after.paymentId).toBe('999');
  });

  it('mas um Pix antigo que APROVA um pedido pagável é aceito (o dinheiro entrou)', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ paymentId: '999', items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order));

    await notify();
    const after = await orderNow(order.id);
    expect(after.status).toBe('approved');
    expect(after.paymentId).toBe(PAYMENT_ID);
  });

  it('recusado → rejected; o pedido continua pagável', async () => {
    const product = await createProduct({ stock: 5 });
    const order = await createOrder({ items: [{ productId: product.id, unitPrice: 100, quantity: 1 }] });
    paymentGet.mockResolvedValue(mpPayment(order, { status: 'rejected' }));

    await notify();
    expect((await orderNow(order.id)).status).toBe('rejected');
    expect(await stockOf(product.id)).toBe(5);
  });
});

