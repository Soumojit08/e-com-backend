CREATE INDEX CONCURRENTLY "products_brand_trgm_idx"
ON "products" USING gin ("brand" gin_trgm_ops) WHERE archived = false;
