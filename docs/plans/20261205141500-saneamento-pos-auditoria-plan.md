---
title: "Saneamento pós-auditoria"
type: bug
status: active
date: 2026-12-05
revised: 2026-12-05
phased: true
brainstorm: docs/brainstorms/20261205140635-saneamento-pos-auditoria-brainstorm.md
---

# Saneamento pós-auditoria

## Visão geral

A auditoria de 2026-12-05 (`docs/brainstorms/auditoria-2026-12-05/`) achou 14
críticos. Os do servidor permitem cobrar menos do que o preço, baixar estoque várias
vezes por venda e reverter pedido pago. Os do cliente quebram fluxos de venda e de
admin. Este plano corrige isso **antes** de retomar as fases 11 a 17 do
[plano de refactor](20260928163604-refactor-frontend-plan.md) e depois reconcilia
aquele plano com a auditoria.

Os códigos `S-`, `P-` e `K-` remetem aos relatórios: `server.md`,
`client-pages.md` e `client-core.md`.

Regras de execução: [operational-overrides.md](../workflow/operational-overrides.md).
Fase cortada por objetivo (sem limite de arquivos), testes na mesma fase, aprovação
do usuário entre fases. O agente roda node/npm (via fnm), sobe servidor e cliente e
verifica de ponta a ponta.

**Revisão de 2026-12-05:** a regra de 5 arquivos por fase foi revogada e o agente
passou a rodar node/npm. As fases que só existiam por causa da contagem foram
juntadas (15 → 12), e as tarefas que dependiam do usuário rodar comandos passaram
para o agente.

## Divisão do trabalho

| Trilha | Fases | Conteúdo |
|---|---|---|
| T Base | 0, 1 | Ferramentas de teste (servidor + navegador headless), repositório honesto |
| D Dinheiro | 2 a 6 | Borda da API, enum + máquina de estados, webhook, criação de pagamento, config e erros |
| F Fluxos | 7, 8 | Conta e sessão, pedido retomável |
| P Promessas | 9, 10 | Pagamento configurável no servidor; painel e vitrine honesta |
| R Reconciliação | 11 | Plano de refactor atualizado com a auditoria |

## Solução proposta

**Máquina de estados** em `server/src/services/orderStatus.js`, única para o webhook
e o admin:

```
pending ─┬─> waiting_payment ─┬─> approved ──> shipped ──> delivered
         │                    ├─> in_process ─> approved | rejected
         │                    └─> rejected ───> waiting_payment (nova tentativa)
         └─> cancelled
approved ──> refunded | charged_back
qualquer aprovação com problema ──> stock_review ──> approved | refunded
```

- `pending`, `waiting_payment` e `rejected` são **pagáveis**. Pedido pagável com mais
  de 72h vira `cancelled` quando alguém tenta pagar. A expiração é preguiçosa, sem job.
- O webhook nunca tira um pedido de `approved`/`shipped`/`delivered`, exceto para
  `refunded`/`charged_back`.
- `stock_review`: pagamento aprovado com estoque insuficiente ou valor divergente.
  Vai para o admin resolver. Sem estorno automático (decisão 8 do brainstorm).

**Preço por meio de pagamento** em `server/src/services/pricing.js`:
`priceForMethod(order, method, payment) -> { discount, totalAmount }`. É chamado
pelo `createPix` e pelo `createPreference` antes de cobrar, e grava `discount` e
`totalAmount` no pedido. Trocar de Pix para cartão num pedido retomado recalcula
sem desconto. Decide a aberta 1 do brainstorm pela variante (b).

**Testes**
- Servidor: Vitest + supertest contra um Postgres de teste (`DATABASE_URL_TEST`,
  banco `loja_test`, criado pelo próprio `prisma migrate reset`). O Mercado Pago é
  mockado em `config/mercadopago.js` com `vi.mock`. As transações precisam de banco
  de verdade (aberta 2). A "suíte sem Postgres" do roadmap é requisito do SDK, não
  do servidor.
- Ponta a ponta: Playwright (Chromium headless) em `e2e/` na raiz, contra servidor
  e cliente no ar. Smoke dos fluxos de venda e de admin, com screenshot de cada passo
  para conferência visual. O MP continua externo: o e2e para na criação do Pix
  (QR na tela) e simula a aprovação chamando o webhook com assinatura de teste.

## Considerações técnicas

- Dinheiro sempre em centavos inteiros (`toCents` do `services/shipping.js`, a ser
  exportado e reutilizado). O Prisma devolve `Decimal` como string.
- Migrations: `prisma migrate dev --create-only`, ler o SQL. No `loja_test` o agente
  aplica à vontade. No banco de desenvolvimento, mostra o SQL e aplica depois do ok
  do usuário. O enum exige converter valores existentes: o agente consulta
  `SELECT status, count(*) FROM orders GROUP BY status` antes de escrever a migration
  (aberta 3).
- `updateMany` com condição de status é o lock otimista do webhook. Sem
  `SELECT ... FOR UPDATE`.
- Quebra de contrato: `/api/orders/admin/*` some; o cliente migra na mesma fase (2).
- Segurança: webhook fail-closed, `getStatus` sem IDOR, `trust proxy`, rate-limit em
  pagamentos.
- Node 22.15.0 via fnm. Prefixo de PATH no override; `.node-version` na raiz (Fase 0)
  para o fnm escolher sozinho.

## Critérios de aceite

**Dinheiro**
- Dado um item com `quantity: -1` ou `0` ou `"abc"`, quando `POST /api/cart/items`,
  então 422 e nada é gravado. (S-C1)
- Dado um `POST /api/payments/pix` sem `orderId`, então 422 e nenhuma cobrança é
  criada no MP. (S-C7)
- Dado um pagamento aprovado, quando o webhook chega 3 vezes (inclusive em
  paralelo), então o estoque baixa uma vez só. (S-C2)
- Dado um pedido `approved`, quando chega `cancelled` de um Pix antigo, então o
  pedido continua `approved`. (S-C3)
- Dado um pedido `approved`, quando o dono chama `POST /payments/pix`, então 409 e
  nenhuma cobrança nova. (S-C4)
- Dado um erro de banco no webhook, então a resposta é 5xx (o MP reenvia). Dado um
  pedido inexistente, então 200. (S-C5)
- Dada uma requisição ao webhook sem `x-signature`, com assinatura errada ou com
  `ts` de mais de 5 min, então 401. (S-I1, S-I2)
- Dado um pagamento aprovado com valor diferente do `totalAmount`, então o pedido
  não é aprovado: vai para `stock_review`, o status único de revisão do admin. (S-I3)
- Dado um admin, quando abre Pedidos e Dashboard, então os dados carregam. (S-C6)
- Dado o usuário B, quando consulta `GET /payments/status/:id` de um pagamento do
  usuário A, então 404. (S-I10)

**Fluxos**
- Dado um admin, quando clica em "Novo produto" ou "Editar", então o modal abre com
  as categorias. (P-C1)
- Dado um usuário logado, quando troca a senha com a senha atual certa, então 204 e
  o login novo funciona. Com a senha atual errada, então 422 no campo. (P-C2)
- Dado um Pix recusado no checkout, quando o usuário tenta de novo, então paga o
  **mesmo** pedido, sem "Carrinho vazio". (P-C3)
