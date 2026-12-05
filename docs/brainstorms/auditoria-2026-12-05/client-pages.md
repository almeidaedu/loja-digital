# Revisão — `client/src/pages` (somente leitura)

Escopo: todos os `.jsx` e `.css` em `client/src/pages/**` (33 arquivos, ~4.950 linhas), lidos por
inteiro. Para checar os contratos, conferi o servidor (`orderController`, `paymentController`,
`productController`, `categoryController`, `authRoutes`, `app.js`, `schema.prisma`) e os módulos
do cliente que as páginas consomem (`cartStore`, `authStore`, `settingsStore`, `api.js`,
`useFreteProgress`, `useAddToCart`, `AppRouter`, `App.jsx`, `globals.css`). Não rodei nada
(nem lint, nem testes, nem navegador): é análise estática, e os cenários de falha são
deduzidos do código, não observados (G-01).

Convenção da coluna "fase": número = a fase do `docs/refactor-plan.md` que já é dona do
arquivo; "nova" = não cabe em nenhuma fase existente ou exige servidor (Estágio G).

---

## Crítico

| # | arquivo:linha | defeito | cenário de falha | fase sugerida |
|---|---|---|---|---|
| C1 | `admin/AdminProducts/AdminProducts.jsx:222` (+ `:84`) | `api.get('/categories').then((r) => r.data)` guarda o **objeto** `{ categories: [...] }` (é o formato do `categoryController.js:15` desde o commit inicial). O `ProductForm` faz `categories.map(...)` | Admin clica "+ Novo Produto" ou "Editar" → `TypeError: categories.map is not a function` no render. Como o cliente não tem ErrorBoundary, a árvore inteira desmonta e a tela fica branca. **O CRUD de produtos não funciona.** O "teste ativo logado" do plano só abriu a lista, por isso não apareceu. O `categoryService.getAll` já existe e devolve o mesmo objeto; o `ProductListing` lê `.categories` certo | 15 (antecipar como hotfix) |
| C2 | `Account/Account.jsx:47` | `api.put('/auth/password', ...)`: **a rota não existe**. `server/src/routes/authRoutes.js` só tem `register`, `login`, `logout` e `me` | Toda troca de senha em "Minha conta" falha com 404 → "Erro ao alterar senha." (ou a mensagem do 404). A tela anuncia uma função que não existe | 13 + servidor (nova/G) |
| C3 | `Checkout/Checkout.jsx:58-59`, `:80-86` (com `server/.../orderController.js:54`) | O pedido é criado e **o carrinho do servidor é apagado** (`deleteMany` na transação) **antes** de existir pagamento. Se `createPreference`/`createPix` falhar (CPF recusado pelo MP, MP fora do ar, timeout), o `catch` só mostra a mensagem. O `cartStore` local nunca é limpo nesse caminho | 1) Pix com CPF inválido → MP recusa → "Não foi possível gerar o QR Code" → o usuário clica de novo → `createOrder` responde 400 "Carrinho vazio" → a mesma mensagem genérica **para sempre**. O drawer e o resumo continuam mostrando os itens (estado local velho), e um pedido `pending` órfão fica no banco. 2) O mesmo beco sem saída vale para "Tentar Novamente" do Pix expirado (`PaymentPending.jsx:127`) e da falha (`PaymentFailure.jsx:34`): o carrinho já não existe. Falta "retomar pagamento do pedido X", e falta idempotência (G3) | 11 + 12 + G (fluxo de retomada) |
| C4 | `PaymentPending/PaymentPending.jsx:71-77` | A página só funciona com `location.state.pixData`. Só que ela também é a `back_urls.pending` do Checkout Pro (`paymentController.js:48`), e o MP chega por URL com `?payment_id=&status=&external_reference=`, sem state | Quem compra com **boleto**, ou tem o cartão "em análise", volta do MP e lê "Nenhum dado de pagamento encontrado.", sem link nem CTA. Parece falha, e o cliente pode pagar duas vezes. O mesmo acontece ao abrir o link em outra aba | 12 |

## Importante

