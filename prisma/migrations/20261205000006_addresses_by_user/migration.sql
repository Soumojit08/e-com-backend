CREATE INDEX CONCURRENTLY "Address_user_default_id_idx"
ON "Address" ("userId", "isDefault" DESC, id);