- Dado um pedido `waiting_payment` com Pix válido, quando o usuário clica "Pagar"
  em Meus pedidos, então vê o **mesmo** QR, sem cobrança nova. (Decisão 2)
- Dado um retorno do MP em `/pagamento/pendente?external_reference=...` sem state,
  então a página mostra o pedido e o status, com link para Meus pedidos. (P-C4)
- Dado um JWT expirado, quando qualquer rota autenticada responde 401, então a
  sessão local é encerrada e o usuário vai ao login com `redirect`. (K-I1)

**Promessas**
- Dado `payment.pixDiscountPercent = 0`, então nenhum texto da loja menciona
  desconto no Pix. Dado `5`, então o Pix de um pedido de R$ 200 + R$ 15 de frete
  cobra R$ 205. (K-C2)
- Dado `payment.installments.max = 1`, então nenhum "12x" aparece. (K-C2)
- Dado `leadCapture.enabled` padrão, então o popup não aparece. Ligado, então a
  copy não promete envio de e-mail. (K-C1)

## Plano de implementação

Toda fase termina com: suíte do servidor (`server/`, a partir da Fase 0) + lint,
testes e build do `client/` + o smoke e2e quando a fase toca fluxo visível. Depois,
marcar a fase como ✅ e pedir aprovação.

### Fase 0: Ferramentas de teste

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: o servidor tem suíte de testes com banco próprio, e os fluxos podem ser
percorridos num navegador headless.
**Dependências**: nenhuma.

**Tarefas**:
- [x] T001 `.node-version` *(novo, raiz)*: `22.15.0`.
- [x] T002 `server/`: `npm install -D vitest supertest`. `package.json` com
  `"test": "vitest run"` e `"test:watch": "vitest"`.
- [x] T003 `server/vitest.config.js` *(novo)*: `environment: 'node'`, `globals: false`,
  `globalSetup: './test/globalSetup.js'`, `fileParallelism: false` (um banco só).
- [x] T004 `server/test/globalSetup.js` *(novo)*: exige `DATABASE_URL_TEST` (aborta se
  faltar ou se for igual a `DATABASE_URL`), copia para `process.env.DATABASE_URL` e
  roda `prisma migrate reset --force --skip-seed` com `execSync`. O Prisma cria o
  banco `loja_test` se não existir. `server/.env` ganha `DATABASE_URL_TEST`
  (mesmo host e usuário, banco `loja_test`).
- [x] T005 `server/test/helpers.js` *(novo)*: `resetDb()` (truncate de `order_items`,
  `orders`, `cart_items`, `products`, `categories`, `users` com `RESTART IDENTITY CASCADE`),
  `createUser({ role })` → `{ user, cookie }` (assina o JWT com `utils/jwt`),
  `createProduct({ price, stock })`, `signWebhook(payload, secret, ts)`.
- [x] T006 `server/test/health.test.js` *(novo)*: `GET /api/health` → 200, prova a fiação.
- [x] T007 `e2e/` *(novo, raiz)*: `package.json` próprio com `@playwright/test`,
  `npx playwright install chromium`. `playwright.config.js` com `webServer` subindo
  `server` (3001) e `client` (5173), `screenshot: 'on'`, saída em `e2e/results/`
  (ignorada no git).
- [x] T008 `e2e/smoke.spec.js` *(novo)*: Home carrega, catálogo pagina, PDP abre, login
  de um usuário de teste, adicionar ao carrinho abre o drawer. É o estado de hoje:
  os fluxos quebrados (admin, pagamento) entram como `test.fixme` com o código da
  auditoria e viram testes de verdade nas fases que os consertam.
- [x] T009 `.gitignore`: `e2e/results/`, `e2e/playwright-report/`.

**Verificação**: `npm test` em `server/` verde; `npx playwright test` em `e2e/` verde
com os `fixme` listados; screenshots conferidos.

**Execução (2026-12-05)**
- Arquivos de teste em `.mjs` (`vitest.config.mjs`, `test/*.mjs`): o servidor é CommonJS, e
  o app é carregado por `createRequire` para dividir o cache de módulos com os testes.
  Consequência para as fases seguintes: mock do MP por `vi.spyOn`, não `vi.mock`.
- O env de teste vai pelo `test.env` do config, não pelo `globalSetup` (os workers
  herdam o env do config). `DATABASE_URL_TEST` em `server/.env` e `.env.example`.
- e2e em portas próprias (3101/5174). O proxy do Vite lê `API_PROXY_TARGET`
  (`client/vite.config.js`), com o padrão de sempre.
- O smoke esperava o drawer abrir ao adicionar pelo card. Não abre, por design: toast
  + contador no header. O teste confere o contador e abre o carrinho pelo botão.
- **Achado S-C8** (crítico, webhook recusa toda notificação real) registrado na
  auditoria e na Fase 4 (T400).
- Resultado: servidor 3 testes; e2e 4 passando + 5 `fixme`; cliente lint 0 erros / 24
  warnings (ratchet), 104 testes, build ok; banco de desenvolvimento intocado.

### Fase 1: Repositório honesto

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: um clone novo sobe com imagens, favicon e sem código morto do sistema de
migration antigo.