| # | arquivo:linha | defeito | cenário de falha | fase sugerida |
|---|---|---|---|---|
| I1 | `Checkout/Checkout.jsx:65`, `:87` | `catch {}` descarta `err.response.data.message`. O servidor diz "Carrinho vazio.", "Estoque insuficiente para X" | O item esgotou entre o carrinho e o checkout → o usuário vê "Tente novamente ou escolha outra forma de pagamento", e trocar a forma de pagamento não resolve nada. É a mesma família do G-03 | 11 |
| I2 | `Checkout/Checkout.jsx:93-337` | Nenhuma guarda de carrinho vazio. No F5 em `/checkout`, o `fetchCart` só roda depois do `getMe` (`App.jsx:47`) | Com o carrinho vazio (link direto, ou depois de um pagamento), a página mostra "Subtotal R$ 0,00 / Frete R$ 15 / Total R$ 15", deixa preencher o endereço e só falha no fim. No F5, o resumo pisca R$ 0 antes de carregar | 11 |
| I3 | `ProductDetail/ProductDetail.jsx:86`, `:132` | `Math.floor(price / 12)` arredonda a parcela para **reais inteiros** | R$ 149,90 → "12× de R$ 12,00" (= R$ 144,00). O valor anunciado é falso. A condição comercial (12×) já está no G | 11 |
| I4 | `ProductDetail/ProductDetail.jsx:23-31`, `:19-20` | O efeito por `slug` não zera `error`, não cancela a resposta antiga e não reinicia `selectedSize`/`quantity`. O componente é reaproveitado entre slugs (mesma rota) | Voltar/avançar entre `/produtos/a` (404) e `/produtos/b` → `b` mostra "Produto não encontrado" para sempre. Navegação rápida → a resposta lenta de `a` sobrescreve `b`. A quantidade 5 do produto anterior vai junto | 11 |
| I5 | `ProductDetail/ProductDetail.jsx:34`, `:161-192` | O teto da quantidade é 10 fixo e `product.stock` é ignorado (o campo vem na API) | Produto com estoque 0 mostra "Comprar Agora" ativo. Estoque 3 deixa escolher 10. O servidor recusa e o usuário só descobre pelo toast | 11 |
| I6 | `PaymentPending/PaymentPending.jsx:6`, `:14`, `:20-32` | O contador é 30 min a partir do **mount** e ignora `pixData.expirationDate`, que a API devolve | Um F5 (o state sobrevive no history) reinicia em 30:00 com o QR já vencido no MP. O contrário também acontece: um MP configurado com outra validade expira antes do relógio | 12 |
| I7 | `PaymentPending/PaymentPending.jsx:35-56` | O polling só para em `approved`. Expirado, `rejected` e `cancelled` continuam consultando a cada 5s, para sempre | A aba esquecida aberta bate em `/payments/status` (e no MP) indefinidamente. Pix recusado fica em "Aguardando confirmação..." | 12 |
| I8 | `PaymentSuccess/PaymentSuccess.jsx:39-43`, `:30` | Afirma "PEDIDO CONFIRMADO! … foi aprovado" sem olhar `order.status` nem `collection_status`. O `.catch(() => {})` engole a falha (G-03) | Qualquer URL `/pagamento/sucesso?external_reference=<id>` diz "aprovado", inclusive com o webhook ainda pendente. Sessão expirada → 401 engolido → página sem resumo e sem aviso | 12 |
| I9 | `PaymentFailure/PaymentFailure.jsx:34` | "Tentar Novamente" = `navigate(-1)` | Quem vem do MP, que é navegação externa, volta para a página do MP (às vezes expirada). Em aba nova, o clique não faz nada. Mesmo voltando ao checkout, cai no C3. O `external_reference` da URL é ignorado | 12 |
| I10 | `Login/Login.jsx:102`, `Register/Register.jsx:51`, `:138` | O `?redirect=` se perde entre Login e Cadastro. O Register sempre navega para `/` | Visitante no checkout → guard → `/login?redirect=%2Fcheckout` → "Criar conta" → depois do cadastro cai na Home, com o carrinho vazio de visitante | 13 |
| I11 | `Orders/Orders.jsx:74-133` | Pedido `waiting_payment` não tem como retomar o Pix. A API devolve `pixQrCode`/`pixQrCodeBase64`/`pixExpiration` no `getMyOrders` e a tela ignora | Saiu da tela do QR (o state se perde) → não há como pagar aquele pedido, e o carrinho já foi apagado (C3) | 14 / nova |
| I12 | `admin/AdminOrders/AdminOrders.jsx:45` | `GET /orders/admin/all` sem `limit` nem paginação. O servidor usa `limit = 20` | Só aparecem os 20 pedidos mais recentes. "Todos (20)" e as contagens por status mentem, e os pedidos antigos ficam inalcançáveis | 15 |
| I13 | `admin/AdminOrders/AdminOrders.jsx:115-174` | Sem detalhe do pedido: nem endereço de entrega, nem itens, nem subtotal/frete (o plano só cita subtotal/frete) | O lojista não consegue **despachar**: o `shippingAddress` não aparece em nenhuma tela do painel | 15 (nova linha) |
| I14 | `admin/AdminProducts/AdminProducts.jsx:221` | `?limit=100` cravado, sem paginação | O 101º produto não aparece no painel e não pode ser editado nem desativado | 15 |
| I15 | `Orders.jsx:7-25`, `AdminOrders.jsx:17-34`, `AdminDashboard.jsx:7-24` | Três cópias de `STATUS_LABELS` + `statusClass`, com rótulos divergentes ("Aguardando Pagamento" × "Aguardando" × "Aguardando pagamento" na fonte única). `constants/orderStatus.js` e `ui/StatusBadge` têm **zero consumidores** (G-10) | O mesmo pedido aparece com nomes diferentes no cliente, no dashboard e na lista do admin. Um status novo exige três edições | 14 / 15 |
| I16 | `Checkout/Checkout.css:117-135` × `Orders/Orders.css:120-170` | Colisão **fora da tabela do plano**: `.order-item-row`, `.order-item-name`, `.order-item-qty` definidas nos dois arquivos com regras diferentes. Sem `lazy()`, o CSS de todas as rotas entra no boot, e o `Orders.css` vem depois | O resumo do checkout herda `align-items: center`, `padding: 12px 0`, `font-weight: 600` no nome e perde a borda da última linha | 11 / 14 |
| I17 | `AdminDashboard.css:3,53,71-112`, `AdminOrders.css:3,44-93`, `AdminProducts.css:12-62` | `.admin-page-title`, `.admin-section`, `.admin-table*` e `.mono` triplicadas **e divergentes** (`margin-bottom` 28 / 24 / nenhum; `white-space: nowrap` em 2 de 3) | O `AdminOrders.css` vence em todo o painel: o título do Dashboard perde os 28px e o título dentro do header flex de Produtos ganha 24px de margem, desalinhando com o botão | 14 / 15 |
| I18 | `admin/AdminDashboard/AdminDashboard.jsx:41-49` (+ `orderController.js` `getStats`) | Em erro, os cartões mostram `0` e `R$ 0,00` como se fossem dados. A receita soma só `approved` + `delivered` | API fora → "Receita R$ 0,00" com aparência de real. Marcar um pedido como `shipped` **tira** o valor da receita, que volta no `delivered` | 15 + G (servidor) |

