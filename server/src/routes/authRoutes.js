const express = require('express');
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const { validate } = require('../middleware/validate');
const { register, login, logout, getMe, changePassword } = require('../controllers/authController');
const authMiddleware = require('../middleware/auth');
const { passwordLimiter } = require('../middleware/rateLimits');

const router = express.Router();

// Por IP: antes do login não há usuário para contar. Desligado nos testes, que
// criam dezenas de contas por minuto do mesmo IP (suíte do servidor e e2e).
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  skip: () => process.env.NODE_ENV === 'test',
  message: { message: 'Muitas tentativas. Tente novamente em 1 minuto.' },
  standardHeaders: true,
  legacyHeaders: false,
});


router.post(
  '/register',
  authLimiter,
  [
    body('name').trim().notEmpty().withMessage('Nome é obrigatório.'),
    body('email').isEmail().withMessage('E-mail inválido.').normalizeEmail(),
    body('password').isLength({ min: 6 }).withMessage('A senha deve ter no mínimo 6 caracteres.'),
  ],
  validate,
  register
);

router.post(
  '/login',
  authLimiter,
  [
    body('email').isEmail().withMessage('E-mail inválido.').normalizeEmail(),
    body('password').notEmpty().withMessage('Senha obrigatória.'),
  ],
  validate,
  login
);

router.post('/logout', logout);
router.get('/me', authMiddleware, getMe);

// Troca de senha em "Minha conta" (P-C2: a tela chamava esta rota, que não existia).
// Limite por conta: a senha atual é um palpite que se pode repetir.
router.put(
  '/password',
  authMiddleware,
  passwordLimiter,
  [
    body('currentPassword').isString().notEmpty().withMessage('Informe a senha atual.'),
    body('newPassword').isString().isLength({ min: 6 }).withMessage('A nova senha deve ter no mínimo 6 caracteres.'),
  ],
  validate,
  changePassword
);

module.exports = router;
