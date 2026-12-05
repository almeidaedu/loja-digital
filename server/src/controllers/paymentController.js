const { Preference, Payment } = require('mercadopago');
const mpClient = require('../config/mercadopago');
const prisma = require('../config/database');
const { getSettings } = require('../services/settings');
const { verifyMpSignature } = require('../utils/mpSignatureVerify');
const { applyPayment } = require('../services/paymentNotification');
const { loadPayableOrder, PaymentRefused } = require('../services/payableOrder');
const { transition } = require('../services/orderStatus');
const { viaMp } = require('../utils/mpError');

// Nome que aparece na fatura do cartão: a marca configurada no painel. O MP
// aceita até 22 caracteres ASCII; acento ou emoji na marca derrubava a cobrança.
async function statementDescriptor() {
  const { brand } = await getSettings();
  const ascii = brand.name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return ascii.slice(0, 22) || 'LOJA';
}

// Endereço do webhook. `source_news=webhooks`: só notificações assinadas, sem o
// IPN antigo (que não traz x-signature e seria recusado). `API_URL` é
// obrigatória (config/env.js); o padrão local só vale nos testes.
const notificationUrl = () =>
  `${process.env.API_URL || 'http://localhost:3001'}/api/payments/webhook?source_news=webhooks`;

// Recusa de `loadPayableOrder` (404 / 409) no formato da API.
function refuse(res, err) {
  return res.status(err.status).json({ message: err.message, ...err.extra });
}

// Pix ainda válido por pelo menos este tempo é devolvido de novo, sem criar outro.
const PIX_REUSE_MARGIN_MS = 60 * 1000;

const pixResponse = (order) => ({
  paymentId: order.paymentId,
  qrCode: order.pixQrCode,
  qrCodeBase64: order.pixQrCodeBase64,
  pixCopyPaste: order.pixQrCode,
  expirationDate: order.pixExpiration?.toISOString() ?? null,
  orderId: order.id,
});

async function createPreference(req, res, next) {
  try {
    const order = await loadPayableOrder(req.body.orderId, req.user.id, {
      include: { user: { select: { name: true, email: true } }, items: true },
    });

    // Trocou de Pix para cartão: o Pix pendente é cancelado no MP, para o cliente
    // não pagar os dois. Falha aqui não impede o cartão (o Pix vence sozinho), mas
    // fica no log.
    if (order.paymentMethod === 'pix' && order.paymentId) {
      await new Payment(mpClient).cancel({ id: order.paymentId }).catch((err) => {
        console.warn(`[pagamento] não cancelou o Pix ${order.paymentId} do pedido ${order.id}:`, err.message);
      });
    }

    const response = await viaMp(new Preference(mpClient).create({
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
        // Sempre o id do banco, nunca o do corpo da requisição.
        external_reference: order.id,
        statement_descriptor: await statementDescriptor(),
        notification_url: notificationUrl(),
      },
    }));

    // `paymentId` zerado: o Pix antigo deixa de ser "o pagamento do pedido", e a
    // notificação de cancelamento dele não cancela o pedido.
    await prisma.order.update({
      where: { id: order.id },
      data: {
        mpPreferenceId: response.id,
        paymentMethod: 'checkout_pro',
        paymentId: null,
        pixQrCode: null,
        pixQrCodeBase64: null,
        pixExpiration: null,
      },
    });

    res.json({
      preferenceId: response.id,
      initPoint: response.init_point,
      sandboxInitPoint: response.sandbox_init_point,
    });
  } catch (err) {
    if (err instanceof PaymentRefused) return refuse(res, err);
    next(err);
  }
}

