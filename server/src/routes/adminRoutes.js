const express = require('express');
const { body, param, query } = require('express-validator');
const { adminGetAll, getStats, updateStatus, VALID_STATUSES } = require('../controllers/orderController');
const authMiddleware = require('../middleware/auth');
const adminOnly = require('../middleware/adminOnly');
const { validate } = require('../middleware/validate');

// Rotas do painel. Único lugar delas: antes viviam em `orderRoutes` (onde
// `GET /:id` engolia `/admin/all`, S-C6) e duplicadas inline no `app.js`.
// `PUT /settings` e `/uploads` têm roteadores próprios, também sob `/api/admin`.
const router = express.Router();

router.get(
  '/orders',
  authMiddleware,
  adminOnly,
  query('status').optional().isIn(VALID_STATUSES).withMessage('Status inválido.'),
  query('page').optional().isInt({ min: 1 }).withMessage('Página inválida.').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limite: de 1 a 100.').toInt(),
  validate,
  adminGetAll
);

router.put(
  '/orders/:id/status',
  authMiddleware,
  adminOnly,
  param('id').isUUID().withMessage('Pedido inválido.'),
  body('status').isIn(VALID_STATUSES).withMessage('Status inválido.'),
  validate,
  updateStatus
);

router.get('/stats', authMiddleware, adminOnly, getStats);

module.exports = router;
