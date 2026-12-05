---
title: "Saneamento pós-auditoria"
date: 2026-12-05
status: decided
evidence: docs/brainstorms/auditoria-2026-12-05/
---

# Saneamento pós-auditoria

## O que vamos construir

A auditoria de 2026-12-05 leu o código inteiro, com três revisores em paralelo:
`server/`, as páginas do `client/` e o restante do `client/`. O resultado é
de 14 críticos e 47 importantes. Os mais graves estão no caminho do dinheiro: dá para pagar
menos do que o preço, o estoque cai mais de uma vez por venda, um pedido pago pode
voltar a "cancelado", e uma falha no webhook do Mercado Pago é respondida com 200 e
some.

Este trabalho conserta isso **antes** de retomar o refactor visual. O plano de
refactor (fases 11 a 17) continua valendo, mas é reconciliado com o que a auditoria
achou: o plano tem ~10 itens desatualizados, um deles perigoso (a Fase 17 apagaria
um componente ainda montado no `App.jsx` e quebraria o build).

O critério que guia tudo é o mesmo das fases 8b e 9a: **a loja não promete o que
não cumpre**. Isso vale para o preço cobrado, para o status do pedido e para o texto
da vitrine.

## Estado atual

Evidência completa, com arquivo e linha, em `auditoria-2026-12-05/`:
[server.md](auditoria-2026-12-05/server.md),
[client-pages.md](auditoria-2026-12-05/client-pages.md),
[client-core.md](auditoria-2026-12-05/client-core.md). Os códigos abaixo (S-C1,
P-C1, K-C1...) apontam para eles: **S** = server, **P** = páginas, **K** = núcleo do
cliente.

**Backend** (`server/src`, Express 4 + Prisma 5, sem testes nem lint)
- Carrinho: `cartController.js` não valida `quantity`, `productId` nem `size` (S-C1, S-C7, S-M1 a S-M4).
- Pedido: `orderController.js` cria o pedido e apaga o carrinho na mesma transação,
  antes de existir pagamento (S-I6). Sem `Idempotency-Key`. `status` é `String` livre (S-I19).
- Pagamento: `paymentController.js`. O webhook não é idempotente (S-C2), não tem
  máquina de estados (S-C3), pula a assinatura quando falta header (S-I1), aceita
  timestamp velho (S-I2), não confere valor (S-I3) e engole erro com 200 (S-C5).
  `createPix`/`createPreference` cobram pedido já pago (S-C4). `GET /status/:id` é
  IDOR (S-I10).
- Rotas: `orderRoutes.js:13` captura `/admin/all` → 500 nas duas telas do admin (S-C6).
  `PUT /auth/password` não existe (S-I20).
- Config: sem validação de env. `API_URL` falta no `.env.example`, e sem ela nenhum
  webhook chega em produção (S-I16).
- Código morto: `db/migrate.js` (quebrado), `db/migrations/*.sql`, `db/seeds/*.sql` (S-D1 a S-D3).

**Frontend** (`client/src`)
- `AdminProducts.jsx:222` guarda `{ categories }` e chama `.map`. O modal de produto
  dá tela branca, então o CRUD de produtos não funciona (P-C1).
- `Checkout.jsx:58-86`: pagamento recusado deixa o usuário preso em "Carrinho
  vazio" (P-C3). `PaymentPending.jsx:71-77`: boleto/cartão em análise cai numa tela
  sem saída (P-C4).
- `api.js:10-21`: 401 fora de `/auth/` não encerra a sessão (K-I1).
- `ExitPopup.jsx:20-27` diz que mandou o cupom por e-mail e não mandou (K-C1).
  `FAQ.jsx:23` promete 5% no Pix, que o servidor não aplica (K-C2). "12x sem juros"
  está cravado em 5 lugares.
- `.gitignore` (`public`) deixa `client/public/` fora do git (K-C3).

**Planos**
- `docs/plans/20260928163604-refactor-frontend-plan.md`: fases 1 a 10 feitas, 11 a 17 pendentes, Estágio G (G1 a G9).
- `roadmap/`: estudo TS/SDK, 0 de 9 módulos. O capstone é o `@storekit/sdk`, que depende de G1 a G6.

