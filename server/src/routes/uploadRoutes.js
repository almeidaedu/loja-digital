const express = require('express');
const multer = require('multer');
const authMiddleware = require('../middleware/auth');
const adminOnly = require('../middleware/adminOnly');
const { saveProductImage } = require('../services/imageStorage');

const router = express.Router();

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Em memória: o arquivo bruto nunca vai para o disco, só o webp já tratado.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 0 },
  fileFilter: (_req, file, cb) => {
    if (ACCEPTED_TYPES.has(file.mimetype)) return cb(null, true);
    const err = new Error('Use uma imagem JPG, PNG ou WebP.');
    err.status = 415;
    cb(err);
  },
}).single('image');

// Traduz os erros do multer para o formato `{ message }` do resto da API.
function receiveImage(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 422).json({
        message: tooLarge ? 'A imagem passa de 5 MB.' : 'Envie um arquivo só, no campo "image".',
      });
    }
    next(err);
  });
}

// POST /api/admin/uploads/products → 201 { url }
router.post('/products', authMiddleware, adminOnly, receiveImage, async (req, res, next) => {
  try {
    if (!req.file) return res.status(422).json({ message: 'Nenhuma imagem enviada.' });
    const url = await saveProductImage(req.file.buffer);
    res.status(201).json({ url });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
