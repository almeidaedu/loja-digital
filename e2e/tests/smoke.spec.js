import { test, expect } from '@playwright/test';
import { ADMIN } from '../playwright.config.js';

let seq = 0;

// Conta nova por teste, criada pela API (passando pelo proxy do Vite, como o
// navegador). O login em si é feito pela tela.
async function createCustomer(request) {
  seq += 1;
  const email = `e2e-${Date.now()}-${seq}@teste.dev`;
  const password = 'senha-e2e-123';
  const res = await request.post('/api/auth/register', {
    data: { name: 'Cliente E2E', email, password },
  });
  expect(res.status(), await res.text()).toBe(201);
  return { email, password };
}

async function loginThroughUi(page, { email, password }) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('home carrega com vitrine e categorias', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.produto-name').first()).toBeVisible();
});

test('catálogo pagina pela URL', async ({ page }) => {
  await page.goto('/produtos');
  await expect(page.getByRole('heading', { level: 1, name: 'Todos os produtos' })).toBeVisible();
  const pagination = page.getByRole('navigation', { name: 'Paginação' });
  await expect(pagination).toBeVisible();

  const firstOnPage1 = await page.locator('.produto-name').first().textContent();
  await pagination.getByRole('link', { name: /2/ }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('.produto-name').first()).not.toHaveText(firstOnPage1);
});

