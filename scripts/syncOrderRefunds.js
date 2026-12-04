import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import createRazorpayClient from "../src/lib/razorpay.js";
import { syncOrderRefunds } from "../src/controllers/payment/refunds.js";

try {
  const gateway = createRazorpayClient();
  let lastId = 0;
  for (;;) {
    const orders = await prisma.order.findMany({
      where: { id: { gt: lastId }, razorpayOrderId: { not: null } },
      select: { id: true, razorpayOrderId: true },
      orderBy: { id: "asc" }, take: 100,
    });
    if (!orders.length) break;
    for (const order of orders) await syncOrderRefunds(order, gateway);
    lastId = orders.at(-1).id;
  }
  console.log("Order refunds reconciled.");
} finally {
  await prisma.$disconnect();
}
