const express = require('express');
const { body, param } = require('express-validator');
const { createOrder, getMyOrders, getOneOrder } = require('../controllers/orderController');
const authMiddleware = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { orderLimiter } = require('../middleware/rateLimits');

const router = express.Router();

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB',
  'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

const text = (field, label, max) => body(`shippingAddress.${field}`)
  .isString().withMessage(`${label}: obrigatório.`)
  .trim()
  .isLength({ min: 1, max }).withMessage(`${label}: de 1 a ${max} caracteres.`);

// Endereço com os campos do checkout (`client/src/pages/Checkout/Checkout.jsx`).
// Só estes campos são gravados: o resto do objeto é descartado (S-I7).
const addressRules = [
  body('shippingAddress').isObject().withMessage('Endereço de entrega obrigatório.'),
  body('shippingAddress.cep')
    .customSanitizer((v) => (typeof v === 'string' ? v.replace(/\D/g, '') : v))
    .matches(/^\d{8}$/).withMessage('CEP: 8 dígitos.'),
  text('street', 'Rua', 120),
  text('number', 'Número', 10),
  body('shippingAddress.complement').optional({ values: 'falsy' }).isString().trim()
    .isLength({ max: 60 }).withMessage('Complemento: até 60 caracteres.'),
  text('neighborhood', 'Bairro', 60),
  text('city', 'Cidade', 60),
  body('shippingAddress.state').isIn(UFS).withMessage('UF inválida.'),
];

router.use(authMiddleware);

router.post('/', orderLimiter, addressRules, validate, createOrder);
router.get('/', getMyOrders);
router.get('/:id', param('id').isUUID().withMessage('Pedido inválido.'), validate, getOneOrder);

module.exports = router;
