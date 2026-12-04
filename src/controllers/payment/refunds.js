import { createHmac, timingSafeEqual } from "node:crypto";
import prisma from "../../lib/prisma.js";
import createRazorpayClient from "../../lib/razorpay.js";

// Store cumulative processed refunds. An older concurrent sync cannot reduce the amount.
export async function syncOrderRefunds(order, gateway) {
  const { items: payments } = await gateway.orders.fetchPayments(order.razorpayOrderId);
  let processedPaise = 0;
  if (!payments.some((p) => p.status === "captured" || p.status === "refunded")) {
    throw new Error("No captured payment found for this order");
  }
  for (const payment of payments) {
    if (payment.status !== "captured" && payment.status !== "refunded") continue;
    for (let skip = 0; ; skip += 100) {
      const { items } = await gateway.payments.fetchMultipleRefund(payment.id, { skip, count: 100 });
      for (const refund of items) {
        if (refund.status !== "processed") continue;
        if (refund.currency !== "INR" || !Number.isSafeInteger(refund.amount) || refund.amount <= 0) {
          throw new Error("Invalid processed refund amount");
        }
        processedPaise += refund.amount;
      }
      if (items.length < 100) break;
    }
  }
  const amount = (processedPaise / 100).toFixed(2);
  await prisma.order.updateMany({
    where: { id: order.id, OR: [{ refundedAmount: null }, { refundedAmount: { lt: amount } }] },
    data: { refundedAmount: amount },
  });
}

export async function razorpayRefundWebhook(req, res, next) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.sendStatus(503);
  const signature = req.get("x-razorpay-signature") ?? "";
  if (!Buffer.isBuffer(req.body) || !/^[a-f\d]{64}$/i.test(signature)) return res.sendStatus(400);
  const expected = createHmac("sha256", secret).update(req.body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return res.sendStatus(401);
  try {
    const event = JSON.parse(req.body.toString("utf8"));
    if (event.event !== "refund.processed") return res.sendStatus(204);
    const gateway = createRazorpayClient();
    const payment = await gateway.payments.fetch(event.payload.refund.entity.payment_id);
    if (!payment.order_id) return res.sendStatus(204);
    const order = await prisma.order.findUnique({ where: { razorpayOrderId: payment.order_id } });
    if (!order) return res.sendStatus(503);
    await syncOrderRefunds(order, gateway);
    return res.sendStatus(204);
  } catch (error) {
    next(error);
  }
}