## Menor

| # | arquivo:linha | defeito | cenário de falha | fase sugerida |
|---|---|---|---|---|
| M1 | `Checkout/Checkout.jsx:60-64` | `MODE === 'development'` em vez de `import.meta.env.DEV`. Sem fallback se `initPoint` vier `undefined` | Credencial sem sandbox → `location.href = undefined` → navega para `/checkout/undefined` | 11 |
| M2 | `Checkout/Checkout.jsx:211-224` | Abas sem `role="tablist"`/`tab`/`aria-selected`. Não ficam desabilitadas durante o `loading` | O leitor de tela não anuncia a aba ativa. Trocar de aba com uma requisição em voo e disparar o outro fluxo cria uma segunda tentativa de pedido | 11 |
| M3 | `Checkout/Checkout.jsx:106-184`, `:248-267` | Sem `autoComplete` (`postal-code`, `address-line1`, …) e sem `inputMode="numeric"` em CEP/CPF. CEP e CPF sem máscara nem validação | O autofill do navegador não preenche nada. CPF malformado só falha no MP, depois do pedido criado (alimenta o C3) | 11 |
| M4 | `Checkout.jsx:188,232,269`; `Login.jsx:88`; `Register.jsx:124`; `Account.jsx:124`; `AdminProducts.jsx:192` | Mensagem de erro em `<p>` sem `role="alert"`/`aria-live`, e input sem `aria-invalid`/`aria-describedby` | O leitor de tela não anuncia o erro de validação nem o do servidor | 11 / 13 / 15 |
| M5 | `Checkout/Checkout.jsx:104,115,137,148,159,188,193,232,237,246,257,269,274,287,306,315` | ~16 `style` inline, `var(--accent-green)` (alias legado) e `.btn-primary` legado. `gridColumn: 'span 1'` (`:104`) é no-op | Dívida de tokens e de primitivas (`ui/Button`, `ui/Field` já existem) | 11 |
| M6 | `ProductDetail/ProductDetail.jsx:6` | Dois imports na mesma linha (`…Icons';import './ProductDetail.css';`) | Só formatação. O Prettier por arquivo resolve | 11 |
| M7 | `ProductDetail/ProductDetail.jsx:142-150` | Os botões de tamanho não têm `aria-pressed` nem `radiogroup`. `SIZES` é fixo para qualquer produto (o schema não tem tamanho) | O leitor de tela não sabe qual tamanho está escolhido. Um produto sem tamanho (caneca, bola) oferece PP–GGG | 11 |
| M8 | `ProductDetail/ProductDetail.jsx:29` | Qualquer falha (500, rede) vira "Produto não encontrado." | API fora parece produto inexistente | 11 |
| M9 | `ProductDetail.jsx:100`, `Orders/Orders.jsx:110` | O placeholder sem imagem ainda é o `ShirtIcon` (cabide, H6). Na 10a só o `ProductCard` mudou para `ImagePlaceholderIcon` | O cabide aparece na PDP e no histórico de pedidos | 11 / 14 |
| M10 | `PaymentPending/PaymentPending.jsx:58-66` | Falha do clipboard silenciosa (`// fallback: do nothing`). O `setTimeout` não é limpo no unmount | Em HTTP sem TLS ou com permissão negada, "Copiar" não faz nada e não dá aviso | 12 |
| M11 | `PaymentPending/PaymentPending.jsx:20-32`, `:114-119`, `:74` | O intervalo do contador roda mesmo sem `pixData`. O status não está em `aria-live`. `style` inline com `--text-muted` | Timer inútil de 30 min. A aprovação não é anunciada | 12 |
| M12 | `PaymentSuccess/PaymentSuccess.jsx:64`, `:70-73` | `.success-item-size` não existe no CSS. O resumo mostra só o TOTAL, sem subtotal/frete | Tamanho sem estilo. O frete cobrado fica invisível (a mesma dívida da Fase 14, só que nesta tela) | 12 |
| M13 | `PaymentFailure/PaymentFailure.jsx:39` | Monta `wa.me/${whatsapp}` sem checar se há número | Com o WhatsApp apagado no painel (se o servidor aceitar vazio), vira link quebrado `wa.me/?text=` | 12 |
| M14 | `Login/Login.jsx:13`, `:39` | `redirect` usado sem checar que começa com `/` (e não `//`) | `?redirect=//outro.host` → `pushState` lança `SecurityError` **depois** do login bem-sucedido → o `catch` mostra "E-mail ou senha incorretos." com o usuário já logado | 13 |
| M15 | `Login.jsx`, `Register.jsx` | Usuário já autenticado vê o formulário. `error` genérico marca os dois campos (`Login.jsx:66,80`) | Logar de novo por cima da sessão. "Preencha todos os campos" pinta de vermelho o campo que já está preenchido | 13 |
| M16 | `Account/Account.jsx:4`, `:47`, `:116` | Chama `api` direto, sem passar pelo `authService`. O campo de erro é marcado por **comparação de string** da mensagem | Trocar o texto da mensagem desliga o destaque do campo em silêncio | 13 |
| M17 | `Orders/Orders.jsx:93` | "N itens" conta linhas, não unidades | 1 camisa × 3 aparece como "1 item" | 14 |
| M18 | `Orders.jsx:45-52`, `AdminOrders.jsx:68-75`, `AdminDashboard.jsx:52-55` | `formatDate` em três cópias, uma delas com outro formato | Inconsistência e duplicação | 14 / 15 |
| M19 | `AdminProducts.jsx:340`; `AdminOrders.jsx:136` | Badge cru (`best_seller`) e `paymentMethod` cru (`pix`) na tabela, embora `BADGE_OPTIONS` tenha os rótulos | O admin lê o identificador interno | 15 |
| M20 | `AdminProducts.jsx:276,282,294`; `AdminOrders.jsx:62` | `window.confirm` / `alert()` nativos | Bloqueia a aba, sem estilo e sem a mensagem do servidor | 15 |
| M21 | `AdminProducts.jsx:305`, `:361`, `:369` | Glifo `+` em "+ Novo Produto" e `'...'` como loading. **Fora da tabela de glifos do plano** (que só cita o `✕` da `:392`) | A regra de ícone MUI fica furada | 15 |
| M22 | `AdminProducts.jsx:390` | Clique no overlay fecha o modal e descarta o formulário sem confirmar | Um clique fora apaga o produto que estava sendo digitado | 15 |
| M23 | `AdminOrders.jsx:147-159` | `<select>` de status sem rótulo acessível. Muda na hora, sem confirmação | Leitor de tela: "combobox" sem nome. Um clique errado marca como "Aprovado" um pedido não pago | 15 |
| M24 | `admin/AdminLayout.jsx:28` | `brandPrefix[0] + brandSuffix[0]` sem tratar parte vazia | Logo de uma parte só → sidebar colapsada mostra "Lundefined" (depende do que o validador do servidor aceita) | 14 |
| M25 | `admin/AdminSettings/AdminSettings.jsx:146`, `:239` | `endsAtPassed` calculado só no render (não vira sozinho com o tempo). A dica copia o texto do ExitPopup ("Espera! …") | O aviso de data vencida não aparece se a data passar com a tela aberta. Mudar a copy do popup deixa a dica mentindo | nova |
| M26 | `ProductListing/ProductListing.jsx:118`, `:132` | "Nenhum produto encontrado nesta categoria" também para "Todos" e para `?page=99`. A paginação renderiza todos os números, sem reticências | Mensagem errada fora do intervalo. Com 40 páginas, a barra de paginação estoura | nova |
| M27 | Hex/rgba cravados fora do plano: `Account.css:67,93`; `Login.css:31-32`; `Checkout.css:94`; `PaymentPending.css:73,112,129`; `PaymentFailure.css:19-33`; `PaymentSuccess.css:19`; `ProductDetail.css:28,58`; `Orders.css:135`; `AdminOrders.css:39,85`; `AdminProducts.css:60,82-98`; `AdminProducts.jsx:346` (`#ef4444`) | `rgba(0,255,135,…)` cravado é o accent antigo: não acompanha `--brand-accent` se o lojista mudar o tema (G7) | Tema trocado → bordas e fundos continuam verdes | 11–15 por arquivo / 16 confere |
| M28 | Classes sem prefixo de bloco **fora da tabela de colisões**: `.payment-tab(s)` (`Checkout.css:63-100`); `.size-selector`, `.size-btn`, `.qty-display`, `.active` (`ProductDetail.css:132-211`); `.stat-card*`, `.stat-icon/-value/-label` (`AdminDashboard.css:11-49`); `.filter-tab`, `.status-select` (`AdminOrders.css:18-99`); `.action-btn*`, `.product-form*`, `.product-actions`, `.form-checkbox-label` (`AdminProducts.css:64-145`); `.empty-orders` (`Orders.css:181`); `.mono` ×3 | Hoje só `.mono` colide de fato (três cópias), mas cada uma é colisão esperando acontecer: `.product-form` está a uma letra do `.product-grid` do `ProductGrid.css` | Convenção do plano violada | 11 / 14 / 15 |
| M29 | Uso dos aliases legados (`--text-muted` 60×, `--font-condensed` 60×, `--accent-green` 47×, `--border` 41×, `--bg-card` 18×, `--bg-dark` 7×) em quase todo CSS de página | Existem no `globals.css`, então nada quebra, mas a Fase 16 não consegue apagar os aliases enquanto estas páginas os usarem | Dívida que trava a Fase 16 | 11–15 |

