const express = require('express');
const { body, param } = require('express-validator');
const { getCart, addItem, updateItem, removeItem, clearCart } = require('../controllers/cartController');
const authMiddleware = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();

// Grade da página de produto (`client/src/pages/ProductDetail/ProductDetail.jsx`).
const SIZES = ['PP', 'P', 'M', 'G', 'GG', 'GGG'];
const MAX_QUANTITY = 20;

// Quantidade é sempre inteira e positiva: negativa baixava o total do pedido e,
// na aprovação, aumentava o estoque (S-C1).
const quantity = (field) => field
  .isInt({ min: 1, max: MAX_QUANTITY }).withMessage(`Quantidade: de 1 a ${MAX_QUANTITY}.`)
  .toInt();

const itemId = param('id').isInt({ min: 1 }).withMessage('Item inválido.').toInt();

router.use(authMiddleware);

router.get('/', getCart);
router.post(
  '/items',
  body('productId').isInt({ min: 1 }).withMessage('Produto inválido.').toInt(),
  quantity(body('quantity').default(1)),
  body('size').optional().isIn(SIZES).withMessage('Tamanho inválido.'),
  validate,
  addItem
);
router.put('/items/:id', itemId, quantity(body('quantity')), validate, updateItem);
router.delete('/items/:id', itemId, validate, removeItem);
router.delete('/', clearCart);

module.exports = router;