async function createPix(req, res, next) {
  try {
    const { payerEmail, payerCPF } = req.body;
    const order = await loadPayableOrder(req.body.orderId, req.user.id);

    // Pix gerado e ainda válido: devolve o mesmo, sem cobrança nova no MP.
    const pixStillValid =
      order.status === 'waiting_payment' &&
      order.paymentMethod === 'pix' &&
      order.pixQrCode &&
      order.pixExpiration?.getTime() > Date.now() + PIX_REUSE_MARGIN_MS;
    if (pixStillValid) return res.json({ ...pixResponse(order), reused: true });

    // Mesma chave para a mesma tentativa: um reenvio por timeout de rede não cria
    // um segundo Pix. Nova tentativa (depois de um Pix recusado ou vencido) tem
    // outra chave, porque o `paymentId` anterior entra nela.
    const idempotencyKey = `pix-${order.id}-${order.paymentId ?? 'primeiro'}`;

    const response = await viaMp(new Payment(mpClient).create({
      body: {
        transaction_amount: parseFloat(order.totalAmount),
        payment_method_id: 'pix',
        payer: {
          email: payerEmail || req.user.email,
          identification: { type: 'CPF', number: payerCPF.replace(/\D/g, '') },
        },
        external_reference: order.id,
        notification_url: notificationUrl(),
      },
      requestOptions: { idempotencyKey },
    }));

    const txData = response.point_of_interaction?.transaction_data;
    const data = {
      paymentId: String(response.id),
      paymentMethod: 'pix',
      mpPreferenceId: null,
      pixQrCode: txData?.qr_code ?? null,
      pixQrCodeBase64: txData?.qr_code_base64 ?? null,
      pixExpiration: txData?.expiration_date ? new Date(txData.expiration_date) : null,
    };

    const saved = order.status === 'waiting_payment'
      ? (await prisma.order.updateMany({ where: { id: order.id, status: 'waiting_payment' }, data })).count === 1
      : await transition(prisma, order.id, order.status, 'waiting_payment', data);
    if (!saved) {
      // O webhook mudou o pedido entre a leitura e a gravação (ex.: aprovou o
      // pagamento anterior). O Pix novo fica sem dono no MP e vence sozinho.
      console.warn(`[pagamento] pedido ${order.id} mudou durante a criação do Pix ${response.id}.`);
      return res.status(409).json({ message: 'O pedido mudou enquanto o Pix era gerado. Confira em Meus Pedidos.' });
    }

    res.json(pixResponse({ ...order, ...data }));
  } catch (err) {
    if (err instanceof PaymentRefused) return refuse(res, err);
    next(err);
  }
}

// Consulta do MP no `getStatus`: no máximo uma a cada 30 s por pedido. O front
// pergunta a cada 5 s; o MP só é consultado quando o webhook ainda não chegou.
const RECHECK_EVERY_MS = 30 * 1000;
const lastRecheck = new Map();
const AWAITING = ['waiting_payment', 'in_process'];

async function getStatus(req, res, next) {
  try {
    const { paymentId } = req.params;
    // Só o pagamento do próprio cliente (antes qualquer um consultava qualquer
    // pagamento da loja e recebia o id do pedido, S-I10).
    let order = await prisma.order.findFirst({
      where: { paymentId, userId: req.user.id },
      select: { id: true, status: true },
    });
    if (!order) return res.status(404).json({ message: 'Pagamento não encontrado.' });

    const due = Date.now() - (lastRecheck.get(order.id) ?? 0) >= RECHECK_EVERY_MS;
    if (AWAITING.includes(order.status) && due) {
      lastRecheck.set(order.id, Date.now());
      try {
        // Mesmo caminho do webhook: mesmas regras de status, valor e estoque.
        await applyPayment(await new Payment(mpClient).get({ id: paymentId }));
        order = await prisma.order.findUnique({ where: { id: order.id }, select: { id: true, status: true } });
      } catch (err) {
        console.warn(`[pagamento] consulta ao MP do pagamento ${paymentId} falhou:`, err.message);
      }
    }

    if (!AWAITING.includes(order.status)) lastRecheck.delete(order.id);
    res.json({ status: order.status, orderId: order.id });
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
