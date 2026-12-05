const express = require('express');
const { body, param } = require('express-validator');
const { validate } = require('../middleware/validate');
const { getFeatured, getAll, getOne, adminGetAll, create, update, remove } = require('../controllers/productController');
const authMiddleware = require('../middleware/auth');
const adminOnly = require('../middleware/adminOnly');

const router = express.Router();


// Inputs de formulário chegam como string — as regras convertem para os tipos do schema
const optionalFields = [
  body('stock').optional({ values: 'falsy' }).isInt({ min: 0 }).withMessage('Estoque inválido.').toInt(),
  body('originalPrice').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Preço original inválido.').toFloat(),
  body('badge').optional({ values: 'falsy' }).isIn(['best_seller', 'urgency', 'new']).withMessage('Badge inválido.'),
  body('featured').optional().isBoolean({ loose: true }).toBoolean(),
  body('active').optional().isBoolean({ loose: true }).toBoolean(),
  // Foto enviada pelo painel, arquivo da própria vitrine ou endereço https.
  // Vazio limpa a imagem.
  body('imageUrl').optional({ values: 'falsy' }).isString().withMessage('Imagem inválida.').trim()
    .isLength({ max: 500 }).withMessage('Endereço da imagem longo demais.')
    .matches(/^(\/uploads\/products\/|\/images\/|https:\/\/)/).withMessage('Imagem inválida: envie um arquivo pelo painel.'),
];

const createRules = [
  body('name').trim().notEmpty().withMessage('Nome é obrigatório.'),
  body('price').notEmpty().withMessage('Preço é obrigatório.').isFloat({ min: 0 }).withMessage('Preço inválido.').toFloat(),
  body('categoryId').notEmpty().withMessage('Categoria é obrigatória.').isInt().withMessage('Categoria inválida.').toInt(),
  ...optionalFields,
];

const updateRules = [
  body('name').optional().trim().notEmpty().withMessage('Nome não pode ser vazio.'),
  body('price').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Preço inválido.').toFloat(),
  body('categoryId').optional({ values: 'falsy' }).isInt().withMessage('Categoria inválida.').toInt(),
  ...optionalFields,
];

router.get('/featured', getFeatured);
router.get('/', getAll);
router.get('/admin/all', authMiddleware, adminOnly, adminGetAll);
router.get('/:slug', getOne);
router.post('/', authMiddleware, adminOnly, createRules, validate, create);
const idParam = param('id').isInt({ min: 1 }).withMessage('Produto inválido.').toInt();

router.put('/:id', authMiddleware, adminOnly, idParam, updateRules, validate, update);
router.delete('/:id', authMiddleware, adminOnly, idParam, validate, remove);

module.exports = router;
