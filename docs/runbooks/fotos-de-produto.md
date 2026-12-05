# Fotos de produto (upload pelo painel)

Código: `server/src/services/imageStorage.js` (onde mora o arquivo),
`server/src/routes/uploadRoutes.js` (a rota), `server/app.js` (o `/uploads` estático).

## Como funciona

O admin escolhe a foto no modal de produto. Ao salvar, o navegador envia o arquivo a
`POST /api/admin/uploads/products`. O servidor converte para webp de até 1200px e grava
em `UPLOAD_DIR/products/<uuid>.webp`. O produto guarda `/uploads/products/<uuid>.webp`.
Quando o produto troca ou tira a foto, o arquivo antigo é apagado.

## Ao implantar para um cliente

1. `UPLOAD_DIR` aponta para um disco que sobrevive a deploy e reinício. Sem
   `UPLOAD_DIR` a pasta é `server/uploads/`, que some se o deploy recriar a pasta do
   código. Hospedagem sem disco persistente (camada grátis de Render/Railway, por
   exemplo) perde as fotos: nesse caso, trocar o `imageStorage.js` por S3/R2/Cloudinary.
2. O proxy reverso (nginx, Caddy) encaminha `/uploads/` ao Express, como faz com `/api/`.
   O front usa endereço relativo.
3. O usuário que roda o Node precisa escrever na pasta.
4. Backup da pasta junto com o do banco: os dois só fazem sentido juntos.

## Sintomas

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Foto some depois de um deploy | `UPLOAD_DIR` dentro da pasta do código | Mover para disco persistente, restaurar do backup |
| Foto salva mas 404 na loja | Proxy reverso não encaminha `/uploads/` | Acrescentar a rota no proxy |
| "Erro ao salvar produto" ao enviar | Pasta sem permissão de escrita (500 no log `[error] POST /api/admin/uploads/products`) | Corrigir dono/permissão da pasta |
| 413 em foto menor que 5 MB | Limite do proxy reverso (nginx: 1 MB por padrão) | `client_max_body_size 6m;` |

## Órfãos conhecidos

Foto enviada cujo produto falhou ao salvar fica no disco sem dono. Volume baixo; para
limpar, apagar de `UPLOAD_DIR/products/` os arquivos que não aparecem em
`SELECT image_url FROM products`.
