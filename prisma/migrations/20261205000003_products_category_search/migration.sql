CREATE INDEX CONCURRENTLY "products_category_trgm_idx"
ON "products" USING gin ("category" gin_trgm_ops) WHERE archived = false;
