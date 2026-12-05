# Overrides operacionais do projeto

Este arquivo vence o `rules/operational-guardrails.mdc` do plugin psters-ai-workflow.
Acima dele só a instrução do usuário no chat e o `.claude/CLAUDE.md`.

## Stack real (o plugin assume outra)

O plugin foi escrito para NestJS + Angular + TypeORM + AWS Lambda. Este projeto é:

| Camada | Tecnologia |
|---|---|
| Frontend | React 18 + Vite 5 + Zustand 5 + react-router 6, JSX (sem TypeScript) |
| UI | CSS próprio com tokens em `client/src/styles/globals.css`, ícones MUI, `motion/react` |
| Backend | Node.js + Express 4, CommonJS JavaScript |
| Banco | PostgreSQL via Prisma 5 (`server/prisma/`) |
| Pagamento | Mercado Pago (Checkout Pro + Pix + webhook com HMAC) |
| Futuro | `sdk/` em TypeScript strict (roadmap de estudo em `roadmap/`) |

Consequências para os comandos e agentes do plugin:

- Não existe Lambda, CDK, Cognito, API Gateway nem ECS. Ignorar `lambda-*`,
  `deploy-lambda`, `pwf-aws-lambda-deploy`, `docs/lambdas/` e qualquer sugestão de AWS.
- Onde o plugin diz NestJS, ler Express; Angular, ler React; TypeORM, ler Prisma.
  Os agentes `nestjs-reviewer` e `angular-reviewer` não se aplicam; para revisão de
  código use `kieran-typescript-reviewer` (vale para JS), `security-sentinel`,
  `performance-oracle`, `julik-frontend-races-reviewer` (ler RxJS como effects/Zustand),
  `architecture-strategist` e `code-simplicity-reviewer`.
- `docs/modules/` documenta os domínios do `server/` (auth, cart, orders, payments,
  products, categories, settings). `docs/features/` documenta as áreas do `client/`.

## Skills do projeto (`.claude/skills/`)

- `apple-design` é a referência de design e motion da loja. As `§` citadas nos planos
  apontam para as seções dela. Qualquer trabalho de UI carrega a skill antes de começar.
- Agentes de UX e design do plugin (`ux-consistency-reviewer` no brainstorm,
  `design-iterator`, `design-implementation-reviewer`) recebem no prompt o caminho
  `.claude/skills/apple-design/SKILL.md` e as regras de UI abaixo como critério.
- Não há Figma no projeto: `figma-design-sync` não se aplica. A fonte de verdade
  visual é o navegador em `localhost:5173` comparado com a skill.

## Migrations (substitui a disciplina TypeORM)

1. Editar `server/prisma/schema.prisma`.
2. Gerar com `npx prisma migrate dev --create-only --name <nome>` e **ler o SQL gerado**
   antes de aplicar. Coluna nova `NOT NULL` em tabela com dados exige o padrão
   anulável → backfill → `NOT NULL` editado à mão (precedente: migration
   `20261029022419_store_settings_and_order_shipping`).
3. No banco de teste (`loja_test`) o agente aplica e reseta à vontade. No banco de
   desenvolvimento, o agente mostra o SQL ao usuário e aplica depois do ok, porque
   migration com conversão de dados não se desfaz com `git restore`.
4. `server/src/db/migrations/*.sql` + `migrate.js` são o sistema antigo, anterior ao
   Prisma. Não criar migration nova ali.

## Rodar comandos

- `node`/`npm` vêm do `fnm` (versão 22.15.0) e não estão no PATH do shell do agente.
  Prefixar todo comando com
  `export PATH="/c/Users/eduar/AppData/Roaming/fnm/node-versions/v22.15.0/installation:$PATH"`.
- Com isso o agente roda tudo sozinho: `npm install`, scripts, `npx prisma`, servidor
  (`npm run dev` em `server/`, porta 3001) e cliente (`npm run dev` em `client/`, porta
  5173), em background quando precisar ficar no ar. Sempre parar o que subiu ao
  terminar.
- Dependência nova entra com `npm install <pacote>` no pacote certo (`client/` ou
  `server/`), nunca na raiz (o `node_modules/` órfão da raiz veio disso).
- Sem lockfile commitado (`*-lock.json` no `.gitignore`), logo sem `npm ci`.

## Verificação antes de dizer "pronto"

O formato de evidência do plugin vale (`Command / Result / Evidence / Limitation`).
Os comandos deste projeto, em `client/`:

