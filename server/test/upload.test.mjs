import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { app, prisma, resetDb, createUser, createProduct } from './helpers.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const { UPLOAD_DIR } = require('../src/services/imageStorage');

const ROUTE = '/api/admin/uploads/products';

const photo = ({ width = 2400, height = 1600, format = 'jpeg' } = {}) =>
  sharp({ create: { width, height, channels: 3, background: '#2a7' } })[format]().toBuffer();

const fileOnDisk = (url) => path.join(UPLOAD_DIR, 'products', path.basename(url));

async function uploadAs(cookie, buffer, { filename = 'foto.jpg', contentType = 'image/jpeg' } = {}) {
  return request(app)
    .post(ROUTE)
    .set('Cookie', cookie)
    .attach('image', buffer, { filename, contentType });
}

beforeEach(async () => {
  await resetDb();
  await fs.rm(UPLOAD_DIR, { recursive: true, force: true });
});

afterAll(() => fs.rm(UPLOAD_DIR, { recursive: true, force: true }));

describe('POST /api/admin/uploads/products', () => {
  it('admin envia JPG grande: vira webp de até 1200px, servido em /uploads', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await uploadAs(cookie, await photo());

    expect(res.status, res.text).toBe(201);
    expect(res.body.url).toMatch(/^\/uploads\/products\/[0-9a-f-]{36}\.webp$/);

    const meta = await sharp(await fs.readFile(fileOnDisk(res.body.url))).metadata();
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width, meta.height)).toBe(1200);

    const served = await request(app).get(res.body.url);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('imagem pequena não é ampliada', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await uploadAs(cookie, await photo({ width: 400, height: 300, format: 'png' }), {
      filename: 'foto.png',
      contentType: 'image/png',
    });
    expect(res.status).toBe(201);
    const meta = await sharp(await fs.readFile(fileOnDisk(res.body.url))).metadata();
    expect([meta.width, meta.height]).toEqual([400, 300]);
  });

  it('cliente comum recebe 403 e nada é gravado', async () => {
    const { cookie } = await createUser();
    const res = await uploadAs(cookie, await photo());
    expect(res.status).toBe(403);
    await expect(fs.readdir(path.join(UPLOAD_DIR, 'products'))).rejects.toThrow();
  });

  it('sem login recebe 401', async () => {
    const res = await request(app).post(ROUTE).attach('image', await photo(), 'foto.jpg');
    expect(res.status).toBe(401);
  });

  it('tipo fora da lista (SVG) → 415', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await uploadAs(cookie, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), {
      filename: 'x.svg',
      contentType: 'image/svg+xml',
    });
    expect(res.status).toBe(415);
    expect(res.body.message).toMatch(/JPG, PNG ou WebP/);
  });

  it('arquivo que diz ser JPG mas não é imagem → 422', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await uploadAs(cookie, Buffer.from('isto não é uma foto'));
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/imagem válida/);
  });

  it('SVG disfarçado de PNG → 422 (o formato é conferido depois de decodificar)', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    const res = await uploadAs(cookie, svg, { filename: 'x.png', contentType: 'image/png' });
    expect(res.status).toBe(422);
  });

  it('acima de 5 MB → 413', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await uploadAs(cookie, Buffer.alloc(5 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
  });

  it('sem arquivo → 422', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const res = await request(app).post(ROUTE).set('Cookie', cookie);
    expect(res.status).toBe(422);
  });
});

describe('imagem no produto', () => {
  it('trocar a foto apaga o arquivo antigo do disco', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const first = (await uploadAs(cookie, await photo())).body.url;
    const second = (await uploadAs(cookie, await photo())).body.url;
    const product = await createProduct({ imageUrl: first });

    const res = await request(app)
      .put(`/api/products/${product.id}`)
      .set('Cookie', cookie)
      .send({ imageUrl: second });

    expect(res.status, res.text).toBe(200);
    expect(res.body.product.imageUrl).toBe(second);
    await expect(fs.access(fileOnDisk(first))).rejects.toThrow();
    await expect(fs.access(fileOnDisk(second))).resolves.toBeUndefined();
  });

  it('editar outro campo não mexe na foto', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const url = (await uploadAs(cookie, await photo())).body.url;
    const product = await createProduct({ imageUrl: url });

    await request(app).put(`/api/products/${product.id}`).set('Cookie', cookie).send({ stock: 3 });

    await expect(fs.access(fileOnDisk(url))).resolves.toBeUndefined();
    expect((await prisma.product.findUnique({ where: { id: product.id } })).imageUrl).toBe(url);
  });

  it.each([
    'javascript:alert(1)',
    'http://site-sem-tls.com/a.jpg',
    '//outro-dominio.com/a.jpg',
  ])('imageUrl "%s" → 422', async (imageUrl) => {
    const { cookie } = await createUser({ role: 'admin' });
    const product = await createProduct();
    const res = await request(app)
      .put(`/api/products/${product.id}`)
      .set('Cookie', cookie)
      .send({ imageUrl });
    expect(res.status).toBe(422);
  });

  it('imageUrl vazio limpa a foto', async () => {
    const { cookie } = await createUser({ role: 'admin' });
    const product = await createProduct({ imageUrl: '/images/demo/camisa-lisa-verde.svg' });
    const res = await request(app)
      .put(`/api/products/${product.id}`)
      .set('Cookie', cookie)
      .send({ imageUrl: '' });
    expect(res.status).toBe(200);
    expect(res.body.product.imageUrl).toBeNull();
  });
});
