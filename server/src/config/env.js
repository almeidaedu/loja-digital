// Configuração do servidor: carrega o `server/.env` uma vez e recusa subir com
// variável obrigatória faltando (S-I16). Antes, sem `API_URL` o MP notificava
// `localhost` e nenhum pedido aprovava; sem `CLIENT_URL` o retorno do checkout ia
// para `undefined/pagamento/sucesso`; sem `JWT_SECRET` o login dava 500.
//
// Quem precisa do ambiente faz `require` deste arquivo primeiro (app.js, seed.js).

const path = require('path');

// Não sobrescreve o que já veio do processo (testes, e2e, painel da hospedagem).
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const REQUIRED = [
  'DATABASE_URL',
  'JWT_SECRET',
  'CLIENT_URL',
  'API_URL',
  'MP_ACCESS_TOKEN',
  'MP_WEBHOOK_SECRET',
];
const URLS = ['CLIENT_URL', 'API_URL'];

/**
 * Problemas da configuração, um por variável. Vazio = pode subir.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
function checkEnv(env) {
  const problems = REQUIRED.filter((name) => !env[name]?.trim()).map((name) => `${name} não definida`);
  for (const name of URLS) {
    const value = env[name]?.trim();
    if (!value) continue;
    try {
      const { protocol } = new URL(value);
      if (!['http:', 'https:'].includes(protocol)) throw new Error();
    } catch {
      problems.push(`${name} não é uma URL http(s): "${value}"`);
    }
  }
  return problems;
}

// `trust proxy` do Express (S-I17). Atrás de proxy reverso (nginx, Render,
// Railway) é preciso confiar nele para `req.ip` ser o IP do cliente; senão o
// limite de login vale para a loja inteira junta. Aceita `true`/`false`, o número
// de proxies na frente (`1`) ou a lista do Express (`loopback`, IPs).
function parseTrustProxy(value) {
  const v = value?.trim();
  if (!v || v === 'false') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

// Nos testes cada arquivo define só o que usa (vitest.config.mjs).
if (process.env.NODE_ENV !== 'test') {
  const problems = checkEnv(process.env);
  if (problems.length) {
    console.error(
      '[config] O servidor não sobe com a configuração incompleta (server/.env):\n' +
        problems.map((p) => `  - ${p}`).join('\n') +
        '\n  Veja server/.env.example.'
    );
    process.exit(1);
  }
}

module.exports = {
  checkEnv,
  parseTrustProxy,
  REQUIRED,
  TRUST_PROXY: parseTrustProxy(process.env.TRUST_PROXY),
};