**Decisões do usuário (2026-12-05)**: imagens de demonstração = opção A (ilustração de
camisa em SVG, "por enquanto, revisar depois"); favicon = monograma da marca. Opções
revisadas na página de design
[Loja Digital: opções de imagens e favicon](https://claude.ai/artifact/YHjn9GjHf6NjwyD4tJottX).
O `.md` antigo da raiz pode ser apagado.

**Tarefas**:
- [x] T101 `.gitignore`: `public` → `client/public/images/products/` (só as fotos do
  cliente atual ficam de fora).
- [x] T102 `client/public/images/demo/camisa-*.svg`: 9 variações (lisa, listras, faixa,
  aros, bicolor, diagonal, gola retrô), geradas por `client/scripts/generate-demo-images.mjs`.
- [x] T103 Favicon: `client/src/utils/brandMark.js` (`brandInitials`, `monogramSvg`,
  `readBrandColors`, `applyFavicon`), aplicado no `App.jsx` a partir das configurações;
  `client/public/favicon.svg` estático é o quadrado sem letras (antes das configurações
  carregarem e para buscadores). `AdminLayout` usa o mesmo `brandInitials`.
- [x] T104 Apagados `server/src/db/migrate.js`, `migrations/`, `seeds/` (nada os referenciava).
- [x] T105 `server/src/db/seed.js`: imagens de demonstração em ordem nos 17 produtos;
  admin opcional por `ADMIN_EMAIL`/`ADMIN_PASSWORD` (também no `.env.example`).
- [x] T106 Raiz: `.md` antigo e `node_modules/` órfão apagados.
- [x] T107 Testes: `brandMark.test.js` (6); e2e: ilustrações carregam, favicon com as
  iniciais, admin do seed entra no painel.

**Execução (2026-12-05)**
- Verificação: cliente lint 0 erros / 24 warnings, 110 testes, build ok; servidor 3
  testes; e2e 7 passando + 5 `fixme`; screenshots do catálogo e do painel conferidos.
- O ESLint do cliente passou a dar globais de Node a `scripts/**`.
- O Postgres (container Docker no WSL) caiu no meio da fase e foi religado; recuperação
  normal, banco de desenvolvimento íntegro.
- Os nomes dos produtos do seed ainda citam clubes reais: dívida de copy de nicho (G7),
  fora desta fase.
- Visto no screenshot do painel: com a rota quebrada (S-C6), o Dashboard mostra zeros
  como se fossem dados (P-I18). Os dois entram na Fase 2.

### Fase 1b: Upload de fotos de produto

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: o lojista troca as ilustrações por fotos de verdade pelo painel, sem
colar URL. Puxa junto o P-C1 (modal de produto quebrado), sem o qual não há onde
enviar a foto.

**Decisões do usuário (2026-12-05)**: fotos no disco do servidor, atrás de um módulo
único (trocar por S3/R2/Cloudinary depois mexe em um arquivo); fase feita agora,
antes da trilha de dinheiro.

**Tarefas**:
- [x] T1b01 `server/src/services/imageStorage.js` *(novo)*: `saveProductImage(buffer)`
  decodifica com `sharp` (barra 40 MP), aceita só JPEG/PNG/WebP pelo formato real
  (SVG fora), gira pelo EXIF, reduz a no máximo 1200px sem ampliar, grava webp sem
  metadados em `UPLOAD_DIR/products/<uuid>.webp` e devolve `/uploads/products/<uuid>.webp`.
  `removeProductImage(url)` só apaga arquivo com esse formato de nome.
- [x] T1b02 `server/src/routes/uploadRoutes.js` *(novo)*: `POST /api/admin/uploads/products`
  (auth + admin), `multer` em memória, campo `image`, 5 MB. Tipo fora da lista → 415,
  maior que 5 MB → 413, sem arquivo ou não-imagem → 422, `{ message }` como o resto da API.
- [x] T1b03 `server/app.js`: `/uploads` estático (cache imutável de 1 ano, CORP
  `cross-origin`) e a rota montada. `UPLOAD_DIR` no `.env.example`; `server/uploads/`
  e `e2e/.uploads/` no `.gitignore`.
- [x] T1b04 `productRoutes.js`: `imageUrl` só `/uploads/products/`, `/images/` ou
  `https://`, até 500 caracteres. `productController.update` apaga a foto antiga
  quando o produto troca ou tira a imagem.
- [x] T1b05 Cliente: `services/uploadService.js` (mesmas regras de tipo e tamanho) e
  `AdminProducts/ProductImageField.jsx` (prévia local, Trocar/Remover). A foto sobe
  só no "Salvar Produto", então cancelar o modal não deixa arquivo órfão.
  `client/vite.config.js` encaminha `/uploads`.
- [x] T1b06 P-C1 (era a T701): o modal usa `categoryService.getAll()` e guarda
  `.categories`. Os labels do formulário ganharam `htmlFor` (lint de a11y: 24 → 16 warnings).
- [x] T1b07 Testes: `server/test/upload.test.mjs` (15: redimensiona, não amplia, 401,
  403, 415, 422 para não-imagem e SVG disfarçado, 413, troca apaga a antiga, URL
  inválida → 422), `AdminProducts.test.jsx` (5), e2e "admin cadastra produto com foto
  enviada e ela aparece na loja" no lugar do `fixme` do P-C1.

**Execução (2026-12-05)**
- Verificação: servidor 18 testes; cliente lint 0 erros / 16 warnings, 115 testes,
  build ok; e2e 8 passando + 4 `fixme`; screenshot do modal com a prévia conferido.
- Dependências novas no `server/`: `multer@2`, `sharp`.
- Em produção a pasta precisa de disco persistente e o proxy reverso precisa
  encaminhar `/uploads` ao Express, como já faz com `/api`
  (`docs/runbooks/fotos-de-produto.md`).
- Fica para depois: arquivo enviado e produto não salvo (falha no `PUT`/`POST` depois
  do upload) vira órfão; produto só desativado mantém a foto. Limpeza de órfãos não
  entrou: sem volume que justifique.

### Fase 2: Borda da API

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: nenhum dado mal formado chega ao Prisma, e as rotas do admin vivem num
lugar só e funcionam. (S-C1, S-C6, S-C7, S-I7, S-I11, S-M2 a S-M4, S-M9, S-M18, S-D4)
**Dependências**: Fase 0.

**Tarefas**:
- [x] T201 `server/src/middleware/validate.js` *(novo)*: `validate(req, res, next)` →
  422 `{ message, field }` com o primeiro erro (o formato do `settingsRoutes`, que o
  painel já consome) e `isCpf(value)` com dígitos verificadores.
  `productRoutes`, `authRoutes` e `settingsRoutes` trocam a cópia local por ele.
- [x] T202 `server/src/routes/cartRoutes.js`: `addItem` → `productId` int ≥1,
  `quantity` int 1..20 (`toInt`), `size` opcional dentro da grade do `ProductDetail.jsx`.
  `updateItem` → `param('id')` int, `quantity` int 1..20. `removeItem` → `param('id')` int.
- [x] T203 `server/src/routes/orderRoutes.js`: `POST /` → `shippingAddress` com `cep`
  (8 dígitos), `street`, `number`, `city`, `state` (UF), `complement` opcional, todos
  com teto de tamanho (nomes conferidos no `Checkout.jsx`). `GET /:id` →
  `param('id').isUUID()`. Remove `/admin/all` e `/admin/:id/status`.
- [x] T204 `server/src/routes/paymentRoutes.js`: `orderId` `isUUID()` obrigatório;
  Pix com `payerCPF` (`isCpf`) e `payerEmail` `isEmail()` opcional;
  `status/:paymentId` só dígitos.
- [x] T205 `server/src/routes/adminRoutes.js` *(novo)*: `router.use(auth, adminOnly)`;
  `GET /orders`, `PUT /orders/:id/status` (`isUUID` + status válido), `GET /stats`.
- [x] T206 `server/app.js`: monta `app.use('/api/admin', adminRoutes)` antes do
  `settingsRoutes`, remove os três atalhos inline, acrescenta o 404 JSON para `/api/*`
  antes do `errorHandler`.
- [x] T207 `client/src/pages/admin/AdminOrders/AdminOrders.jsx:45` e
  `AdminDashboard/AdminDashboard.jsx:35`: `/orders/admin/all` → `/admin/orders`.
- [x] T208 `server/src/controllers/cartController.js`: `addItem` com `upsert` +
  `increment` (S-M1); `updateItem` confere estoque e devolve o item; `removeItem`
  404 quando não apagou nada.
- [x] T209 Testes: `server/test/validation.test.js` (critérios S-C1, S-C7, CPF
  inválido, e o mock do MP **não** chamado), `server/test/admin.test.js` (admin 200,
  cliente 403, rota antiga → 400, rota inexistente → 404 JSON), `server/test/cart.test.js`.
  No e2e, o fluxo admin Pedidos e Dashboard deixa de ser `fixme`.

**Execução (2026-12-05)**
- Verificação: servidor 70 testes (`validation` 32, `admin` 11, `cart` 9, mais `upload` e
  `health`); cliente lint 0 erros / 16 warnings, 117 testes, build ok; e2e 9 passando + 3
  `fixme`; screenshot da tela de Pedidos conferido.
- Desvios do plano:
  - `adminRoutes.js` põe `auth` + `adminOnly` em cada rota, não num `router.use`: o
    roteador fica em `/api/admin`, que também tem `settings` e `uploads`, e um `use`
    responderia 401/403 por eles.
  - O endereço também exige `neighborhood` (o checkout já pedia). O pedido grava só os
    campos conhecidos, com o CEP em 8 dígitos.
  - A rota antiga `/api/orders/admin/all` responde 404 JSON, não 400: sem o `GET
    /admin/all`, o caminho de dois segmentos não casa com `/:id`.
  - A mais: `param('id')` inteiro em `PUT`/`DELETE /api/products/:id`; `query` validada
    em `GET /api/admin/orders` (`limit` até 100); `PUT .../status` com pedido
    inexistente → 404, não 500.
  - P-I18: o Dashboard mostra "—" nos cards quando a API falha (`AdminDashboard.test.jsx`).
  - Checkout mostra a mensagem do servidor nos 422 (CEP, UF, CPF) em vez da genérica.
  - README: tabela da API atualizada (rotas de admin, corpos, formato de erro).
- Fica para depois:
  - Admin muda qualquer status para qualquer outro (ex.: `pending` → `approved` sem
    pagamento): é a máquina de estados da Fase 3.
  - `AdminOrders` busca 100 pedidos e filtra no navegador: paginação real na Fase 10.
  - Pix com CPF inválido: o pedido é criado antes do 422 do pagamento e o carrinho
    esvazia. Não piorou (antes o MP recusava no mesmo ponto); o pedido retomável é a
    Fase 8 (P-C3).

### Fase 3: Enum de status e máquina de estados

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: uma fonte única de status e de transições, garantida no banco.
(S-I8, S-I9, S-I18, S-I19, S-C3, G3)
**Dependências**: Fase 2.

**Tarefas**:
- [x] T301 Consultar `SELECT status, count(*) FROM orders GROUP BY status` no banco de
  desenvolvimento. **Resultado (2026-12-05): só `delivered` × 1.** Nenhum valor fora do
  enum; a migration não precisa de `UPDATE` de conversão, só do `USING status::"OrderStatus"`.
  Reconsultar logo antes de gerar a migration, caso surjam pedidos novos.
- [x] T302 `server/prisma/schema.prisma`: `enum OrderStatus { pending waiting_payment in_process approved rejected cancelled shipped delivered refunded charged_back stock_review }`;
  `Order.status OrderStatus @default(pending)`; `Order.discount Decimal @default(0) @db.Decimal(10,2)`;
  `@@index([userId])`, `@@index([status, createdAt])`, `paymentId @unique`;
  `OrderItem @@index([orderId])`; `Product @@index([categoryId])`.
- [x] T303 Migration `--create-only` editada à mão: `UPDATE` dos valores legados antes
  do `ALTER TYPE`; `CHECK (quantity > 0)` em `cart_items` e `order_items`;
  `CHECK (stock >= 0)` em `products`. Aplicar no `loja_test`; mostrar o SQL ao
  usuário e aplicar no desenvolvimento depois do ok.
- [x] T304 `server/src/services/orderStatus.js` *(novo)*: `STATUSES`, `PAYABLE`, `PAID`
  (`approved`, `shipped`, `delivered`), `canTransition(from, to, actor)` com `actor`
  `'webhook' | 'admin'`, e `transition(tx, orderId, from, to)` →
  `tx.order.updateMany({ where: { id, status: from }, data: { status: to } })`,
  devolvendo `count === 1`.
- [x] T305 `server/src/controllers/orderController.js`: `updateStatus` usa
  `canTransition(..., 'admin')` → 409 se inválida, 404 se não existir; `getStats`
  soma `PAID`. Remove `VALID_STATUSES`. `adminRoutes` valida contra `STATUSES`.
- [x] T306 `client/src/constants/orderStatus.js`: os três status novos com rótulo e tom.
- [x] T307 Testes: `server/test/orderStatus.test.js` (tabela de transições e
  `updateStatus` 409 para `delivered → pending`).

**Execução (2026-12-05)**
- Migration `20261205160000_order_status_enum_and_indexes`, editada à mão: o Prisma
  gerava `DROP COLUMN status` + `ADD COLUMN`, que zeraria o status de todo pedido.
  Virou `ALTER COLUMN ... TYPE "OrderStatus" USING status::"OrderStatus"`. Testada no
  `loja_test` com pedidos legados em texto (`delivered`, `approved`, `waiting_payment`
  preservados). Aplicada no desenvolvimento com o ok do usuário; o pedido existente
  continua `delivered`.
- `prisma migrate dev` não roda em terminal não interativo: o SQL saiu de
  `prisma migrate diff --from-schema-datasource` contra o `loja_test`.
- `prisma generate` falha com EPERM (DLL do engine) enquanto o servidor de
  desenvolvimento está no ar: o usuário para o back-end para gerar.
- `orderStatus.js` tem `TRANSITIONS[from][actor]` para `admin` e `webhook`, mais
  `nextStatuses(from, actor)`. Mesmo status não é transição.
  - Admin: cancela pedido não pago, envia, entrega, estorna e resolve `stock_review`.
    Não aprova nada à mão.
  - Webhook: leva pedido pagável a qualquer resultado do pagamento. Só tira de pago
    por `refunded`/`charged_back`. Pagamento que chega com o pedido já cancelado vai
    para `stock_review`.
- `GET /api/admin/orders` e o `PUT .../status` devolvem `nextStatuses`. O select do
  painel oferece só o status atual e esses, e fica desabilitado quando não há
  nenhum. 409 vira toast com a mensagem do servidor (antes era `alert`).
- `getStats`: receita = `PAID` (antes ignorava `shipped`); "Pendentes" inclui
  `in_process`.
- Cliente: `constants/orderStatus.js` ganhou `refunded` (Estornado), `charged_back`
  (Contestado) e `stock_review` (Em revisão). `AdminOrders`, `AdminDashboard` e
  `Orders` trocaram os mapas próprios pelo `StatusBadge`. Adiantado do refactor
  (Fases 14/15), só no necessário para os status novos aparecerem. O CSS de badge
  duplicado continua para o refactor.
- Verificação: servidor 101 testes (`orderStatus` 31); cliente lint 0 erros / 16
  warnings, 121 testes (`AdminOrders.test.jsx` 4), build ok; e2e 9 passando + 3
  `fixme`. O teste de Pedidos confere que o pedido sem pagamento só oferece
  Pendente/Cancelado.
- Até a Fase 4: com `CHECK (stock >= 0)`, o webhook atual falha (em vez de deixar o
  estoque negativo) se aprovar produto sem estoque. Hoje ele já recusa toda
  notificação real (S-C8), e a Fase 4 o reescreve.

### Fase 4: Webhook fail-closed e idempotente

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: cada pagamento muda o pedido e o estoque no máximo uma vez, e nada se
perde em silêncio. (S-C2, S-C3, S-C5, S-I1, S-I2, S-I3, S-I4, S-I5)
**Dependências**: Fase 3.

**Achado na Fase 0 (S-C8, crítico):** a documentação oficial do MP (consultada em
2026-12-05) mostra `x-signature: ts=1704908010,v1=618c...`, com **vírgula**. O
`mpSignatureVerify.js:17` separa por `;`, então `ts` vira `"1704908010,v1"`, `v1` fica
`undefined` e a função devolve `false`. Com o secret configurado, **todo webhook real
recebe 401** e nenhum pedido é aprovado. O que a documentação diz:
- `ts` no exemplo tem 10 dígitos, ou seja, segundos. Tolerância comparada em segundos.
- O `data.id` do manifesto vem da **query string** (`req.query['data.id']`), não do
  corpo, e vai em minúsculas quando é alfanumérico.
- O MP espera 200/201 em até 22 s; sem isso, reenvia a cada 15 min.
O `signWebhook` do `test/helpers.mjs` já gera o formato real.

**Tarefas**:
- [x] T400 `server/src/utils/mpSignatureVerify.js`: separar por `,`, aparar espaços,
  `data.id` da query string em minúsculas. Teste com um par header/secret conhecido.
- [x] T401 `server/src/utils/mpSignatureVerify.js`:
  `verifyMpSignature(xSignature, xRequestId, dataId, now = Date.now())` devolve `false`
  se faltar algum argumento, se `|now - ts| > 5 min` ou se os tamanhos diferirem
  (antes do `timingSafeEqual`).
- [x] T402 `server/src/controllers/paymentController.js` `webhook`: sem secret, header
  ou assinatura válida → 401. `type !== 'payment'` → 200. Pedido inexistente → 200 com
  log. Erro inesperado → 500, para o MP reenviar.
- [x] T403 Mesmo arquivo: mapa MP → status (`approved`/`authorized` → `approved`;
  `refunded`; `charged_back`; `cancelled`; `rejected`; `in_process`; `pending` →
  `waiting_payment`). Aplica só se `canTransition(atual, novo, 'webhook')`. Ignora
  notificação cujo `payment.id` não é o `order.paymentId` atual, salvo se ela aprova
  um pedido pagável.
- [x] T404 Mesmo arquivo: na transação, `transition()`; só se `count === 1` baixa o
  estoque com `updateMany({ where: { id, stock: { gte: qty } } })` por item, pulando
  `productId` nulo. Algum `count === 0` → o pedido vai para `stock_review`.
- [x] T405 Mesmo arquivo: `transaction_amount` em centavos ≠ `toCents(order.totalAmount)`
  ou `currency_id !== 'BRL'` → não aprova; o pedido vai para `stock_review`, com log.
- [x] T406 Testes: `server/test/webhook.test.js` com payloads assinados pelo secret de
  teste. 3 notificações (sequenciais e em `Promise.all`) → estoque baixa uma vez;
  `cancelled` depois de `approved` → continua `approved`; sem header → 401; `ts` velho
  → 401; erro do Prisma simulado → 500; valor divergente → `stock_review`.

**Execução (2026-12-05)**
- `mpSignatureVerify.js`:
  - separa por vírgula e apara espaços;
  - põe `data.id` em minúsculas no manifesto;
  - janela de 5 min nos dois sentidos, com `ts` em segundos ou milissegundos;
  - confere o tamanho antes do `timingSafeEqual`.
- `services/paymentNotification.js` *(novo)*: `applyPayment(payment)` concentra as
  regras, e o controller só faz a portaria (401/400/200/500).
  - Aprovação e baixa de estoque na mesma transação.
  - Faltou estoque em qualquer item: a transação volta inteira, nenhum item é
    baixado, e o pedido vai para `stock_review` numa segunda transação.
  - Mapa MP → status também cobre `in_mediation` → `in_process`.
  - Status desconhecido é ignorado, com log.
- Valor pago = `transaction_amount + shipping_amount`: no Checkout Pro o frete vem
  separado. **A conferir no sandbox:** se o MP incluir juros de parcelamento no
  `transaction_amount`, o pedido cai em `stock_review` por engano.
- A mais: `notification_url` com `?source_news=webhooks` (sem o IPN antigo, que não
  é assinado) também no Pix. Antes o Pix não mandava `notification_url` e só
  notificava se o webhook estivesse configurado no painel do MP.
- Verificação:
  - Servidor: 131 testes (`webhook` 30, entre eles 3 notificações simultâneas →
    estoque baixa uma vez). e2e 9 passando + 3 `fixme`.
  - Contra o servidor de desenvolvimento: sem assinatura → 401; assinatura real
    com vírgula → passa da portaria (500 da consulta ao MP do pagamento fictício);
    formato antigo com `;` → 401; `merchant_order` → 200.
- Não deu para testar com o MP de verdade:
  - O `MP_ACCESS_TOKEN` do `server/.env` tem 33 caracteres, curto demais para um
    token de teste do MP. Parece placeholder.
  - Sem um endereço público (túnel), o MP não alcança `localhost` para notificar.

### Fase 5: Criação de pagamento segura

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: só pedido pagável gera cobrança; o Pix válido é reaproveitado;
`getStatus` sem IDOR. (S-C4, S-C7, S-I10, S-M10, S-M11)
**Dependências**: Fase 4.

**Tarefas**:
- [x] T501 `server/src/services/payableOrder.js` *(novo)*: `loadPayableOrder(orderId, userId)`
  → 404 se não for do usuário; pagável com mais de 72h → `transition` para `cancelled`
  e 409 "Pedido expirado"; não pagável → 409 com o status.
- [x] T502 `server/src/controllers/paymentController.js` `createPix`: usa T501. Se
  `paymentMethod === 'pix'` e `pixExpiration > agora + 60s`, devolve o Pix salvo sem
  chamar o MP. Senão cria com `requestOptions: { idempotencyKey }` determinística e
  `external_reference: order.id` (do banco, nunca do corpo).
- [x] T503 Mesmo arquivo `createPreference`: usa T501 e `external_reference: order.id`.
  `statementDescriptor()` só ASCII (`normalize('NFD')`, filtro `[\x20-\x7E]`).
- [x] T504 Mesmo arquivo `getStatus`: busca o pedido por `{ paymentId, userId }` → 404
  se não achar; responde `{ status: order.status, orderId }` do banco, sem chamar o MP.
  O `PaymentPending.jsx` passa a ler status de pedido na Fase 8. Até lá, o mapa
  antigo (`approved`) continua compatível.
- [x] T505 Testes: `server/test/payments.test.mjs`. Pedido `approved` → 409 e MP não
  chamado; Pix válido reaproveitado (MP chamado 1 vez em 2 requisições); pedido de
  outro usuário → 404; status alheio → 404; pedido de 73h → 409 e `cancelled`.

**Execução (2026-12-05)**

- Máquina de estados ganhou o ator `checkout`: gerar cobrança leva `pending` ou
  `rejected` para `waiting_payment`; achar pedido pagável vencido leva para
  `cancelled`. Ninguém mais grava `status` fora de `orderStatus.js`.
- `payableOrder.js`: pedido de outro cliente responde igual a inexistente (404).
  Expiração de 72h é preguiçosa: sem job, quem tenta pagar é que descobre.
- `createPix`:
  - Reaproveita o Pix salvo se o pedido está em `waiting_payment`, o método é Pix e
    o QR vale por mais de 60 s. A resposta traz `reused: true`.
  - Chave de idempotência `pix-<pedido>-<paymentId anterior | primeiro>`: reenvio
    por timeout não duplica; nova tentativa depois de Pix recusado ou vencido tem
    outra chave.
  - Gravação condicionada ao status lido. Se o webhook mudou o pedido no meio → 409.
- `createPreference`: troca de Pix para cartão cancela o Pix pendente no MP (falha
  aqui só vai ao log) e zera `paymentId` e os campos do Pix.
- Desvios do plano:
  - T504: `getStatus` consulta o MP quando o pedido ainda espera pagamento, no
    máximo uma vez a cada 30 s por pedido, e aplica pelo mesmo `applyPayment` do
    webhook. Sem isso, um webhook perdido deixava o cliente na tela do QR para
    sempre. MP fora do ar: responde o status do banco.
  - Pagamento `cancelled` no MP não cancela mais o pedido. O Pix que vence ou que
    foi trocado pelo cartão notifica `cancelled`, e antes isso cancelava um pedido
    que o cliente ainda ia pagar. Agora é ignorado; pedido `in_process` vira
    `rejected` (volta a ser pagável). Quem cancela é o admin ou a expiração de 72h.
  - Outro pagamento aprovado para pedido que já não espera pagamento (Pix e cartão
    pagos) loga `POSSÍVEL PAGAMENTO EM DOBRO` para o lojista estornar.
  - `Checkout.jsx` mostra a mensagem do servidor também no 409 (antes só no 422).
- Verificação:
  - Servidor: 151 testes (`payments` 20). Cliente: 121 testes, lint sem erro, build
    ok. e2e 9 passando + 3 `fixme`.
  - Contra o servidor de desenvolvimento, com cliente de teste (apagado depois):
    Pix para pedido alheio → 404; status de pagamento alheio → 404; pedido
    `approved` → 409 no Pix e no cartão; pedido de 73h → 409 e vira `cancelled`;
    Pix do próprio pedido passa da checagem e cai no 500 do MP (token placeholder).
- **A conferir no sandbox:** reaproveitamento do Pix e cancelamento do Pix ao
  trocar para cartão com o MP de verdade.

### Fase 6: Configuração, erros e limites

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: o servidor recusa subir mal configurado e responde cada erro com o
status certo. (S-I13, S-I16, S-I17, S-M8, S-M15, S-M16, S-M17, S-D7)
**Dependências**: Fase 5.

**Tarefas**:
- [x] T601 `server/src/config/env.js` *(novo)*: carrega o `dotenv` uma vez, exige
  `DATABASE_URL`, `JWT_SECRET`, `CLIENT_URL`, `API_URL`, `MP_ACCESS_TOKEN`,
  `MP_WEBHOOK_SECRET` (fora de `NODE_ENV=test`) e encerra com a lista do que falta.
  Exporta `TRUST_PROXY`. Os outros `dotenv.config()` (`server.js`,
  `config/mercadopago.js`, `db/seed.js`) saem.
- [x] T602 `server/app.js`: `require('./src/config/env')` no topo;
  `app.set('trust proxy', env.TRUST_PROXY)`; remove `express.urlencoded`; rate-limit
  em `/api/payments` (exceto webhook) e em `POST /api/orders`.
- [x] T603 `server/src/middleware/errorHandler.js`: `P2002` → 409, `P2025` → 404,
  `P2003` → 422, erro do SDK do MP → 502 com mensagem genérica. Log com `err.code` e
  `err.message`, sem os argumentos da query.
- [x] T604 `server/server.js`: graceful shutdown (`SIGTERM`/`SIGINT` → `server.close`
  + `prisma.$disconnect`) e log sem a marca cravada.
- [x] T605 `.env.example`: `NODE_ENV=`, `PORT=`, `API_URL=` (`DATABASE_URL_TEST` já entrou na Fase 0),
  `TRUST_PROXY=`, `ADMIN_EMAIL=`, `ADMIN_PASSWORD=`; `MP_PUBLIC_KEY` sai.
- [x] T606 Testes: `server/test/errors.test.mjs` (slug duplicado → 409; id inexistente
  → 404) e `env.test.mjs` (variável faltando lista o nome).

**Fim da trilha D**: suíte inteira + smoke e2e + um ciclo real em sandbox do MP
(pedido → Pix → aprovação no painel do MP → webhook → estoque), se houver credencial
de teste no `.env`. Senão, o ciclo roda com o webhook simulado, e isso fica dito.

**Execução (2026-12-05)**

- `config/env.js` carrega `server/.env` pelo caminho do arquivo (não depende da
  pasta de onde se roda) e também confere que `CLIENT_URL` e `API_URL` são URLs
  http(s). Lista todos os problemas de uma vez e encerra com código 1.
- Erros do MP: o SDK rejeita com o JSON da resposta (nem é `Error`), e o tratador
  antigo repassava status e mensagem (`401 "invalid access token"`).
  `utils/mpError.js` (`viaMp`) embrulha `Payment.create` e `Preference.create` →
  `MercadoPagoError` → 502 genérico; o log guarda o status do MP. Objeto qualquer
  lançado por biblioteca nunca tem a mensagem repassada.
- Log de erro: uma linha com nome, código, campo (`meta.target`) e mensagem; pilha só
  no 500 que não é do Prisma; erro 4xx vai para `console.warn`.
- Limites contados **por usuário logado**, não por IP (rede compartilhada):
  cobrança (Pix e cartão) 10/min, consulta de status 30/min (a tela pergunta 12/min),
  `POST /api/orders` 10/min. O webhook não tem limite: a assinatura já barra.
- `server.js`: `SIGTERM`/`SIGINT` → `server.close` → `prisma.$disconnect`, saída
  forçada depois de 10 s; `unhandledRejection` vai para o log.
- Desvios do plano:
  - `.env.example` estava na raiz, mas o README manda copiar `server/.env.example`:
    mudou para `server/` e o da raiz saiu. README com a tabela de variáveis completa
    e as obrigatórias marcadas.
  - `Checkout.jsx` também mostra a mensagem do 429 ("aguarde 1 minuto").
  - `API_URL=http://localhost:3001` acrescentada ao `server/.env` de desenvolvimento,
    que não tinha e passou a ser obrigatória.
- Verificação:
  - Servidor: 180 testes (`errors` 10, `env` 19). Cliente: 121 testes, lint sem
    erro, build ok. e2e 9 passando + 3 `fixme`.
  - Encerramento: processo real recebendo `SIGINT` fecha e sai com código 0 (no
    Windows não dá para mandar `SIGTERM` de verdade; a mesma função trata os dois).
  - No navegador de desenvolvimento, cliente de teste (apagado depois): Pix → API
    502 com a mensagem genérica, tela com a mensagem de falha; cobranças seguidas →
    10 passam, a 11ª dá 429. Login por formulário urlencoded → 422 (corpo ignorado).
- **Fim da trilha D:** sem credencial de teste do MP, o ciclo real em sandbox não
  rodou. Ficou coberto com o MP simulado (`webhook.test.mjs`, `payments.test.mjs`) e
  segue na seção "Validação com o Mercado Pago real (pendente)".

### Fase 7: Conta e sessão

**Status**: ✅ Concluída (2026-12-05)
**Objetivo**: CRUD de produtos e troca de senha funcionam; sessão expirada encerra de
verdade; o login devolve o usuário de onde veio.
(P-C1, P-C2, K-I1, K-I5, P-I10, P-M14, P-M16, K-M18)
**Dependências**: Fase 6.

**Tarefas**:
- [x] T701 Feita na Fase 1b (T1b06).
- [x] T702 `server/src/routes/authRoutes.js` + `controllers/authController.js`:
  `PUT /password` com auth, `currentPassword` obrigatória, `newPassword` mínimo 6.
  Senha atual errada → 422 `{ field: 'currentPassword' }`; sucesso → 204.
- [x] T703 `client/src/services/authService.js`: `changePassword(current, next)`.
  `client/src/pages/Account/Account.jsx` usa o service e marca o campo pelo `field`
  da resposta.
- [x] T704 `client/src/services/api.js`: 401 de qualquer rota autenticada (exceto
  `/auth/login` e o `/auth/me` do boot) → `clearUser()`, `clearLocal()`, um toast
  "Sessão expirada".
- [x] T705 `client/src/hooks/useAddToCart.js` e `components/cart/CartDrawer/CartDrawer.jsx`:
  login com `?redirect=` da rota atual.
- [x] T706 `client/src/pages/Login/Login.jsx`: `redirect` só se começar com `/` e não
  com `//`; o link de cadastro leva o `redirect`. `Register/Register.jsx` respeita o
  `redirect`.
- [x] T707 `client/src/App.jsx`: só 401 no `getMe` desloga; rede ou 500 mantém o estado
  e mostra a tela de erro do boot.
- [x] T708 Testes: (modal com categorias já coberto na Fase 1b)
  `server/test/auth.test.mjs` (senha atual errada → 422; certa → login novo funciona),
  `api.test.js` (401 em `/cart` limpa a sessão), `Login.test.jsx` (`//evil` ignorado,
  `redirect` preservado até o cadastro). No e2e: CRUD de produto no admin e "adicionar
  sem login → login → volta ao produto".

**Execução (2026-12-05)**

- `PUT /api/auth/password`: senha atual errada → 422 `currentPassword`; nova igual à
  atual → 422 `newPassword`; sucesso → 204. Limite de 5 tentativas por minuto **por
  conta** (cada tentativa confere a senha atual). Os outros cookies de sessão do
  usuário continuam valendo até expirar (JWT sem lista de revogação).
- `utils/safeRedirect.js`: `safeRedirect` (só caminho interno; `//x` e barra seguida
  de barra invertida → `/`) e `redirectQuery`, usados por Login, Cadastro e
  `useAddToCart`.
- `api.js`: 401 fora de `/auth/login` e `/auth/me` → `clearUser`, `clearLocal` do
  carrinho e um toast só, mesmo com várias requisições voltando 401 juntas. O erro
  sai marcado com `sessionExpired`, e `useAddToCart`, `CartItem` e `AdminOrders`
  não repetem a mensagem do servidor.
- Boot: `authStore.checkSession()`. 401/404 → visitante; rede ou 500 →
  `sessionFailed`, e o `App` mostra a tela de erro do boot com "Tentar de novo", que
  refaz só o que falhou.
- `Account.jsx`: erro guarda `{ message, field }`; o campo é marcado (classe
  `error` e `aria-invalid`) pela validação local ou pelo `field` da resposta. Os
  labels ganharam `htmlFor`.
- Desvio do plano: o limite de 10/min por IP de login e cadastro fica desligado com
  `NODE_ENV=test`. O e2e cria mais de 10 contas por minuto do mesmo IP e passou a
  bater nele. Os limites por usuário continuam ligados nos testes.
- Verificação:
  - Servidor: 186 testes (`auth` 6). Cliente: 144 testes (novos: `safeRedirect`,
    `api`, `Login`, `Account`, `authStore.checkSession`), lint sem erro, build ok.
  - e2e: 13 passando + 2 `fixme` (Fase 8). Novos: troca de senha, "adicionar sem
    login → login → volta ao produto", sessão expirada com a aba aberta (um aviso
    só, carrinho vazio) e CRUD de produto no admin (criar, editar preço, desativar).
  - No navegador de desenvolvimento, cliente de teste (apagado depois): produto →
    adicionar → `/login?redirect=...` → "Criar conta grátis" leva o destino → volta
    ao produto; senha atual errada marca o campo; senha trocada; cookie apagado com
    a aba aberta → um aviso, header volta a "Entrar"; `?redirect=//example.com` →
    home.

