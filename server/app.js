// Primeiro de tudo: carrega o .env e recusa subir mal configurado.
const env = require('./src/config/env');

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const authRoutes = require('./src/routes/authRoutes');
const productRoutes = require('./src/routes/productRoutes');
const categoryRoutes = require('./src/routes/categoryRoutes');
const cartRoutes = require('./src/routes/cartRoutes');
const orderRoutes = require('./src/routes/orderRoutes');
const paymentRoutes = require('./src/routes/paymentRoutes');
const settingsRoutes = require('./src/routes/settingsRoutes');
const uploadRoutes = require('./src/routes/uploadRoutes');
const adminRoutes = require('./src/routes/adminRoutes');
const { UPLOAD_DIR } = require('./src/services/imageStorage');
const errorHandler = require('./src/middleware/errorHandler');

const app = express();

// Atrás de proxy reverso, `req.ip` só é o IP do cliente com isto (TRUST_PROXY).
app.set('trust proxy', env.TRUST_PROXY);

// Segurança
app.use(helmet());
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));

// O webhook do Mercado Pago precisa do body raw para verificar a assinatura HMAC.
// Por isso, a rota de webhook é montada ANTES do express.json() global.
app.use('/api/payments/webhook', express.raw({ type: '*/*' }));

// Middlewares globais. Só JSON: sem `urlencoded`, um formulário HTML de outro site
// não consegue postar na API com o cookie do cliente (S-M8).
app.use(express.json());
app.use(cookieParser());

// Fotos enviadas pelo painel. O nome é um UUID novo a cada envio, então o
// arquivo nunca muda e pode ficar em cache. `cross-origin` libera a vitrine em
// outro domínio (o helmet trava em same-origin por padrão).
app.use('/uploads', express.static(UPLOAD_DIR, {
  immutable: true,
  maxAge: '365d',
  index: false,
  setHeaders: (res) => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
}));

// Rotas
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin/uploads', uploadRoutes);
app.use('/api/admin', adminRoutes);
// GET /api/settings (público) e PUT /api/admin/settings (admin)
app.use('/api', settingsRoutes);

// Health check
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

// Rota de API inexistente responde JSON, não a página HTML do Express.
app.use('/api', (_req, res) => res.status(404).json({ message: 'Rota não encontrada.' }));

// Erro centralizado — deve ser o último middleware
app.use(errorHandler);

module.exports = app;
