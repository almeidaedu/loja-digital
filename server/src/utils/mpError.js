// Falha do Mercado Pago vista pelo cliente da loja: sempre 502 com mensagem
// genérica (S-I13). O SDK rejeita com o JSON da resposta do MP (`{ message,
// status, cause }`, nem é um `Error`), e o tratador de erros repassava o status e a
// mensagem: token inválido chegava ao cliente como `401 "invalid access token"`.

class MercadoPagoError extends Error {
  constructor(cause) {
    super(cause?.message || 'Falha ao falar com o Mercado Pago.');
    this.name = 'MercadoPagoError';
    this.status = 502;
    this.mpStatus = cause?.status;
    this.cause = cause;
  }
}

// `await viaMp(new Payment(mpClient).create(...))`: o resultado passa, a falha
// vira MercadoPagoError.
async function viaMp(promise) {
  try {
    return await promise;
  } catch (err) {
    throw new MercadoPagoError(err);
  }
}

module.exports = { MercadoPagoError, viaMp };
