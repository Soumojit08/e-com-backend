import prisma from "../../lib/prisma.js";
import { unshippedStatuses } from "./fulfillment.js";

export async function cancelOrder(req, res, next) {
  try {
    const { count } = await prisma.order.updateMany({
      where: {
        order_id: req.params.orderId,
        user: { clerkId: req.userId },
        status: { in: unshippedStatuses, mode: "insensitive" },
      },
      data: { status: "Cancelled" },
    });
    if (!count) {
      return res.status(409).json({ msg: "This order is unavailable for cancellation." });
    }
    return res.sendStatus(204);
  } catch (error) {
    next(error);
  }
}