## Código morto

| # | arquivo:linha | defeito | cenário de falha | fase sugerida |
|---|---|---|---|---|
| D1 | `ProductDetail/ProductDetail.css:81-84` | `.star { color: #ffc800 }`: nenhum JSX usa | Regra morta com hex (G-08) | 11 |
| D2 | `constants/orderStatus.js`, `components/ui/StatusBadge/` | Fonte única e primitiva com **zero consumidores**. As páginas mantêm as próprias cópias (ver I15) | G-10: a primitiva existe e o padrão antigo se espalha | 14 / 15 |
| D3 | `Orders.jsx:36`, `AdminOrders.jsx:47` | `Array.isArray(data) ? data : …`: a API sempre devolve `{ orders }` | Ramo defensivo que nunca roda e esconde o contrato real | 14 / 15 |
| D4 | `ProductDetail.jsx:28`; `AdminProducts.jsx:261,265,292` | `data.product ?? data`: a API sempre devolve `{ product }` | Idem. No `:292`, o fallback `{ ...p, active: true }` também nunca roda | 11 / 15 |
| D5 | `Orders/Orders.jsx:125-129` | "Detalhes dos itens indisponíveis." O `getMyOrders` sempre inclui `items`, e pedido sem item não existe (o `createOrder` recusa carrinho vazio) | Ramo inalcançável | 14 |
| D6 | `PaymentPending/PaymentPending.jsx:44` | `setStatus('approved')` seguido de `navigate(..., { replace })` na mesma tick: o estado `approved` nunca renderiza, e o comentário da `:15` anuncia um estado sem tela | Estado fantasma | 12 |
| D7 | `Checkout/Checkout.jsx:104` | `style={{ gridColumn: 'span 1' }}` é o padrão do grid | No-op | 11 |

