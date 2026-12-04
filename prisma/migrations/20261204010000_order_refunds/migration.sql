-- Earlier deployments already have these checkout fields; fresh migration replays need them.
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'Pending',
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT DEFAULT 'razorpay',
  ADD COLUMN IF NOT EXISTS "total" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "shippingAddress" JSONB,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "refundedAmount" DECIMAL(10,2);
UPDATE "Order" SET "refundedAmount" = 0 WHERE LOWER("paymentMethod") = 'cod' AND LOWER("paymentStatus") = 'pending';
