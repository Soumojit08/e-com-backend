import prisma from "../../lib/prisma.js";
import { allOrderGroups, summarizeOrders } from "./orderSummary.js";
import { clerkClient } from "@clerk/express";

export async function adminAnalytics(_req, res, next) {
  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - 29);
  try {
    const [[totals, rows, recentOrders, topProducts, products], users] = await Promise.all([prisma.$transaction([
      allOrderGroups(prisma),
      prisma.$queryRaw`SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, status, "paymentStatus",
        count(*)::int AS count, count("refundedAmount")::int AS reconciled,
        sum(total) AS total, sum("refundedAmount") AS refunds FROM "Order"
        WHERE "createdAt" BETWEEN ${start} AND ${now} GROUP BY 1, 2, 3`,
      prisma.order.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 3,
        select: { order_id: true, total: true, status: true, user: { select: { name: true } } } }),
      prisma.$queryRaw`SELECT p.id, p.name, sum(i.quantity)::int AS units
        FROM "OrderItem" i JOIN "Order" o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
        WHERE lower(trim(o.status)) NOT IN ('cancelled','canceled')
        GROUP BY p.id, p.name ORDER BY units DESC, p.id LIMIT 3`,
      prisma.products.count({ where: { archived: false } }),
    ], { isolationLevel: "RepeatableRead" }), clerkClient.users.getCount().catch(() => null)]);
    const groups = rows.map(row => ({ ...row, _count: { _all: row.count, refundedAmount: row.reconciled },
      _sum: { total: row.total, refundedAmount: row.refunds } }));
    const daily = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
      const { netRevenue } = summarizeOrders(groups.filter(group => group.day === date));
      return { date, revenue: netRevenue === null ? null : Number(netRevenue) };
    });
    res.set("Cache-Control", "private, no-store").json({
      ...summarizeOrders(totals), daily, hasRecentOrders: rows.length > 0, recentOrders, topProducts, products, users,
    });
  } catch (error) { next(error); }
}
