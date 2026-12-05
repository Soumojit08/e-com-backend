CREATE INDEX CONCURRENTLY "Order_status_created_idx"
ON "Order" (lower(status), "createdAt");
