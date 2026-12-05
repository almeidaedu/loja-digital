import { createRequire } from 'node:module';
import crypto from 'node:crypto';

// O servidor é CommonJS. Carregar por `require` faz o teste dividir o cache de
// módulos com o app: o `prisma` daqui é a mesma instância que os controllers
// usam, e um `vi.spyOn` no SDK do Mercado Pago pega as chamadas do app.
// (`vi.mock` não intercepta `require`.)
const require = createRequire(import.meta.url);

export const app = require('../app');
export const prisma = require('../src/config/database');
const { signToken } = require('../src/utils/jwt');

const TABLES = ['order_items', 'orders', 'cart_items', 'products', 'categories', 'users', 'store_settings'];

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`
  );
}

let userSeq = 0;

// Usuário direto no banco, com o cookie de sessão pronto para o supertest.
// A senha não é hash de verdade: quem precisar de login usa a rota.
export async function createUser({ role = 'customer', name = 'Cliente Teste' } = {}) {
  userSeq += 1;
  const user = await prisma.user.create({
    data: { name, email: `usuario${userSeq}@teste.dev`, password: 'nao-usada', role },
  });
  const token = signToken({ id: user.id, email: user.email, role: user.role });
  return { user, cookie: `token=${token}` };
}

let productSeq = 0;

export async function createProduct({ price = 100, stock = 10, active = true, ...rest } = {}) {
  productSeq += 1;
  return prisma.product.create({
    data: { name: `Produto ${productSeq}`, slug: `produto-${productSeq}`, price, stock, active, ...rest },
  });
}

// Headers de uma notificação do Mercado Pago assinada com o secret de teste, no
// formato real da documentação: `ts=<segundos>,v1=<hmac>`, separado por
// vírgula. O `mpSignatureVerify.js` atual separa por `;` e recusa isso: é o
// achado S-C8, corrigido na Fase 4 do plano de saneamento.
export function signWebhook(dataId, { secret = process.env.MP_WEBHOOK_SECRET, ts = Math.floor(Date.now() / 1000), requestId = crypto.randomUUID() } = {}) {
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId };
}
