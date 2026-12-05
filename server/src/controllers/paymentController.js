const { Preference, Payment } = require('mercadopago');
const mpClient = require('../config/mercadopago');
const prisma = require('../config/database');
const { getSettings } = require('../services/settings');
const { verifyMpSignature } = require('../utils/mpSignatureVerify');
const { applyPayment } = require('../services/paymentNotification');

// Nome que aparece na fatura do cartão. Vinha cravado como 'CAMPO CHEIO'; agora é
// a marca configurada no painel. O MP aceita até 22 caracteres.
async function statementDescriptor() {
  const { brand } = await getSettings();
  return brand.name.toUpperCase().slice(0, 22);
}

// Endereço do webhook. `source_news=webhooks`: só notificações assinadas, sem o
// IPN antigo (que não traz x-signature e seria recusado).
const notificationUrl = () =>
  `${process.env.API_URL || `http://localhost:${process.env.PORT || 3001}`}/api/payments/webhook?source_news=webhooks`;

async function createPreference(req, res, next) {
  try {
    const { orderId } = req.body;

    const order = await prisma.order.findFirst({
      where: { id: orderId, userId: req.user.id },
      include: {
        user: { select: { name: true, email: true } },
        items: true,
      },
    });

    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });

    const preference = new Preference(mpClient);
    const descriptor = await statementDescriptor();
    const response = await preference.create({
      body: {
        items: order.items.map((i) => ({
          title: i.productName,
          unit_price: parseFloat(i.unitPrice),
          quantity: i.quantity,
          currency_id: 'BRL',
          picture_url: i.productImage || undefined,
        })),
        // O Checkout Pro cobra a soma dos itens; o frete vai à parte, senão some da
        // cobrança. O Pix já cobra `totalAmount`, que inclui o frete.
        ...(Number(order.shippingCost) > 0 && {
          shipments: { mode: 'not_specified', cost: Number(order.shippingCost) },
        }),
        payer: { name: order.user.name, email: order.user.email },
        back_urls: {
          success: `${process.env.CLIENT_URL}/pagamento/sucesso`,
          failure: `${process.env.CLIENT_URL}/pagamento/falha`,
          pending: `${process.env.CLIENT_URL}/pagamento/pendente`,
        },
        auto_return: 'approved',
        external_reference: orderId,
        statement_descriptor: descriptor,
        notification_url: notificationUrl(),
      },
    });

    await prisma.order.update({
      where: { id: orderId },
      data: { mpPreferenceId: response.id, paymentMethod: 'checkout_pro' },
    });

    res.json({
      preferenceId: response.id,
      initPoint: response.init_point,
      sandboxInitPoint: response.sandbox_init_point,
    });
  } catch (err) {
    next(err);
  }
}

async function createPix(req, res, next) {
  try {
    const { orderId, payerEmail, payerCPF } = req.body;

    const order = await prisma.order.findFirst({
      where: { id: orderId, userId: req.user.id },
    });

    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });

    const payment = new Payment(mpClient);
    const descriptor = await statementDescriptor();
    const response = await payment.create({
      body: {
        transaction_amount: parseFloat(order.totalAmount),
        payment_method_id: 'pix',
        payer: {
          email: payerEmail || req.user.email,
          identification: { type: 'CPF', number: payerCPF.replace(/\D/g, '') },
        },
        external_reference: orderId,
        statement_descriptor: descriptor,
        // Sem isto, o Pix só notificava se o webhook estivesse configurado no painel do MP.
        notification_url: notificationUrl(),
      },
    });

    const txData = response.point_of_interaction?.transaction_data;

    await prisma.order.update({
      where: { id: orderId },
      data: {
        paymentId: String(response.id),
        paymentMethod: 'pix',
        status: 'waiting_payment',
        pixQrCode: txData?.qr_code ?? null,
        pixQrCodeBase64: txData?.qr_code_base64 ?? null,
        pixExpiration: txData?.expiration_date ? new Date(txData.expiration_date) : null,
      },
    });

    res.json({
      paymentId: response.id,
      qrCode: txData?.qr_code,
      qrCodeBase64: txData?.qr_code_base64,
      pixCopyPaste: txData?.qr_code,
      expirationDate: txData?.expiration_date,
      orderId,
    });
  } catch (err) {
    next(err);
  }
}

async function getStatus(req, res, next) {
  try {
    const payment = new Payment(mpClient);
    const response = await payment.get({ id: req.params.paymentId });

    const order = await prisma.order.findFirst({
      where: { paymentId: String(req.params.paymentId) },
      select: { id: true },
    });

    res.json({ status: response.status, orderId: order?.id ?? null });
  } catch (err) {
    next(err);
  }
}

// Notificação do Mercado Pago. Fail-closed: sem secret ou com assinatura
// inválida, nada é processado (401). Erro inesperado → 500, para o MP reenviar
// (ele tenta de novo a cada 15 min); responder 200 num erro perdia o pagamento.
async function webhook(req, res) {
  // `data.id` vem da query string, que é o que o MP assina.
  const dataId = req.query['data.id'];

  if (!process.env.MP_WEBHOOK_SECRET) {
    console.error('[webhook] MP_WEBHOOK_SECRET não configurado: notificação recusada.');
    return res.sendStatus(401);
  }
  if (!verifyMpSignature(req.headers['x-signature'], req.headers['x-request-id'], dataId)) {
    console.warn('[webhook] Assinatura inválida ou ausente.');
    return res.sendStatus(401);
  }

  let body = {};
  try {
    if (req.body?.length) body = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.sendStatus(400);
  }

  const type = body.type ?? req.query.type;
  if (type !== 'payment') return res.sendStatus(200);

  try {
    const mpPayment = await new Payment(mpClient).get({ id: dataId });
    const result = await applyPayment(mpPayment);
    if (result.outcome !== 'aplicado') {
      console.info(`[webhook] pagamento ${dataId}: ${result.outcome}`, result.orderId ?? '');
    }
    res.sendStatus(200);
  } catch (err) {
    console.error(`[webhook] Erro ao processar o pagamento ${dataId}:`, err.message);
    res.sendStatus(500);
  }
}

module.exports = { createPreference, createPix, getStatus, webhook };