### Fase 8: Pedido retomável e retorno do Mercado Pago

**Status**: ⬜ Pendente
**Objetivo**: nenhum pagamento recusado ou interrompido deixa o cliente sem saída.
(P-C3, P-C4, P-I1, P-I6, P-I7, P-I9, P-I11, B2)
**Dependências**: Fase 5.

**Sobreposição**: estes arquivos são das fases 11, 12 e 14 do refactor. Aqui entra só
o comportamento; o visual continua com aquelas fases.

**Tarefas**:
- [ ] T801 `client/src/pages/Checkout/Checkout.jsx`: guarda o `orderId` criado (state
  + `sessionStorage`); a nova tentativa paga o mesmo pedido em vez de chamar
  `createOrder`; o `catch` mostra `err.response.data.message`; depois de criar o
  pedido, `clearLocal()` do `cartStore`. Aceita `?pedido=<id>` para pagar um pedido
  existente (decisão: reaproveitar o Checkout em vez de tela nova).
- [ ] T802 `client/src/pages/PaymentPending/PaymentPending.jsx`: sem `pixData`, lê
  `external_reference` da URL e busca o pedido (`GET /orders/:id`). Com Pix salvo e
  válido, mostra o QR; senão mostra o status e o link para Meus pedidos. O contador
  usa `expirationDate`. O polling lê status de pedido e para em qualquer status
  terminal. Corrige o B2 (`navigate` com `?external_reference=`).
