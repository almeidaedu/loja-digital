# Gotchas

Padrões de erro já cometidos neste projeto, convertidos em regra. Ler no início
da sessão.

## G-01 — Não confiar num diagnóstico que não reproduz o sintoma relatado

**O que aconteceu:** diagnostiquei "Adicionar ao Carrinho" como bug do catálogo
(`onAddToCart` não passado em `ProductListing`) e como falta de login. O usuário
corrigiu: falha **logado também**, e o **botão do carrinho no header** também não
abre o drawer. O segundo sintoma é puro estado de cliente — nenhuma das minhas
causas o explicava.

**Regra:** antes de fechar um diagnóstico, conferir se a causa proposta explica
**todos** os sintomas relatados. Se sobra sintoma, o diagnóstico está incompleto —
dizer isso em vez de entregar a parte que fecha. Análise estática de agente
ranqueia hipóteses; ela não observa o sistema rodando.

## G-02 — Pedir o dado bruto antes da terceira hipótese

**O que aconteceu:** gastei três passadas de leitura de arquivo procurando um
bloqueador global de clique (RouteTransition, ExitPopup, nav-pill, z-index) sem
achar nada.

**Regra:** duas passadas estáticas sem resultado = parar e pedir console +
aba Network. Desde 2026-12-05 o agente roda node/npm e o e2e headless
(Playwright), então primeiro reproduzir lá. O que o headless não reproduz
(extensão, cache, estado da conta do usuário) continua sendo pedido, não deduzido.

## G-03 — `catch` que engole erro produz sucesso falso

**O que aconteceu:** `cartStore.fetchCart` tinha `catch {}` vazio. Como `addItem`
dependia dele para ver o resultado, um `GET /cart` falho resolvia normalmente e a
UI mostrava toast de sucesso com carrinho vazio.

**Regra:** `catch` vazio só é aceitável quando a falha é esperada e irrelevante —
e aí leva comentário dizendo por quê. Se outro fluxo lê o resultado daquela
chamada, o erro tem que chegar até ele.

## G-04 — Prop opcional com bail silencioso esconde fiação faltando

**O que aconteceu:** `ProductCard.jsx:52` faz `if (!onAddToCart) return;`. Com
`ProductListing` esquecendo de passar o prop, o botão ficou morto desde o commit
inicial — sem erro, sem log, sem mudança visual.

**Regra:** handler que é a razão de existir do componente não é opcional. Ou
falha alto, ou o componente busca a dependência sozinho.

## G-05 — Medição do motion é `layoutScroll`, não `layoutRoot`

**O que aconteceu:** troquei a pill do header de medição manual para `layoutId`
(Fase 6). Saindo de uma seção rolada para `/produtos`, a pill entrava deslizando
de baixo. Errei **duas** correções antes de acertar: `layoutRoot` sozinho, depois
`layout layoutRoot`. Nenhuma mudou o sintoma em nada.

**Causa real** (`motion-dom/dist/es/projection/node/`):

- `HTMLProjectionNode.mjs:24` — `checkIsScrollRoot: (instance) =>
  getComputedStyle(instance).position === "fixed"`. O motion **entende**
  `position: fixed`.
- `create-projection-node.mjs:656` — `measurePageBox()` mede em coordenadas de
  viewport e, se `!wasInScrollRoot`, **soma o `scrollY` da página** para converter
  em coordenadas de documento.
- `create-projection-node.mjs:597` — `updateScroll()` só roda com
  `Boolean(this.options.layoutScroll && this.instance)`. Sem `layoutScroll`, o
  ancestral `fixed` **nunca é testado** como scroll root.

Resultado: a pill era medida com o `scrollY` somado. Ao trocar de rota a altura do
documento muda, o browser clampa o `scrollY` entre o snapshot e a nova medição, e
esse delta vira o deslocamento vertical. Do topo o delta é zero — por isso o teste
inicial passou.

**Onde meu modelo estava errado:** tratei `layoutRoot` como "define o espaço de
coordenadas da medição". Não define. `layoutRoot` governa **projeção relativa
entre nós que animam**; o espaço de coordenadas é decidido em `measurePageBox`,
por scroll root. São dois subsistemas, e eu confundi os dois duas vezes seguidas.

**Regra:** container `position: fixed` (ou `sticky`) com layout animation dentro
leva **`layoutScroll`**. Não precisa de `layout` junto — `willUpdate` (`:423-434`)
chama `updateScroll("snapshot")` em todo o `path`, com ou sem `layout`. E teste de
animação ligada a rota tem que sair de scroll ≠ 0.

**Regra de processo:** correção de API que não muda o sintoma **em nada** não é
"quase lá", é modelo errado. Segunda tentativa já vai na fonte em `node_modules`,
não na segunda variação da mesma ideia.

## G-06 — Trava por tempo não distingue scroll programático de scroll do usuário