---

## Itens do plano confirmados (fases 11–15) — ainda existem

| Item do plano | Linha citada no plano | Linha atual | Status |
|---|---|---|---|
| B2 `navigate(path, { search })` não existe no RR6 | `PaymentPending.jsx:45` | `:45-48` | ✅ existe. O fluxo Pix aprovado chega no sucesso **sem** `external_reference` → mensagem genérica, sem resumo |
| Glifo `←` | `Checkout.jsx:214` | `:207` | existe (linha deslocou) |
| Glifos `←`, `−` | `ProductDetail.jsx:88,103,175` | `:76` (`←`, tela de erro), `:91` (`←`), `:163` (`−`); também `+` em texto na `:171` | existe (linhas deslocaram) |
| Glifos `✓ ✕ 💬 📋 ⏰` | `PaymentSuccess:37`, `PaymentFailure:15,42`, `PaymentPending:101,123` | `PaymentSuccess:37`, `PaymentFailure:17,44`, `PaymentPending:101,123` | existe |
| `▲ / ▼` | `Orders.jsx:97` | `:97` | existe |
| `✕` | `AdminProducts.jsx:392` | `:392` | existe |
| "(47 avaliações)" cravado | `ProductDetail.jsx:118` | `:118`; e as 5 estrelas cheias fixas com `#FFD700` na `:115-117` ignoram `product.rating`/`reviewCount`, que vêm na API | existe |
| `ui/Rating` não adotado na PDP | — | `ProductDetail.jsx:114-119` | existe |
| `.badge` duplicado | `Orders.css:74`, `AdminOrders.css:100`, `AdminProducts.css:148`, `AdminDashboard.css:114` | `:74`, `:100`, `:147`, `:114` | existe (AdminProducts deslocou 1 linha) |
| `.form-label` duplicado | `Login.css:68`, `Register.css:50` | `:68`, `:50` | existe |
| `.qty-btn` | `CartItem.css`, `ProductDetail.css` | `CartItem.css:85` (com `:first-child`/`:last-child`, o risco do G-08), `ProductDetail.css:177` | existe |
| jsx-a11y `label` sem `htmlFor` | Checkout 9, AdminProducts 8, Account 3 | Checkout `:105,116,127,138,149,160,171,247,258`; AdminProducts `:63,75,91,106,120,133,147,158`; Account `:86,99,112` | existe (contagens batem com o `eslint.config.js:55`) |
| `<div onClick>` sem teclado | AdminProducts | `:390` | existe |
| `role="button"` sem `tabIndex`/tecla | Orders 2 | `Orders.jsx:76-81` | existe |
| Spinner com `style` inline | `Orders:60`, `AdminOrders:110`, `AdminDashboard:80`, `AdminProducts:313` | `:60-61`, `:109-110`, `:79-80`, `:312-313`; também `AdminOrders:161`, `Checkout:239,276`, `PaymentSuccess:52` | existe, e há mais ocorrências que a lista |
| `.modal-overlay` / `.modal-box` com um consumidor | `AdminProducts.jsx:390` | `:390-391` | existe |
| Pedidos sem subtotal/frete separados | `Orders.jsx`, `AdminOrders.jsx` | `Orders.jsx:95`, `AdminOrders.jsx:133` (e também `PaymentSuccess.jsx:70-73`, ver M12) | existe |
| AdminLayout: aliases legados, `#ff3b3b`, `border-left: 3px` no ativo | `AdminLayout.{jsx,css}` | `AdminLayout.css:100` (`#ff3b3b`), `:73` (`border-left`), aliases em todo o arquivo | existe |
| "12× sem juros" cravado | PDP (G) | `ProductDetail.jsx:132`, agravado pela conta errada (I3) | existe |

