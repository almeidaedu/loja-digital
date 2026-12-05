const prisma = require('../config/database');

async function getCart(req, res, next) {
  try {
    const items = await prisma.cartItem.findMany({
      where: { userId: req.user.id, product: { active: true } },
      orderBy: { createdAt: 'asc' },
      include: {
        product: {
          select: { id: true, name: true, slug: true, price: true, originalPrice: true, imageUrl: true, stock: true, badge: true },
        },
      },
    });

    const result = items.map(({ product, ...ci }) => ({
      id: ci.id,
      quantity: ci.quantity,
      size: ci.size,
      productId: product.id,
      name: product.name,
      slug: product.slug,
      price: product.price,
      originalPrice: product.originalPrice,
      imageUrl: product.imageUrl,
      stock: product.stock,
      badge: product.badge,
    }));

    res.json({ items: result });
  } catch (err) {
    next(err);
  }
}

// Entradas já validadas e convertidas em `cartRoutes.js` (inteiros, tamanho da grade).
async function addItem(req, res, next) {
  try {
    const { productId, quantity, size = 'M' } = req.body;
    const userId = req.user.id;
    const key = { userId_productId_size: { userId, productId, size } };

    const product = await prisma.product.findFirst({
      where: { id: productId, active: true },
      select: { stock: true },
    });
    if (!product) return res.status(404).json({ message: 'Produto não encontrado.' });

    // O estoque vale para o total no carrinho, não só para o que entra agora.
    const existing = await prisma.cartItem.findUnique({ where: key, select: { quantity: true } });
    if (product.stock < (existing?.quantity ?? 0) + quantity) {
      return res.status(400).json({ message: 'Estoque insuficiente.' });
    }

    // `upsert` + `increment`: dois cliques seguidos somam em vez de colidir na
    // chave única (S-M1).
    const item = await prisma.cartItem.upsert({
      where: key,
      update: { quantity: { increment: quantity } },
      create: { userId, productId, quantity, size },
    });

    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
}

async function updateItem(req, res, next) {
  try {
    const { quantity } = req.body;
    const item = await prisma.cartItem.findFirst({
      where: { id: req.params.id, userId: req.user.id },
      include: { product: { select: { stock: true } } },
    });
    if (!item) return res.status(404).json({ message: 'Item não encontrado.' });
    if (item.product.stock < quantity) return res.status(400).json({ message: 'Estoque insuficiente.' });

    const updated = await prisma.cartItem.update({ where: { id: item.id }, data: { quantity } });
    res.json({ item: updated });
  } catch (err) {
    next(err);
  }
}

async function removeItem(req, res, next) {
  try {
    const { count } = await prisma.cartItem.deleteMany({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (count === 0) return res.status(404).json({ message: 'Item não encontrado.' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

async function clearCart(req, res, next) {
  try {
    await prisma.cartItem.deleteMany({ where: { userId: req.user.id } });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

module.exports = { getCart, addItem, updateItem, removeItem, clearCart };