- [ ] T803 `client/src/pages/PaymentFailure/PaymentFailure.jsx`: "Tentar novamente" →
  `/checkout?pedido=<external_reference>`, não `navigate(-1)`.
- [ ] T804 `client/src/pages/Orders/Orders.jsx`: botão "Pagar" em pedido pagável →
  Pix salvo válido abre o `PaymentPending`; senão `/checkout?pedido=<id>`.
- [ ] T805 Testes: `PaymentPending.test.jsx` e `Orders.test.jsx` (retorno sem state,
  polling que para, "Pagar" só em pedido pagável). No e2e: checkout Pix com o MP
  mockado no servidor e recusa simulada → "Tentar novamente" paga o mesmo pedido;
  webhook simulado aprova → tela de sucesso.

### Fase 9: Pagamento configurável no servidor

**Status**: ⬜ Pendente
**Objetivo**: o desconto do Pix e o parcelamento existem de verdade e são cobrados
pelo servidor. (K-C2, decisão 3)
**Dependências**: Fase 5.

**Tarefas**:
- [ ] T901 `server/src/config/storeDefaults.js`:
  `payment: { pixDiscountPercent: 0, installments: { max: 1, interestFree: 1 } }`;
  `leadCapture.enabled: false`.
- [ ] T902 `server/src/routes/settingsRoutes.js`: `payment.pixDiscountPercent` int 0..30;
  `installments.max` int 1..12; `interestFree` int 1..`max`.