## Itens do plano já resolvidos ou desatualizados

1. **`Checkout.jsx:10-11` (`SHIPPING_THRESHOLD`/`SHIPPING_COST`), tabela "Valores cravados", Fase 11: resolvido na S5.** O Checkout usa `useFreteProgress` (`:25`). A linha da tabela continua aberta e deve ser riscada.
2. **`PaymentFailure.jsx:4` (`WHATSAPP_NUMBER`), Fase 12: resolvido na S5.** Agora vem do `settingsStore` (`:7`). Riscar. (Pela própria S5, o `Footer.jsx:50` e o `<svg>` do `Footer.jsx:55` também já estão resolvidos, fora do escopo de páginas.)
3. **Tabela "Valores cravados fora do storeConfig":** o título e a frase "`storeConfig.contact.whatsapp` … já existem" estão desatualizados. O `storeConfig.js` foi deletado na S5; a fonte agora é o `settingsStore`. A seção "Convenções" (linha 23) também ainda chama o `config/storeConfig.js` de fonte única.
4. **"A aparência do badge depende da ordem de navegação" (seção de colisões): impreciso.** Nenhuma rota usa `lazy()` (o próprio plano registra isso na 8a), então todo o CSS de página entra no bundle no boot, na ordem de import do `AppRouter`. O vencedor é **fixo**: o `AdminOrders.css` ganha o `.badge` e o `Orders.css` ganha `.order-item-*` sobre o Checkout (I16). O efeito é o mesmo, mas a causa descrita está errada, e vai virar verdade se a Fase 16 introduzir `lazy()`.
5. **Linhas deslocadas:** as tabelas de glifos e colisões citam linhas antigas (ver tabela acima): Checkout 214 → 207; ProductDetail 88/103/175 → 76/91/163; PaymentFailure 15/42 → 17/44; `AdminProducts.css` 148 → 147.
6. **Fase 17 apaga `RouteTransition.*` "como arquivo morto", mas ele não está morto:** `App.jsx:12` importa e `App.jsx:58` monta `<RouteTransition />`. A deleção precisa tocar o `App.jsx`, ou a fase precisa decidir se a barra de progresso fica.
7. **"Testes ativos logado … admin (dashboard, produtos, pedidos)" sem erro:** não cobriu o modal de produto, que quebra (C1). A afirmação vale para a listagem, não para o CRUD.
8. **Tabela de glifos incompleta:** faltam `AdminProducts.jsx:305` (`+`), `ProductDetail.jsx:76` (`←` na tela de erro) e `ProductDetail.jsx:171` (`+`).
9. **Tabela de colisões incompleta:** faltam `.order-item-*` Checkout × Orders (I16), `.admin-page-title`/`.admin-section`/`.admin-table*`/`.mono` triplicadas e divergentes (I17), além das classes sem prefixo do M28.
10. **H1 "Sem guard de auth na PDP": resolvido.** A PDP usa `useAddToCart` (`ProductDetail.jsx:14`), que checa login.
