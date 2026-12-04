import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";

const collected = new Set(["paid", "captured", "partially refunded", "partially_refunded"]);
const nextStatuses = new Map([
  ["placed", ["Processing", "Cancelled"]],
  ["pending", ["Processing", "Cancelled"]],
  ["processing", ["Shipped", "Cancelled"]],
  ["shipped", ["Delivered"]],
]);
const fulfillmentOptions = (status) => nextStatuses.get(status.trim().toLowerCase()) ?? [];
function orderActions(order) {
  const cod = order.paymentMethod?.trim().toLowerCase() === "cod";
  const payment = order.paymentStatus.trim().toLowerCase();
  const status = order.status.trim().toLowerCase();
  const deliveryBlocked = cod && !["pending", "paid", "captured"].includes(payment);
  return {
    nextStatuses: fulfillmentOptions(status).filter(next => next !== "Delivered" || !deliveryBlocked),
    canReceivePayment: cod && payment === "pending" && !["cancelled", "canceled"].includes(status),
  };
}
const orderFields = {
  order_id: true, createdAt: true, status: true, total: true, paymentStatus: true,
  paymentMethod: true, refundedAmount: true, user: { select: { name: true } },
};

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

function csvCell(value) {
  let text = String(value ?? "");
  if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export async function adminOrders(req, res, next) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) return res.sendStatus(400);
  res.set("Cache-Control", "private, no-store");
  const { search = "" } = req.query;
  if (typeof search !== "string") return res.sendStatus(400);
  const contains = search.trim().replace(/[\\%_]/g, "\\$&");
  const match = { contains, mode: "insensitive" };
  const where = contains ? { OR: [{ order_id: match }, { user: { name: match } }] } : {};
  const query = { where, select: orderFields, orderBy: [{ createdAt: "desc" }, { id: "desc" }] };
  try {
    if (req.query.format === "csv") {
      const rows = await prisma.order.findMany(query);
      const header = ["Order ID", "Created (UTC)", "Customer", "Order status", "Payment status", "Method", "Total (INR)", "Processed refunds (INR)"];
      const lines = rows.map((r) => [r.order_id, r.createdAt.toISOString(), r.user.name, r.status, r.paymentStatus, r.paymentMethod, r.total, r.refundedAmount]);
      return res.attachment("orders.csv").type("text/csv").send("\uFEFF" + [header, ...lines].map(row => row.map(csvCell).join(",")).join("\r\n"));
    }
    const [groups, orders, matched] = await prisma.$transaction([
      prisma.order.groupBy({
        by: ["status", "paymentStatus"], _count: { _all: true, refundedAmount: true },
        _sum: { total: true, refundedAmount: true },
      }),
      prisma.order.findMany({
        ...query, skip: (page - 1) * 25, take: 25,
        select: {
          ...orderFields, shippingAddress: true,
          orderItems: {
            orderBy: { id: "asc" },
            select: { id: true, quantity: true, discountedPrice: true, product: { select: { name: true } } },
          },
        },
      }),
      ...(contains ? [prisma.order.count({ where })] : []),
    ], { isolationLevel: "RepeatableRead" });
    const stats = summarizeOrders(groups);
    return res.json({
      stats, total: matched ?? stats.total,
      orders: orders.map(order => ({ ...order, ...orderActions(order) })),
    });
  } catch (error) {
    next(error);
  }
}

async function changeOrder(req, res, next, receivePayment) {
  const { previousStatus, status } = req.body ?? {};
  try {
    const order = await prisma.order.findUnique({
      where: { order_id: req.params.orderId },
      select: { order_id: true, status: true, paymentStatus: true, paymentMethod: true },
    });
    if (!order) return res.sendStatus(404);
    const actions = orderActions(order);
    if (receivePayment) {
      if (!actions.canReceivePayment) return res.status(409).json({ msg: "Only pending COD payments can be marked received on an active order." });
    } else {
      if (order.status !== previousStatus) return res.status(409).json({ msg: "The order status has changed. Review its latest status." });
      if (!actions.nextStatuses.includes(status)) return res.status(400).json({ msg: "Invalid fulfillment transition." });
    }
    const data = receivePayment ? { paymentStatus: "Paid" } : { status };
    if (status === "Delivered" && actions.canReceivePayment) data.paymentStatus = "Paid";
    const { count } = await prisma.order.updateMany({
      where: order,
      data,
    });
    if (!count) return res.status(409).json({ msg: "The order has changed. Review its latest status." });
    return res.sendStatus(204);
  } catch (error) {
    next(error);
  }
}

export const updateOrderStatus = (req, res, next) => changeOrder(req, res, next, false);
export const receiveCodPayment = (req, res, next) => changeOrder(req, res, next, true);