- [ ] T903 `server/src/services/pricing.js` *(novo)*: `priceForMethod(order, method, payment)`
  em centavos. O desconto incide sobre o subtotal, não sobre o frete. Devolve
  `{ discount, totalAmount }`. `toCents` passa a ser exportado de `shipping.js`.
- [ ] T904 `server/src/controllers/paymentController.js`: `createPix` e
  `createPreference` gravam `discount`/`totalAmount` antes de cobrar; a preference
  limita `payment_methods.installments` a `installments.max`.
- [ ] T905 Testes: `server/test/pricing.test.js`. 5% em R$ 200 + frete R$ 15 →
  R$ 205; trocar de Pix para cartão no mesmo pedido volta a R$ 215; 0% não muda nada.

### Fase 10: Painel e vitrine honesta

**Status**: ⬜ Pendente
**Objetivo**: o lojista liga e desliga desconto e parcelamento, e nenhum texto da loja
promete o que as configurações não sustentam. (K-C1, K-C2, K-M31, P-I3)
**Dependências**: Fase 9.

**Tarefas**:
- [ ] T1001 `client/src/pages/admin/AdminSettings/AdminSettings.{jsx,css}`: cartão
  "Pagamento" (desconto do Pix em %, parcelas máximas, parcelas sem juros), com o
  mesmo padrão de erro por campo dos outros cartões.
