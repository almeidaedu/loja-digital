# Documentação da Loja Digital

Template de e-commerce revendável (React + Express + Prisma + Mercado Pago).
Fluxo de trabalho: plugin psters-ai-workflow, adaptado por
[workflow/operational-overrides.md](workflow/operational-overrides.md). Leia esse arquivo
antes de qualquer comando `/pwf-*`.

## Fluxo

`/pwf-brainstorm` → `docs/brainstorms/` · `/pwf-plan` → `docs/plans/` ·
`/pwf-work-plan <plano> Phase N` → execução, com registro em `docs/work-plans/` ·
`/pwf-doc-capture` → `docs/solutions/`

## Base do projeto

| Documento | O quê |
|---|---|
| [architecture.md](architecture.md) | Camadas, fluxo de dados, decisões estruturais |
| [infrastructure.md](infrastructure.md) | Onde e como roda |
| [integrations.md](integrations.md) | Mercado Pago e outros serviços externos |
| [environments.md](environments.md) | Variáveis de ambiente e setup local |
| [glossary.md](glossary.md) | Termos do domínio e do plano (B1, G9, H7...) |

## Pastas

| Pasta | Conteúdo |
|---|---|
| [brainstorms/](brainstorms/) | Documentos de decisão, base dos planos |
| [plans/](plans/) | Planos executáveis por fase |
| [work-plans/](work-plans/) | Registro de execução das fases |
| [solutions/](solutions/) | Problemas resolvidos; `patterns/` guarda padrões reutilizáveis |
| [modules/](modules/README.md) | Um documento por domínio do `server/` |
| [features/](features/README.md) | Um documento por área do `client/` |
| [decisions/](decisions/README.md) | ADRs |
| [runbooks/](runbooks/README.md) | Procedimentos operacionais |
| [workflow/](workflow/operational-overrides.md) | Regras do fluxo para este projeto |

## Fora de `docs/`

- `gotchas.md` (raiz): erros já cometidos, convertidos em regra. Ler no início da sessão.
- `roadmap/`: plano de estudo TypeScript/SDK cujo capstone é o `@storekit/sdk`.
- `.claude/skills/apple-design/`: referência de design e motion.