**O que aconteceu, parte 1:** estando em `/produtos` e clicando "FAQ", a pill
viajava por Início → Categorias → Avaliações → FAQ.
`scrollIntoView({ behavior: 'smooth' })` emite dezenas de eventos no caminho, o
spy reescreve o hash em cada um, e a pill segue a URL. A animação estava certa; o
estado é que estava sendo pilotado pelo spy.

**Parte 2 — a correção virou bug pior:** travei o spy e **renovei a trava a cada
evento de scroll** (debounce de 150ms). Só que evento de roda do mouse é idêntico
a evento de scroll suave. Rolando com o mouse, os eventos chegam a ~16ms e renovam
a trava indefinidamente: o spy congelava exatamente enquanto o usuário rolava. Eu
troquei um bug visível por um pior, e só apareceu porque o usuário testou de novo.

**Correção:** a trava guarda o **alvo** do clique e dura até chegar nele
(`getActiveSection() === target`), com `wheel`/`touchstart` cancelando na hora e
timeout de 1200ms como rede. Condição de saída baseada em estado, não em silêncio
de eventos.

**Regra:** spy de scroll e scroll programático são dois donos do mesmo estado. A
trava entre eles precisa de condição de saída **observável** (cheguei no alvo) ou
de sinal que só o usuário produz (`wheel`, `touchstart`). Nunca "parou de chegar
evento" — o usuário produz os mesmos eventos. E ao suprimir eventos de um
listener, perguntar sempre: *quem mais depende deste listener?*

## G-07 — Logout dentro de rota protegida: corrida que não se ganha por ordem

**O que aconteceu:** no painel admin o "Sair" fazia logout e, ao logar de novo, o
usuário voltava direto para o painel — sem saída.

**Tentativa errada:** `navigate('/', { replace: true })` **antes** de
`clearUser()`, achando que era só ordem de chamada. Não mudou nada, e o usuário
reportou o mesmo sintoma. Ordem de *chamada* não é ordem de *render*.

**Causa real, das duas fontes:**

- zustand v5 assina por `React.useSyncExternalStore`
  (`node_modules/zustand/esm/react.mjs`). Update de store externa é **síncrono
  por contrato** — o React não pode adiá-lo, senão haveria tearing.
- `navigate()` com `v7_startTransition` (ligado no `App.jsx`) vira
  `startTransitionImpl(() => setStateImpl(newState))`
  (`react-router-dom/dist/index.js:640`) — lane **adiável**.

Então existe **sempre** um render com `isAuthenticated: false` ainda na rota
antiga, não importa a ordem das chamadas: o guard vê o usuário deslogado em
`/admin`, manda para `/login?redirect=%2Fadmin`, e essa navegação atropela a
transição pendente. O login seguinte honra o `redirect` e desfaz o logout.

**Correção:** um dono só — `authStore.logout()` — que faz `window.location.assign('/')`.
Navegação dura não tem render intermediário para o guard observar, e de quebra
nada do usuário anterior sobrevive em memória.

**Regra:** quando dois estados que decidem a mesma navegação vivem em sistemas
com **prioridades de atualização diferentes** (store externa vs. transição do
React), não existe ordenação que sincronize os dois. Ou se elimina o render
intermediário (navegação dura), ou se ensina o guard a reconhecer a situação.
Reordenar chamadas é tratar sintoma. E: duas cópias do mesmo fluxo (`Header` e
`AdminLayout` implementavam logout cada um do seu jeito) são duas cópias do
mesmo bug.

## G-08 — Seletor estrutural em CSS quebra em silêncio quando o JSX muda

**O que aconteceu (B3):** `.admin-nav-item span:last-child { display: none }`
existia para esconder o label na sidebar colapsada. Mas o JSX renderizava o label
como texto solto e o ícone dentro de um `<span>` — então `span:last-child` era o
**ícone**. No mobile a sidebar de 60px mostrava a palavra espremida e nenhum
ícone, que é o inverso exato da intenção. Junto vivia
`.admin-logout-btn span:last-child`, regra morta: aquele botão não tinha span
nenhum.

**Regra:** CSS que depende da **posição** de um elemento (`:last-child`,
`:nth-child`, `+`, `>`) é um acoplamento invisível com a árvore do JSX — não
falha, acerta o alvo errado e o diagnostics não vê nada. Dar classe ao que se
quer estilizar. E ao tocar um CSS, conferir se cada seletor ainda casa com algo:
regra morta não dá erro, só ocupa espaço e mente sobre a intenção.

## G-09 — `mcp__client__problems` trava; o gate é o ESLint

**O que aconteceu:** duas vezes na mesma sessão a chamada de diagnostics do VS
Code ficou pendurada e voltou como "interrupted", com o usuário tendo que
perguntar por que eu estava parado. As duas vezes o lint e os testes **já tinham
rodado e passado** — a verificação estava completa, faltava só a confirmação
redundante.

