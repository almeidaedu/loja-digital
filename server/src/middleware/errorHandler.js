// Erro centralizado: cada falha conhecida com o status certo (S-I13) e um log que
// não vaza dados (S-M15).

const { Prisma } = require('@prisma/client');
const { MercadoPagoError } = require('../utils/mpError');

// Erros do Prisma que são culpa da requisição, não do servidor.
const PRISMA_ERRORS = {
  P2002: [409, 'Já existe um registro com esses dados.'],
  P2025: [404, 'Registro não encontrado.'],
  P2003: [422, 'Referência a um registro que não existe.'],
};

function classify(err) {
  if (err instanceof MercadoPagoError) {
    return { status: 502, message: 'O Mercado Pago não respondeu como esperado. Tente novamente em instantes.' };
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && PRISMA_ERRORS[err.code]) {
    const [status, message] = PRISMA_ERRORS[err.code];
    return { status, message };
  }
  // Só `Error` de verdade com status 4xx tem mensagem própria para o cliente
  // (validação, JSON malformado, recusas dos services). Objeto qualquer lançado
  // por uma biblioteca nunca tem a mensagem repassada.
  const status = err instanceof Error ? err.status || err.statusCode : undefined;
  if (status >= 400 && status < 500) {
    return { status, message: err.message || 'Requisição inválida.' };
  }
  return { status: 500, message: 'Erro interno do servidor.' };
}

// Só código e mensagem. O objeto inteiro de um erro do Prisma traz os argumentos
// da query (e-mail, hash de senha); a mensagem de um erro de validação do Prisma
// também, por isso dele vai só a última linha.
function describe(err) {
  if (!(err instanceof Error)) return `objeto lançado: ${JSON.stringify(err)?.slice(0, 300)}`;
  if (err instanceof Prisma.PrismaClientValidationError) {
    return `${err.name}: ${err.message.trim().split('\n').at(-1)}`;
  }
  const code = err.code ? ` ${err.code}` : '';
  const meta = err.meta?.target ? ` (${[].concat(err.meta.target).join(', ')})` : '';
  const mp = err instanceof MercadoPagoError ? ` [MP ${err.mpStatus ?? 'sem status'}]` : '';
  return `${err.name}${code}${meta}${mp}: ${err.message}`;
}

function errorHandler(err, req, res, _next) {
  const { status, message } = classify(err);
  const line = `[error] ${req.method} ${req.path} → ${status} ${describe(err)}`;
  if (status >= 500) {
    // Pilha só do inesperado; erro de requisição não precisa dela.
    const showStack = status === 500 && err instanceof Error && !err.name.startsWith('PrismaClient');
    console.error(showStack ? `${line}\n${err.stack}` : line);
  } else {
    console.warn(line);
  }
  res.status(status).json({ message });
}

module.exports = errorHandler;