- [ ] T1002 `client/src/utils/installments.js` *(novo)*: `installmentLabel(price, payment)`
  → `null` quando `max === 1`; conta em centavos e arredonda a parcela para cima.
- [ ] T1003 `client/src/components/home/FAQ/FAQ.jsx`: a resposta de pagamento é
  montada a partir de `payment`; sem desconto, sem menção a desconto.
- [ ] T1004 `ProductCard.jsx`, `TrustBar.jsx`, `Footer.jsx`, `ProductDetail.jsx`: "12x"
  vem do `installmentLabel`. Na PDP, só a linha do parcelamento: o resto é da Fase 11
  do refactor.
- [ ] T1005 `client/src/components/home/ExitPopup/ExitPopup.jsx`: copy sem "enviado
  para o seu e-mail" (o texto novo é aprovado pelo usuário na execução); recusa sem
  confirmshaming. Atualizar o `ExitPopup.test.jsx`, que hoje trava a copy antiga.
- [ ] T1006 Testes: `installments.test.js`, caso novo no `AdminSettings.test.jsx`, FAQ
  e ProductCard sem "12x" com `max = 1`. No e2e: ligar 5% no painel → o Pix do
  checkout mostra o valor com desconto.

**Fora do escopo**: captura de lead com envio real de cupom (Estágio G, novo G10).

