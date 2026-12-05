-- Fase 3 do plano de saneamento: status do pedido vira enum, com índices e CHECKs.
-- Editada à mão: o Prisma gerava DROP COLUMN + ADD COLUMN para "status", o que
-- apagaria o status de todo pedido existente (todos voltariam a 'pending').

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('pending', 'waiting_payment', 'in_process', 'approved', 'rejected', 'cancelled', 'shipped', 'delivered', 'refunded', 'charged_back', 'stock_review');

-- Converte no lugar. Valor fora da lista faz a migration falhar inteira (nada
-- é aplicado pela metade): a consulta de 2026-12-05 achou só 'delivered'.
ALTER TABLE "orders" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "orders" ALTER COLUMN "status" TYPE "OrderStatus" USING "status"::"OrderStatus";
ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'pending';
ALTER TABLE "orders" ALTER COLUMN "status" SET NOT NULL;

-- Desconto do meio de pagamento (Pix). Pedidos antigos ficam com 0.
ALTER TABLE "orders" ADD COLUMN "discount" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- Um pagamento do Mercado Pago pertence a um pedido só.
CREATE UNIQUE INDEX "orders_payment_id_key" ON "orders"("payment_id");

-- Índices das consultas frequentes: meus pedidos, painel por status/data,
-- itens de um pedido, produtos por categoria.
CREATE INDEX "orders_user_id_idx" ON "orders"("user_id");
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");
CREATE INDEX "products_category_id_idx" ON "products"("category_id");

-- Última barreira no banco, além da validação da API (S-C1): quantidade sempre
-- positiva e estoque nunca negativo. O Prisma não modela CHECK; eles vivem só aqui.
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "products" ADD CONSTRAINT "products_stock_not_negative" CHECK ("stock" >= 0);
