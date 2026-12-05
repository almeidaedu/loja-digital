import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, resetDb } from './helpers.mjs';

let seq = 0;

// Conta criada pela rota (senha com hash de verdade), com o cookie da sessão.
async function register(password = 'senha-antiga') {
  seq += 1;
  const email = `conta${seq}@teste.dev`;
  const res = await request(app).post('/api/auth/register').send({ name: 'Cliente', email, password });
  expect(res.status).toBe(201);
  return { email, cookie: res.headers['set-cookie'][0].split(';')[0] };
}

const changePassword = (cookie, body) => {
  const req = request(app).put('/api/auth/password');
  if (cookie) req.set('Cookie', cookie);
  return req.send(body);
};
const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

beforeEach(async () => {
  await resetDb();
});

describe('P-C2: troca de senha', () => {
  it('senha atual errada → 422 no campo currentPassword, e a senha não muda', async () => {
    const { email, cookie } = await register();
    const res = await changePassword(cookie, { currentPassword: 'errada', newPassword: 'senha-nova' });
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ message: 'Senha atual incorreta.', field: 'currentPassword' });
    expect((await login(email, 'senha-antiga')).status).toBe(200);
  });

  it('certa → 204; login novo só com a senha nova', async () => {
    const { email, cookie } = await register();
    const res = await changePassword(cookie, { currentPassword: 'senha-antiga', newPassword: 'senha-nova' });
    expect(res.status).toBe(204);
    expect((await login(email, 'senha-nova')).status).toBe(200);
    expect((await login(email, 'senha-antiga')).status).toBe(401);
  });

  it('nova senha curta → 422 no campo newPassword', async () => {
    const { cookie } = await register();
    const res = await changePassword(cookie, { currentPassword: 'senha-antiga', newPassword: '123' });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('newPassword');
  });

  it('nova igual à atual → 422 no campo newPassword', async () => {
    const { cookie } = await register();
    const res = await changePassword(cookie, { currentPassword: 'senha-antiga', newPassword: 'senha-antiga' });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('newPassword');
  });

  it('6ª tentativa no mesmo minuto → 429, mesmo com a senha certa', async () => {
    const { cookie } = await register();
    for (let i = 0; i < 5; i += 1) {
      expect((await changePassword(cookie, { currentPassword: 'chute', newPassword: 'senha-nova' })).status).toBe(422);
    }
    const res = await changePassword(cookie, { currentPassword: 'senha-antiga', newPassword: 'senha-nova' });
    expect(res.status).toBe(429);
  });

  it('sem sessão → 401', async () => {
    const res = await changePassword(null, { currentPassword: 'x', newPassword: 'senha-nova' });
    expect(res.status).toBe(401);
  });
});
