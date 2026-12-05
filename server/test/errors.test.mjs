import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import request from 'supertest';
import { app, prisma, resetDb, createUser } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { Payment, Preference } = require('mercadopago');

let warn;
let error;

beforeEach(async () => {
  await resetDb();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});

const logged = (spy) => spy.mock.calls.map((c) => c.join(' ')).join('\n');

async function adminWithCategory() {
  const { cookie } = await createUser({ role: 'admin' });
  const category = await prisma.category.create({ data: { name: 'Camisas', slug: 'camisas' } });
  return { cookie, category };
}

const newProduct = (cookie, body) =>
  request(app).post('/api/products').set('Cookie', cookie).send(body);

describe('S-I13: erros do banco com o status certo', () => {
  it('produto com nome repetido (slug duplicado) → 409, não 500', async () => {
    const { cookie, category } = await adminWithCategory();
    const body = { name: 'Camisa Azul', price: 100, categoryId: category.id, description: 'descrição-secreta' };
    expect((await newProduct(cookie, body)).status).toBe(201);

    const res = await newProduct(cookie, body);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Já existe um registro com esses dados.');
  });

  it('S-M15: o log tem código e campo, sem os dados da query', async () => {
    const { cookie, category } = await adminWithCategory();
    const body = { name: 'Camisa Azul', price: 100, categoryId: category.id, description: 'descrição-secreta' };
    await newProduct(cookie, body);
    await newProduct(cookie, body);

    const log = logged(warn);
    expect(log).toContain('P2002');
    expect(log).toContain('slug');
    expect(log).not.toContain('descrição-secreta');
  });

  it('editar produto que não existe → 404', async () => {
    const { cookie } = await adminWithCategory();
    const res = await request(app).put('/api/products/999999').set('Cookie', cookie).send({ name: 'Outro nome' });
    expect(res.status).toBe(404);
  });

  it('desativar produto que não existe → 404', async () => {
    const { cookie } = await adminWithCategory();
    const res = await request(app).delete('/api/products/999999').set('Cookie', cookie);
    expect(res.status).toBe(404);
  });

  it('categoria inexistente → 422', async () => {
    const { cookie } = await adminWithCategory();
    const res = await newProduct(cookie, { name: 'Camisa', price: 100, categoryId: 999999 });
    expect(res.status).toBe(422);
  });
});

describe('S-I13: falha do Mercado Pago → 502 genérico', () => {
  async function payableOrder() {
    const { user, cookie } = await createUser();
    const order = await prisma.order.create({
      data: { userId: user.id, status: 'pending', subtotal: 100, shippingCost: 0, totalAmount: 100 },
    });
    return { cookie, order };
  }

  // O SDK rejeita com o JSON da resposta do MP, não com um Error.
  const mpRejection = { message: 'invalid access token', error: 'unauthorized', status: 401, cause: [] };

  it('Pix: a mensagem do MP não chega ao cliente', async () => {
    vi.spyOn(Payment.prototype, 'create').mockRejectedValue(mpRejection);
    const { cookie, order } = await payableOrder();

    const res = await request(app)
      .post('/api/payments/pix')
      .set('Cookie', cookie)
      .send({ orderId: order.id, payerCPF: '529.982.247-25' });
    expect(res.status).toBe(502);
    expect(res.text).not.toContain('invalid access token');
    // O lojista vê no log o que o MP respondeu.
    expect(logged(error)).toContain('MP 401');
  });

  it('Checkout Pro: rede fora do ar também vira 502', async () => {
    vi.spyOn(Preference.prototype, 'create').mockRejectedValue(new TypeError('fetch failed'));
    const { cookie, order } = await payableOrder();

    const res = await request(app).post('/api/payments/preference').set('Cookie', cookie).send({ orderId: order.id });
    expect(res.status).toBe(502);
  });
});

describe('S-M8: a API só aceita JSON', () => {
  it('formulário urlencoded não é lido', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .type('form')
      .send({ email: 'alguem@teste.dev', password: 'qualquer' });
    // Sem corpo lido, a validação recusa: nada de login por formulário de outro site.
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('email');
  });
});

describe('S-I17: limites por cliente', () => {
  const pix = (cookie, orderId) =>
    request(app).post('/api/payments/pix').set('Cookie', cookie).send({ orderId, payerCPF: '529.982.247-25' });

  it('11ª cobrança no mesmo minuto → 429; outro cliente segue livre', async () => {
    const { cookie } = await createUser();
    const ghost = '00000000-0000-4000-8000-000000000000';
    for (let i = 0; i < 10; i += 1) {
      expect((await pix(cookie, ghost)).status).toBe(404);
    }
    const blocked = await pix(cookie, ghost);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/Muitas tentativas de pagamento/);

    const { cookie: other } = await createUser();
    expect((await pix(other, ghost)).status).toBe(404);
  });

  it('11º pedido no mesmo minuto → 429', async () => {
    const { cookie } = await createUser();
    // Carrinho vazio: o pedido é recusado, mas a tentativa conta.
    const address = {
      cep: '01310100', street: 'Avenida Paulista', number: '1000',
      neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP',
    };
    for (let i = 0; i < 10; i += 1) {
      await request(app).post('/api/orders').set('Cookie', cookie).send({ shippingAddress: address });
    }
    const res = await request(app).post('/api/orders').set('Cookie', cookie).send({ shippingAddress: address });
    expect(res.status).toBe(429);
  });
});
