const express = require('express');
const { body, param } = require('express-validator');
const { createPreference, createPix, getStatus, webhook } = require('../controllers/paymentController');
const authMiddleware = require('../middleware/auth');
const { validate, isCpf } = require('../middleware/validate');
const { chargeLimiter, statusLimiter } = require('../middleware/rateLimits');

const router = express.Router();

// Sem `orderId`, o Prisma ignorava o `where: { id: undefined }` e o pagamento
// saía com o total do primeiro pedido do usuário (S-C7).
const orderId = body('orderId').isUUID().withMessage('Pedido inválido.');

// Webhook não usa authMiddleware (chamado pelo MP, não pelo usuário)
// Body já é express.raw() — veja app.js
router.post('/webhook', webhook);

router.use(authMiddleware);
router.post('/preference', chargeLimiter, orderId, validate, createPreference);
router.post(
  '/pix',
  chargeLimiter,
  orderId,
  body('payerCPF').custom(isCpf).withMessage('CPF inválido.'),
  body('payerEmail').optional({ values: 'falsy' }).isEmail().withMessage('E-mail do pagador inválido.'),
  validate,
  createPix
);
router.get('/status/:paymentId', statusLimiter, param('paymentId').matches(/^\d{1,20}$/).withMessage('Pagamento inválido.'), validate, getStatus);

module.exports = router;