### Fase 11: Reconciliar o plano de refactor

**Status**: ⬜ Pendente
**Objetivo**: o plano de refactor volta a descrever o código real.
**Dependências**: nenhuma. É só documentação e pode rodar a qualquer momento.

**Tarefas**:
- [ ] T1101 `docs/plans/20260928163604-refactor-frontend-plan.md`: riscar os itens já
  resolvidos (seções "já resolvidos" dos dois relatórios do cliente); corrigir as linhas
  deslocadas; trocar `storeConfig` por `settingsStore` em "Convenções"; remover a regra
  de 5 arquivos por fase.
- [ ] T1102 Mesmo arquivo: somar às fases 11 a 16 os itens com "fase sugerida" dos
  relatórios que este plano não absorveu (P-I2, P-I4, P-I5, P-I12 a P-I18, K-I2, K-I3,
  K-I4, K-I6, K-I7 e os menores). Com o limite de arquivos revogado, avaliar juntar
  fases do refactor.
- [ ] T1103 Mesmo arquivo, Fase 17: incluir o `App.jsx` (remover o `RouteTransition`);
  tirar o `package-lock.json` inexistente da raiz (o `.md` e o `node_modules/` já
  saem na Fase 1 deste plano); `Payment{Success,Failure}.css` só depois da 12.
- [ ] T1104 Mesmo arquivo, Estágio G: G2, G3 e G4 parcialmente absorvidos (dizer o que
  sobrou); G5 ganha o e2e; novos G10 (leads com cupom real) e G11 (reserva de
  estoque). Nas decisões vinculantes, registrar que "frontend primeiro" foi revogada
  para dinheiro em 2026-12-05.

## Validação com o Mercado Pago real (pendente)

Decisão do usuário (2026-12-05): seguir sem conta no MP por enquanto. Tudo que fala
com o MP é testado com o SDK simulado (`vi.spyOn` no protótipo). Quando houver conta
com credenciais de teste, rodar este roteiro uma vez, no sandbox:

- [ ] `MP_ACCESS_TOKEN`/`MP_PUBLIC_KEY` de teste e `MP_WEBHOOK_SECRET` (painel de
  desenvolvedor → Webhooks) no `server/.env`.
- [ ] Túnel (ngrok/cloudflared) para o 3001 e `API_URL` apontando para ele, para o MP
  alcançar o webhook.
- [ ] Pix: gerar, pagar com usuário de teste, conferir notificação → `approved` e
  estoque baixado uma vez.
- [ ] Checkout Pro com frete: conferir que `transaction_amount + shipping_amount`
  bate com `totalAmount`. Também parcelado com juros: se os juros entrarem no
  `transaction_amount`, ajustar `paidCents` em `paymentNotification.js`.
- [ ] Pagamento recusado e depois aprovado no mesmo pedido (Fases 5 e 8).
- [ ] Estorno pelo painel do MP → `refunded`.
- [ ] Botão "Simular notificação" do painel do MP → 200 com assinatura válida.

## Checklist mestre

- [x] Fase 0 — Ferramentas de teste
- [x] Fase 1 — Repositório honesto
- [x] Fase 1b — Upload de fotos de produto
- [x] Fase 2 — Borda da API
- [x] Fase 3 — Enum e máquina de estados
- [x] Fase 4 — Webhook
- [ ] Fase 5 — Criação de pagamento
- [ ] Fase 6 — Configuração, erros e limites
- [ ] Fase 7 — Conta e sessão
- [ ] Fase 8 — Pedido retomável
- [ ] Fase 9 — Pagamento configurável no servidor
- [ ] Fase 10 — Painel e vitrine honesta
- [ ] Fase 11 — Plano de refactor reconciliado
- [ ] Depois: fases 11 a 17 do refactor, Estágio G, roadmap (`roadmap/`)

## Esclarecimentos

Decididos com o usuário em 2026-12-05 (brainstorm): ordem dinheiro primeiro, pedido
retomável, promessas configuráveis, Vitest + supertest no servidor, só assets
neutros, `CLAUDE.md` continua apagado. Na revisão do mesmo dia: sem limite de
arquivos por fase; o agente roda node/npm (fnm) e verifica de ponta a ponta.

Decididos neste plano por recomendação, **a confirmar pelo usuário**:
1. Desconto do Pix calculado na criação do pagamento (`pricing.js`), não na do pedido.
2. Testes do servidor contra Postgres real (`loja_test`).
3. Pedido pagável expira em 72h, de forma preguiçosa.
4. Um único status de revisão (`stock_review`) para falta de estoque e valor divergente.
5. Playwright em `e2e/` (pacote próprio na raiz) para a verificação ponta a ponta.
