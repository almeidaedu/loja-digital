# Runbooks

Procedimentos operacionais, um por arquivo, criados por `/pwf-doc-runbook <operação>`.
Estrutura fixa: sintoma, diagnóstico, mitigação, rollback, escalonamento e
acompanhamento pós-incidente.

Candidatos óbvios: webhook do Mercado Pago sem confirmar pagamento, aplicar migration
Prisma em produção, implantar a loja para um cliente novo (seed + configurações).

## Runbooks existentes

- [Fotos de produto](fotos-de-produto.md): upload pelo painel, disco persistente, proxy `/uploads`.