test('card abre a página do produto', async ({ page }) => {
  await page.goto('/produtos');
  const link = page.locator('.produto-link').first();
  const name = (await link.textContent()).trim();
  await link.click();
  await expect(page).toHaveURL(/\/produtos\/[^/?]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
});

// Pelo card, adicionar não abre o drawer: confirma com toast e contador no header.
test('cliente logado adiciona ao carrinho pelo card', async ({ page, request }) => {
  const customer = await createCustomer(request);
  await loginThroughUi(page, customer);

  await page.goto('/produtos');
  const name = (await page.locator('.produto-link').first().textContent()).trim();
  await page.getByRole('button', { name: 'Adicionar ao Carrinho' }).first().click();

  const cartButton = page.getByRole('button', { name: 'Carrinho com 1 item' });
  await expect(cartButton).toBeVisible();
  await cartButton.click();

  const drawer = page.getByRole('dialog', { name: 'Carrinho de compras' });
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.cart-item')).toHaveCount(1);
  await expect(drawer.getByText(name)).toBeVisible();
});

test('produtos do seed usam as ilustrações de demonstração', async ({ page, request }) => {
  await page.goto('/produtos');
  const images = page.locator('img.produto-image');
  await expect(images.first()).toBeVisible();

  const srcs = await images.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src')));
  expect(srcs.length).toBeGreaterThan(0);
  for (const src of srcs) expect(src).toMatch(/^\/images\/demo\/camisa-[a-z-]+\.svg$/);

  // As imagens são lazy: as de baixo só carregam com scroll. Cada arquivo
  // distinto precisa existir e ser SVG; a primeira, visível, precisa pintar.
  for (const src of new Set(srcs)) {
    const res = await request.get(src);
    expect(res.status(), src).toBe(200);
    expect(res.headers()['content-type'], src).toContain('image/svg+xml');
  }
  await expect.poll(() => images.first().evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
});

test('favicon é o monograma com as iniciais da marca', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.produto-name').first()).toBeVisible();
  const href = await page.locator('link[rel="icon"]').getAttribute('href');
  expect(href).toMatch(/^data:image\/svg\+xml,/);
  const svg = decodeURIComponent(href.slice('data:image/svg+xml,'.length));
  // Marca padrão do template: ['CAMPO', 'CHEIO'].
  expect(svg).toContain('>CC</text>');
});

test('admin criado pelo seed entra no painel', async ({ page }) => {
  await loginThroughUi(page, ADMIN);
  await page.goto('/admin');
  await expect(page.locator('.admin-logo-short')).toHaveText('CC');
});

// S-C6: com as rotas do admin no lugar certo, o painel mostra o pedido de um
// cliente e muda o status dele.
test('admin vê o pedido no Dashboard e em Pedidos e só muda para status permitido', async ({ page, request }) => {
  await createCustomer(request); // o `request` fica com o cookie da conta nova
  const { products } = await (await request.get('/api/products?limit=1')).json();
  expect((await request.post('/api/cart/items', { data: { productId: products[0].id, quantity: 1 } })).status()).toBe(201);
  const created = await request.post('/api/orders', {
    data: {
      shippingAddress: {
        cep: '01310-100', street: 'Avenida Paulista', number: '1000',
        neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP',
      },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { order } = await created.json();
  const shortId = `#${order.id.slice(0, 8).toUpperCase()}`;

  await loginThroughUi(page, ADMIN);
  await page.goto('/admin');
  const totalCard = page.locator('.stat-card', { hasText: 'Total de Pedidos' });
  await expect(totalCard.locator('.stat-value')).toHaveText(/^\d+$/);
  await expect(page.getByRole('cell', { name: shortId })).toBeVisible();

  await page.getByRole('link', { name: 'Pedidos' }).click();
  const row = page.getByRole('row', { name: new RegExp(shortId) });
  await expect(row).toContainText('Cliente E2E');

  // Fase 3: o painel só oferece o que a máquina de estados permite. Pedido sem
  // pagamento pode ser cancelado, nunca aprovado à mão.
  const select = row.getByRole('combobox');
  await expect(select.locator('option')).toHaveText(['Pendente', 'Cancelado']);

  const saved = page.waitForResponse((r) => r.url().includes(`/api/admin/orders/${order.id}/status`));
  await select.selectOption('cancelled');
  expect((await saved).status()).toBe(200);
  await expect(row.locator('.badge')).toHaveText('Cancelado');
  await expect(select).toBeDisabled(); // cancelado não vai para lugar nenhum pelo painel
});

// PNG 2×2 de verdade, para o sharp decodificar no servidor.
const PNG_2X2 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWM4Y2x8xtiYAUIBACPqBMlwUmUNAAAAAElFTkSuQmCC',
  'base64',
);

// P-C1 (modal quebrado) e Fase 1b (upload): o admin cadastra um produto com
// foto e a foto aparece na página dele, servida pelo próprio servidor.
test('admin cadastra produto com foto enviada e ela aparece na loja', async ({ page, request }) => {
  await loginThroughUi(page, ADMIN);
  await page.goto('/admin/produtos');
  await page.getByRole('button', { name: '+ Novo Produto' }).click();

  const name = `Camisa Upload ${Date.now()}`;
  await page.getByLabel('Nome do produto *').fill(name);
  await page.getByLabel('Categoria *').selectOption({ index: 1 });
  await page.getByLabel('Preço atual (R$) *').fill('129.90');
  await page.getByLabel('Estoque').fill('5');
  await page.getByLabel('Foto').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG_2X2 });
  await expect(page.getByAltText('Prévia da foto do produto')).toHaveAttribute('src', /^blob:/);
  await page.screenshot({ path: test.info().outputPath('modal-com-previa.png') });

  const saved = page.waitForResponse((r) => r.url().includes('/api/products') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Salvar Produto' }).click();
  const { product } = await (await saved).json();
  expect(product.imageUrl).toMatch(/^\/uploads\/products\/[0-9a-f-]{36}\.webp$/);
  await expect(page.getByRole('cell', { name })).toBeVisible();

  await page.goto(`/produtos/${product.slug}`);
  const img = page.locator('img.detail-img');
  await expect(img).toHaveAttribute('src', product.imageUrl);
  await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth)).toBe(2);

  const file = await request.get(product.imageUrl);
  expect(file.headers()['content-type']).toBe('image/webp');
});

// Fluxos quebrados conhecidos. Cada um vira teste de verdade na fase do plano de
// saneamento que o conserta (docs/plans/20261205141500-saneamento-pos-auditoria-plan.md).
test.fixme('checkout: Pix recusado permite pagar o mesmo pedido (P-C3, Fase 8)', async () => {});
test.fixme('retorno do MP em /pagamento/pendente sem state mostra o pedido (P-C4, Fase 8)', async () => {});

