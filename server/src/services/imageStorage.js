// Fotos de produto enviadas pelo painel. Tudo que sabe ONDE a foto mora está
// aqui: hoje é o disco do servidor (`UPLOAD_DIR`, servido em `/uploads`).
// Trocar por S3/R2/Cloudinary é reescrever este arquivo mantendo as funções.

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'));
const PUBLIC_PREFIX = '/uploads/products/';

// Formatos aceitos depois de decodificar: o tipo declarado pelo navegador não
// basta, e SVG fica de fora (pode carregar script).
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_SIDE = 1200;
const MAX_INPUT_PIXELS = 40_000_000; // ~ 8000×5000; barra imagem-bomba

class InvalidImageError extends Error {
  constructor(message) {
    super(message);
    this.status = 422;
  }
}

async function saveProductImage(buffer) {
  const image = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });

  let metadata;
  try {
    metadata = await image.metadata();
  } catch {
    throw new InvalidImageError('Arquivo não é uma imagem válida.');
  }
  if (!ACCEPTED_FORMATS.has(metadata.format)) {
    throw new InvalidImageError('Use uma imagem JPG, PNG ou WebP.');
  }

  // `rotate()` sem argumento aplica a orientação do EXIF (foto de celular) e o
  // webp de saída não leva metadado nenhum (GPS da foto incluso).
  let output;
  try {
    output = await image
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new InvalidImageError('Não foi possível processar a imagem.');
  }

  const name = `${crypto.randomUUID()}.webp`;
  const dir = path.join(UPLOAD_DIR, 'products');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), output);
  return `${PUBLIC_PREFIX}${name}`;
}

const isStoredImage = (url) =>
  typeof url === 'string' && /^\/uploads\/products\/[0-9a-f-]{36}\.webp$/.test(url);

// Apaga a foto antiga quando o produto troca de imagem. Só toca em arquivo que
// este módulo criou (o formato do nome garante que não sai da pasta). Falha de
// remoção não derruba a requisição: o pior caso é um arquivo órfão.
async function removeProductImage(url) {
  if (!isStoredImage(url)) return;
  try {
    await fs.unlink(path.join(UPLOAD_DIR, 'products', path.basename(url)));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[imageStorage] falha ao apagar', url, err);
  }
}

module.exports = { UPLOAD_DIR, saveProductImage, removeProductImage, isStoredImage, InvalidImageError };