## Arquitetura

- **Regra de negócio de dinheiro mora no servidor, e só lá.** O cliente exibe o que
  o servidor calculou. O desconto do Pix e o parcelamento entram nas configurações
  (`store_settings`, JSONB) e são aplicados no `server/`. O cliente só lê.
- **Uma máquina de estados de pedido**, num módulo único do servidor (por exemplo
  `server/src/services/orderStatus.js`), usada pelo webhook e pelo `updateStatus` do
  admin. Status vira `enum` no Prisma (G3 antecipado). O `constants/orderStatus.js`
  do cliente passa a espelhar o mesmo conjunto.
- **Webhook fail-closed e idempotente:** assinatura obrigatória com tolerância de
  timestamp, transição condicional (`updateMany ... where status in [...]`) como lock
  otimista, baixa de estoque só na transição efetiva e com guarda `stock >= qty`,
  e resposta 5xx em erro transitório para o MP reenviar.
- **Validação na borda:** um `middleware/validate.js` único (hoje são três cópias)
  e express-validator em cart, orders, payments e categories.
- **Testes no servidor:** Vitest + supertest. O `app.js` já é separado do
  `server.js`, então dá para testar sem abrir porta. O Prisma roda contra um banco de
  teste. Qual banco é questão aberta.

## Impacto

| Área | Impacto |
|---|---|
| Banco | Migration nova: `enum OrderStatus` (com conversão dos valores existentes), `CHECK (quantity > 0)` em `cart_items`/`order_items`, `CHECK (stock >= 0)`, índices (`orders.user_id`, `orders.payment_id` UNIQUE, `orders(status, created_at)`, `order_items.order_id`, `products.category_id`). Possivelmente `orders.discount` (ver aberta 1) |
| API | **Muda contrato:** rotas admin de pedido só em `/api/admin/orders` (o cliente muda junto). Respostas de erro de validação com formato único. `GET /payments/status/:id` passa a responder do banco e só para o dono do pedido. Nova: `PUT /api/auth/password`. Nova ou alterada: pagar pedido existente |
| Cliente | `AdminProducts`, `AdminOrders`, `AdminDashboard` (rota nova), `Checkout`, `Payment{Pending,Failure,Success}`, `Orders` (botão "Pagar"), `api.js` (401 global), `ExitPopup`, `FAQ`, `ProductCard`/`ProductDetail`/`TrustBar`/`Footer` (parcelamento vindo de config), `AdminSettings` (campos novos) |
| Configurações | `payment.pixDiscountPercent`, `payment.installments` (máximo, sem juros). `leadCapture` desligado por padrão |
| Repositório | `.gitignore` corrigido, assets neutros versionados, código morto do `server/db` apagado |
| Ferramentas | `server/` ganha Vitest + supertest; a raiz ganha `e2e/` com Playwright (o agente instala e roda) |

**Quebra de compatibilidade:** os aliases `/api/orders/admin/*` deixam de existir. O
cliente desta base é o único consumidor e muda na mesma fase. Pedidos existentes
precisam de status válido para o enum: conferir os valores distintos antes da
migration.

## Decisões

1. ✅ DECIDIDO: **Dinheiro primeiro.** Uma trilha de correções no servidor vem antes
   da Fase 11. A decisão "frontend primeiro" do plano de refactor é revogada para os
   itens de dinheiro e de fluxo quebrado. O resto do Estágio G continua depois.
2. ✅ DECIDIDO: **Pedido retomável.** O carrinho continua sendo limpo na criação do
   pedido. O pedido `pending`/`waiting_payment`/`rejected` pode ser pago de novo:
   botão "Pagar" em Meus pedidos e na tela de falha, reaproveitando o Pix ainda
   válido (sem criar outro). O pedido pendente velho expira.
3. ✅ DECIDIDO: **Promessas configuráveis e honestas.** O desconto do Pix e o
   parcelamento viram campos das Configurações, aplicados pelo servidor. Cada texto
   só aparece com o campo ligado. O popup de captura fica desligado por padrão e
   perde a frase "enviado para o seu e-mail" até existir envio real. A recusa
   "prefiro pagar mais caro" (confirmshaming, K-M31) sai.
