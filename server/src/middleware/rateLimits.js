// Limites por cliente nas rotas que custam caro (S-I17). Antes só o login tinha
// limite: um cliente podia gerar centenas de cobranças Pix por minuto no MP.
//
// Contados por usuário logado (estas rotas exigem login), não por IP: atrás de um
// proxy ou de uma rede compartilhada, vários clientes têm o mesmo IP.

const rateLimit = require('express-rate-limit');

const perUser = (max, message) =>
  rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: (req) => `user:${req.user.id}`,
    message: { message },
    standardHeaders: true,
    legacyHeaders: false,
  });

// Gerar Pix ou ir para o checkout do MP. Um cliente de verdade faz isso poucas
// vezes por pedido.
const chargeLimiter = perUser(10, 'Muitas tentativas de pagamento. Aguarde 1 minuto e tente de novo.');
// A tela do Pix pergunta a cada 5 s (12 por minuto); folga para duas abas.
const statusLimiter = perUser(30, 'Muitas consultas de pagamento. Aguarde 1 minuto.');
// Fechar pedido.
const orderLimiter = perUser(10, 'Muitos pedidos em sequência. Aguarde 1 minuto e tente de novo.');

// Trocar a senha: cada tentativa confere a senha atual, então é também um palpite.
const passwordLimiter = perUser(5, 'Muitas tentativas de trocar a senha. Aguarde 1 minuto.');

module.exports = { chargeLimiter, statusLimiter, orderLimiter, passwordLimiter };
