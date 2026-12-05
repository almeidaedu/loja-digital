import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app, prisma, resetDb, createUser } from './helpers.mjs';

describe('fiação dos testes', () => {
  beforeEach(resetDb);
  afterAll(() => prisma.$disconnect());

  it('o app responde', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('roda contra o banco de teste, não o de desenvolvimento', async () => {
    const [{ db }] = await prisma.$queryRaw`SELECT current_database() AS db`;
    expect(db).toBe('loja_test');
  });

  it('o cookie de sessão do helper autentica', async () => {
    const { user, cookie } = await createUser();
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
  });
});