// P-C2: a troca de senha chamava uma rota que não existia.
test('conta: troca de senha funciona (P-C2, Fase 7)', async ({ page, request }) => {
  const customer = await createCustomer(request);
  await loginThroughUi(page, customer);
  await page.goto('/minha-conta');

  // Senha atual errada: o servidor aponta o campo.
  await page.getByLabel('Senha atual').fill('errada');
  await page.getByLabel('Nova senha', { exact: true }).fill('senha-nova-123');
  await page.getByLabel('Confirmar nova senha').fill('senha-nova-123');
  await page.getByRole('button', { name: 'SALVAR SENHA' }).click();
  await expect(page.getByRole('alert')).toHaveText('Senha atual incorreta.');
  await expect(page.getByLabel('Senha atual')).toHaveAttribute('aria-invalid', 'true');

  await page.getByLabel('Senha atual').fill(customer.password);
  await page.getByRole('button', { name: 'SALVAR SENHA' }).click();
  await expect(page.getByText('Senha alterada com sucesso!')).toBeVisible();

  // Só a senha nova entra.
  expect((await request.post('/api/auth/login', { data: { email: customer.email, password: customer.password } })).status()).toBe(401);
  expect((await request.post('/api/auth/login', { data: { email: customer.email, password: 'senha-nova-123' } })).status()).toBe(200);
});

// K-I5: visitante que tenta adicionar na página do produto volta para ela depois do login.
test('adicionar sem login → login → volta ao produto', async ({ page, request }) => {
  const customer = await createCustomer(request);
  await page.goto('/produtos');
  await page.locator('.produto-link').first().click();
  await expect(page).toHaveURL(/\/produtos\/[^/?]+$/);
  const productPath = new URL(page.url()).pathname;

  await page.getByRole('button', { name: 'Adicionar ao Carrinho' }).click();
  await expect(page).toHaveURL(`/login?redirect=${encodeURIComponent(productPath)}`);

  await page.getByLabel('E-mail').fill(customer.email);
  await page.getByLabel('Senha').fill(customer.password);
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page).toHaveURL(productPath);
});

// K-I1: sessão que expira com a aba aberta encerra no front, sem recarregar.
test('sessão expirada no meio do uso encerra a sessão na tela', async ({ page, request, context }) => {
  const customer = await createCustomer(request);
  await loginThroughUi(page, customer);
  await page.goto('/produtos');
  await page.getByRole('button', { name: 'Adicionar ao Carrinho' }).first().click();
  await expect(page.getByRole('button', { name: 'Carrinho com 1 item' })).toBeVisible();

  // O cookie some (expirou); a página continua aberta, sem reload.
  await context.clearCookies();
  await page.getByRole('button', { name: 'Adicionar ao Carrinho' }).nth(1).click();

  await expect(page.getByText('Sessão expirada. Entre de novo para continuar.')).toBeVisible();
  // Um aviso só: quem fez a chamada não repete a mensagem do servidor.
  await expect(page.getByText(/Sessão expirada/)).toHaveCount(1);
  // Carrinho antigo some e o "Finalizar" leva ao login, voltando ao checkout.
  await page.getByRole('button', { name: /^Carrinho/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Carrinho de compras' });
  await expect(drawer.locator('.cart-item')).toHaveCount(0);
});

// P-C1: CRUD de produto no painel.
test('admin cria, edita e desativa um produto', async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await loginThroughUi(page, ADMIN);
  await page.goto('/admin/produtos');

  const name = `Camisa CRUD ${Date.now()}`;
  await page.getByRole('button', { name: '+ Novo Produto' }).click();
  await page.getByLabel('Nome do produto *').fill(name);
  await page.getByLabel('Categoria *').selectOption({ index: 1 });
  await page.getByLabel('Preço atual (R$) *').fill('99.90');
  await page.getByRole('button', { name: 'Salvar Produto' }).click();
  const row = () => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
  await expect(row()).toBeVisible();

  await row().getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Preço atual (R$) *').fill('79.90');
  await page.getByRole('button', { name: 'Salvar Produto' }).click();
  await expect(row()).toContainText('79,90');

  await row().getByRole('button', { name: 'Desativar' }).click();
  await expect(row().getByRole('button', { name: 'Reativar' })).toBeVisible();
});
