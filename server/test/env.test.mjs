import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { checkEnv, parseTrustProxy, REQUIRED } = require('../src/config/env');

const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const COMPLETE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'segredo',
  CLIENT_URL: 'https://loja.exemplo.dev',
  API_URL: 'https://api.loja.exemplo.dev',
  MP_ACCESS_TOKEN: 'TEST-token',
  MP_WEBHOOK_SECRET: 'segredo-webhook',
};

describe('S-I16: checkEnv', () => {
  it('configuração completa passa', () => {
    expect(checkEnv(COMPLETE)).toEqual([]);
  });

  it.each(REQUIRED)('sem %s → o nome aparece na lista', (name) => {
    expect(checkEnv({ ...COMPLETE, [name]: '' })).toEqual([`${name} não definida`]);
  });

  it('lista todas as que faltam de uma vez', () => {
    expect(checkEnv({})).toHaveLength(REQUIRED.length);
  });

  it.each(['localhost:3001', 'api.loja.dev', 'ftp://loja.dev'])('API_URL "%s" não é URL http(s)', (value) => {
    const [problem] = checkEnv({ ...COMPLETE, API_URL: value });
    expect(problem).toMatch(/^API_URL não é uma URL http\(s\)/);
  });
});

describe('S-I17: TRUST_PROXY', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['true', true],
    ['1', 1],
    ['loopback', 'loopback'],
  ])('%s → %s', (value, expected) => {
    expect(parseTrustProxy(value)).toBe(expected);
  });
});

describe('S-I16: o servidor não sobe mal configurado', () => {
  // Processo de verdade, fora do modo de teste. Variável definida como vazia não é
  // preenchida pelo server/.env (o dotenv não sobrescreve o que já existe).
  function boot(overrides) {
    return spawnSync(process.execPath, ['-e', "require('./src/config/env'); console.log('subiu')"], {
      cwd: serverDir,
      env: { ...process.env, ...COMPLETE, NODE_ENV: 'development', ...overrides },
      encoding: 'utf8',
    });
  }

  it('faltando JWT_SECRET e API_URL: encerra com código 1 e diz quais', () => {
    const result = boot({ JWT_SECRET: '', API_URL: '' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('JWT_SECRET não definida');
    expect(result.stderr).toContain('API_URL não definida');
    expect(result.stdout).not.toContain('subiu');
  });

  it('completo: sobe', () => {
    const result = boot({});
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('subiu');
  });
});
