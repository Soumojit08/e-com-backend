export const unshippedStatuses = ["Placed", "Pending", "Processing"];
const statusIn = (values) => ({ in: values, mode: "insensitive" });

export function advanceOrders(db, now = new Date()) {
  const olderThan = (minutes) => ({
    lte: new Date(now.getTime() - minutes * 60_000),
  });
  const dueForDelivery = {
    status: statusIn(["Shipped"]),
    createdAt: olderThan(59),
  };
  const cod = { equals: "cod", mode: "insensitive" };

  // Forward-only updates also catch up overdue orders after a server restart.
  return db.$transaction([
    db.order.updateMany({
      where: {
        status: statusIn(["Placed", "Pending"]),
        createdAt: olderThan(5),
      },
      data: { status: "Processing" },
    }),
    db.order.updateMany({
      where: { status: statusIn(["Processing"]), createdAt: olderThan(30) },
      data: { status: "Shipped" },
    }),
    db.order.updateMany({
      where: {
        ...dueForDelivery,
        paymentMethod: cod,
        paymentStatus: statusIn(["Pending"]),
      },
      data: { status: "Delivered", paymentStatus: "Paid" },
    }),
    db.order.updateMany({
      where: {
        ...dueForDelivery,
        OR: [
          { paymentMethod: null },
          { NOT: { paymentMethod: cod } },
          { paymentStatus: statusIn(["Paid", "Captured"]) },
        ],
      },
      data: { status: "Delivered" },
    }),
  ]);
}
