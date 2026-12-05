const crypto = require('crypto');

// Assinatura das notificações do Mercado Pago (webhooks).
// https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks
//
// Header `x-signature: ts=1704908010,v1=618c...`, partes separadas por VÍRGULA
// (a versão anterior separava por `;` e recusava toda notificação real, S-C8).
// Manifesto assinado: `id:<data.id da query string>;request-id:<x-request-id>;ts:<ts>;`.

const TOLERANCE_MS = 5 * 60 * 1000;

function parseSignature(header) {
  const parts = {};
  for (const piece of String(header).split(',')) {
    const [key, ...rest] = piece.split('=');
    if (key && rest.length) parts[key.trim()] = rest.join('=').trim();
  }
  return parts;
}

// O exemplo da documentação traz `ts` em segundos (10 dígitos); aceita também
// milissegundos, para não depender de qual dos dois chega.
const tsToMs = (ts) => (ts > 1e12 ? ts : ts * 1000);

/**
 * @param {string} xSignature  header x-signature
 * @param {string} xRequestId  header x-request-id
 * @param {string} dataId      `data.id` da query string (vai em minúsculas no manifesto)
 * @param {number} [now]       relógio, injetável nos testes
 * @returns {boolean}
 */
function verifyMpSignature(xSignature, xRequestId, dataId, now = Date.now()) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret || !xSignature || !xRequestId || !dataId) return false;

  const { ts, v1 } = parseSignature(xSignature);
  if (!ts || !v1 || !/^\d+$/.test(ts) || !/^[0-9a-f]+$/i.test(v1)) return false;

  // Notificação antiga reenviada por quem a interceptou: fora da janela, recusa.
  if (Math.abs(now - tsToMs(Number(ts))) > TOLERANCE_MS) return false;

  const manifest = `id:${String(dataId).toLowerCase()};request-id:${xRequestId};ts:${ts};`;
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(v1.toLowerCase(), 'utf8');
  // `timingSafeEqual` lança com tamanhos diferentes.
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { verifyMpSignature, parseSignature };