4. ✅ DECIDIDO: **Vitest + supertest no `server/`.** Cada crítico corrigido vem com o
   teste que falha sem a correção. O agente instala e roda tudo (revisão de 2026-12-05).
5. ✅ DECIDIDO: **Só assets neutros no repositório.** Corrigir o `.gitignore`
   (`public` → `/public`, ou removido) e versionar o favicon, o placeholder e um
   conjunto pequeno de imagens de demonstração para o seed. As imagens do Campo
   Cheio ficam fora.
6. ✅ DECIDIDO: **`.claude/CLAUDE.md` continua apagado.** As regras do projeto valem
   pelo `docs/workflow/operational-overrides.md`.
7. ✅ DECIDIDO (padrão, sem objeção): **Implementar `PUT /api/auth/password`**, com a
   senha atual obrigatória. A tela já existe e só falta o servidor. Remover a tela
   seria regressão.
8. ✅ DECIDIDO (padrão): **Sem reserva de estoque.** A guarda `stock >= qty` entra
   na aprovação. Quando falta estoque num pagamento aprovado, o pedido vai para um
   status de revisão do admin, sem estorno automático. Reserva com expiração fica
   para o Estágio G.
9. ✅ DECIDIDO (padrão): **Reconciliar o plano de refactor no lugar**, sem criar
   plano paralelo. As fases 11 a 17 recebem os itens novos da auditoria (tabelas
   "fase sugerida" dos relatórios) e perdem os resolvidos. A Fase 17 passa a incluir
   `App.jsx` (RouteTransition), o `.md` e o `node_modules/` da raiz.
10. ⚠️ ABERTO: onde o desconto do Pix mora no pedido (ver aberta 1).
11. ⚠️ ABERTO: banco dos testes do servidor (ver aberta 2).

## Questões abertas para o `/pwf-plan`

1. **Desconto do Pix no pedido.** Hoje o pedido é criado antes da escolha do meio
   de pagamento chegar ao servidor. Opções: (a) `POST /orders` recebe
   `paymentMethod` e grava `discount`, e o total já nasce com desconto; (b) o
   desconto é aplicado no `createPix`, que reescreve o total. A (a) é mais simples
   de auditar, mas obriga o pedido retomável a recalcular o total se o meio de
   pagamento mudar.
2. **Banco de teste.** Um schema Postgres separado (`DATABASE_URL` de teste +
   `prisma migrate reset` no setup) ou um mock do Prisma. O primeiro testa as
   transações de verdade, que é o que importa aqui. O segundo dispensa Postgres
   (requisito do roadmap 05/09: "suite verde sem Postgres").
3. **Conversão de status legados** para o enum: quais valores existem hoje na tabela
   `orders`. O usuário confere com um `SELECT DISTINCT status`.
4. **Expiração do pedido pendente:** tempo (24h? igual ao Pix?) e mecanismo (job no
   processo, ou expiração preguiçosa ao ler).

## Próximos passos

1. `/pwf-plan docs/brainstorms/20261205140635-saneamento-pos-auditoria-brainstorm.md`.
   Ordem de trilhas sugerida: **T0** ferramentas e repositório (Vitest no server,
   `.gitignore`, código morto) → **D** dinheiro (validação, rota admin, webhook,
   criação de pagamento, enum) → **F** fluxos quebrados (CRUD admin, senha, pedido
   retomável, retorno do MP, 401) → **P** promessas (configurações de pagamento,
   popup) → retomada das fases 11 a 17 reconciliadas → Estágio G.
2. **Pré-requisitos:** o agente instala as ferramentas e consulta os status
   existentes. O usuário só aprova a migration antes de ela ir para o banco de
   desenvolvimento e aponta os assets neutros.
3. **Investigar mais a fundo:** documentação do Mercado Pago sobre a assinatura
   do webhook (formato do `ts`, reenvios) antes da fase do webhook.
