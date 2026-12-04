import { Prisma } from "@prisma/client";

const collected = new Set(["paid", "captured", "partially refunded", "partially_refunded"]);

export function allOrderGroups(prisma) {
  return prisma.order.groupBy({
    by: ["status", "paymentStatus"], _count: { _all: true, refundedAmount: true },
    _sum: { total: true, refundedAmount: true },
  });
}

export function summarizeOrders(groups) {
  const counts = { total: 0, pending: 0, processing: 0, shipped: 0, delivered: 0, cancelled: 0 };
  let net = new Prisma.Decimal(0);
  let unreconciled = 0;
  for (const group of groups) {
    const count = group._count._all;
    const status = group.status.trim().toLowerCase();
    const bucket = status === "placed" ? "pending" : status === "canceled" ? "cancelled" : status;
    counts.total += count;
    if (["pending", "processing", "shipped", "delivered", "cancelled"].includes(bucket)) counts[bucket] += count;
    if (collected.has(group.paymentStatus.trim().toLowerCase())) {
      net = net.plus(group._sum.total ?? 0).minus(group._sum.refundedAmount ?? 0);
      unreconciled += count - group._count.refundedAmount;
    }
  }
  return { ...counts, netRevenue: unreconciled ? null : net.toFixed(2), unreconciled };
}