**Regra:** desde a T1 o projeto tem `eslint .` e `vitest run`, que são o gate de
verdade e rodam no terminal. Diagnostics do editor viraram opcional: usar no
máximo uma vez, e ao primeiro travamento abandonar a ferramenta pelo resto da
sessão em vez de tentar de novo. Ferramenta que pendura não é lentidão, é
ausência de resultado — não vale um segundo tiro.

## G-10 — Primitiva construída e nunca consumida

**O que aconteceu (Fase 7b):** o `ui/Modal` foi escrito na Fase 3 — portal,
scrim, trava de scroll, foco preso, Escape, animação de saída — e ficou **quatro
fases sem um único import**. Enquanto isso o `ExitPopup` seguia com um diálogo
à mão que não tinha nada disso, e o `AdminProducts` ainda segue. As classes
`.modal-overlay` / `.modal-box` do `globals.css` continuaram vivas ao lado das
`.modal-scrim` / `.modal-panel` da primitiva: duas implementações do mesmo
componente no mesmo projeto.

**Regra:** primitiva sem consumidor não é fundação, é código morto com boa
intenção — e enquanto ela não é adotada, o padrão antigo se espalha. Ao criar
uma, migrar **na mesma fase** pelo menos um call site real; e ao migrar o
último, deletar o CSS legado no mesmo commit. Um `grep` por `from '.*ui/X'` que
volta vazio é um alarme, não um detalhe.

## G-11 — Toggle que quebra outra parte da tela não pode sair "com dívida anotada"

**O que aconteceu (8b → H4):** a 8b fez o `seedTestimonials: false` esconder a
seção de depoimentos. Eu sabia que o link "Avaliações" do Header ia apontar para
uma âncora inexistente e **registrei isso como dívida da Fase 16**. O usuário
desligou o flag no primeiro teste e caiu exatamente no bug: o clique virava um
redirecionamento mudo para a Home.

**Regra:** quem cria ou ativa um flag é dono de **todos** os consumidores dele na
mesma entrega. Antes de fechar, `grep` pelo id/âncora/rota que o flag faz sumir e
corrigir quem aponta para lá. Dívida anotada serve para limpeza, não para um
caminho do usuário que já está quebrado.

## G-12 — Teste não pode depender do valor que está no `storeConfig`

**O que aconteceu (H4):** os testes do `Testimonials` passaram na 8b e quebraram
logo depois, sem mudança de código: o usuário tinha posto `stats` e
`seedTestimonials: false` no `storeConfig` para testar no navegador, e os testes
supunham os valores padrão.

**Regra:** o `storeConfig` é do lojista, e num template revendável cada cliente o
muda. Teste que depende de um valor do config fixa esse valor (`beforeEach` com
`Object.assign` + restauração, ou `vi.mock` quando o módulo lê no import). Teste
que só precisa refletir o valor lê do config (`discount`, `freeThreshold`) em vez
de cravar o número.

## G-13 — Inserir "antes de X" com replace apaga o X

**O que aconteceu (H6 → H7):** para inserir a seção H6 antes do título "## Fase 9a"
do plano, troquei a âncora pelo texto novo e esqueci de recolocar a âncora no fim.
O título da 9a sumiu, foi commitado assim, e só apareceu quando a próxima inserção
usou a mesma âncora e não a achou.

**Regra:** inserção por replace é sempre `replace(anchor, novo + anchor)` (ou
`anchor + novo` para "depois de"). Depois de editar documento por script, conferir
os títulos com `grep -n "^## "` — é um comando, e mostra na hora o que sumiu.

## G-14 — Import estático no `setup.js` anula o `vi.mock` dos testes

**O que aconteceu (S4):** para todo teste começar com configurações válidas, o
`test/setup.js` passou a importar o fixture de settings no topo. O fixture puxa
store → service → `api.js` → `authStore` → `authService`. O setup roda **antes**
de cada arquivo de teste, então essa cadeia entrou no cache de módulos antes dos
`vi.mock` do arquivo: o `authStore.test` e o `settingsStore.test` passaram a usar
os services reais (404 de rede no jsdom), sem nenhum aviso de mock ignorado.

**Regra:** o `setup.js` não importa no topo nada que alcance services ou stores.
O que precisa deles vai em `import()` dinâmico dentro do hook (`beforeEach`), que
roda depois de o arquivo de teste registrar os mocks. Teste que de repente faz
request de verdade é o sintoma.

## G-15 — `>>` num arquivo sem quebra de linha final gruda na última linha

**O que aconteceu:** acrescentei `e2e/results/` ao `.gitignore` com `cat >> .gitignore`.
O arquivo terminava em `*-lock.json` sem `\n`, e a linha virou
`*-lock.jsone2e/results/`. Os dois `package-lock.json` deixaram de ser ignorados.
Só apareceu porque o `git status` listou arquivos que não deviam estar lá.

**Regra:** antes de acrescentar a um arquivo pelo shell, conferir o último byte
(`tail -c 1 arquivo | od -c`) ou começar o texto acrescentado com `\n`. Depois de
mexer em `.gitignore`, rodar `git status` e conferir que nada novo apareceu.