| Checagem | Comando |
|---|---|
| Lint | `./node_modules/.bin/eslint .` (0 erros; warnings só os do ratchet de a11y) |
| Testes | `./node_modules/.bin/vitest run` |
| Build | `./node_modules/.bin/vite build` |
| Diagnostics | `mcp__client__problems` / diagnostics do VS Code |

- **Não há type-checker** (decisão registrada no plano de refactor). Dizer isso, não
  fingir que houve checagem de tipos.
- **`server/`:** `npm test` (Vitest + supertest contra o banco `loja_test`, nunca o de
  desenvolvimento: o config aborta se as URLs forem iguais). O app é CommonJS, então
  os testes o carregam por `createRequire` e mockam o SDK do Mercado Pago com
  `vi.spyOn` no protótipo. `vi.mock` não intercepta `require`.
- **Ponta a ponta:** `npx playwright test` em `e2e/`. Sobe servidor (3101, banco
  `loja_test` resetado e populado pelo seed) e cliente (5174) próprios, sem tocar nas
  portas 3001/5173 nem no banco de desenvolvimento. Screenshots em `e2e/results/`
  (ver com o Read). Fluxo quebrado conhecido fica como `test.fixme` com o código da
  auditoria até a fase que o conserta.
- Mudança visível: passeio pelas telas alteradas em `localhost:5173`, na frente do
  usuário (servidor e cliente que ele mesmo sobe), ou dizer exatamente o que não deu
  para conferir.
  - Script Playwright em modo visível (`headless: false`, `slowMo`), no scratchpad,
    com `@playwright/test` carregado do `e2e/` via `createRequire`.
  - Painel: login com a conta do usuário. Se ele passar a senha local no chat, ela
    entra no script só por variável de ambiente (nunca em arquivo, doc ou memória) e
    vale só para aquela sessão. Sem senha, a janela abre em `/login` e espera o
    usuário entrar. No painel o agente só olha: não altera dados do usuário.
  - Fluxo de cliente: cliente de teste criado pela tela (`teste-claude-*@exemplo.dev`),
    apagado do banco de desenvolvimento ao fim, a não ser que sirva para um teste
    entre fases. Pedido no banco de desenvolvimento só se o teste precisar.
- O plugin diz "No tests" no `/pwf-work-plan`. **Aqui vale o contrário:** toda fase
  que muda comportamento traz os seus testes de regressão (prática desde a T2).

## Disciplina de fases (vence o plugin)

- Sem limite de arquivos por fase (a regra antiga de 5 foi revogada em 2026-12-05).
  A fase é cortada pelo objetivo, não pela contagem. Fase concluída → verificação →
  **aprovação explícita do usuário** antes da próxima.
- Arquivo com mais de 300 linhas: commit de limpeza (código morto) antes do refactor.
- Plano escrito pelo usuário é seguido à risca; problema encontrado é sinalizado, não
  improvisado.
- Correção do usuário vira entrada nova no `gotchas.md` da raiz.

## Regras de código do projeto

- Ícone de interface (botões, menus, status) continua MUI, importado de
  `client/src/components/ui/Icons.jsx`, pela consistência do conjunto. Nunca emoji ou
  glifo solto como ícone.
- **SVG desenhado pelo agente é permitido desde 2026-12-05** (favicon, ilustrações,
  logo, placeholders), com uma condição: **nenhum SVG entra no código sem o usuário
  ver e aprovar.** As opções vão numa página de revisão renderizada (artifact de
  design), lado a lado e nos tamanhos reais de uso. Só a opção escolhida entra no
  repositório. Sem marca de terceiro desenhada (precedente: o "CBF" do Hero, 9a).
- Classe CSS sem prefixo só é definida no `globals.css`; classe de componente usa o
  prefixo do bloco (`.header-`, `.cart-`, `.admin-`...). Cor só por token.
- Motion: spring para gesto/entrada/saída, CSS transition só para hover/press, animar
  só `transform`/`opacity`, todo componente animado chama `useReducedMotion()`.
  Referência de design: `.claude/skills/apple-design/SKILL.md`.
- Configuração da loja (marca, frete, contato, promo) vem do banco via
  `settingsStore`; nada de valor de cliente cravado no código. O projeto é um
  template revendido a vários lojistas.
- Dinheiro: o Prisma devolve `Decimal` como string. Converter antes de comparar e
  somar em centavos inteiros.

## Commits

- Mensagens em português, estilo do histórico: `feat: ...`, `fix: ...`, `docs: ...`,
  várias mudanças unidas por `&`, número da fase no fim (`(Fase 10a)`).
- Não há tickets; o identificador é a fase ou o item do plano (B1, G9, H7).
- Commit e push só quando o usuário pedir.
