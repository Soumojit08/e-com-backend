export function getTopProducts(db) {
  return db.$queryRaw`SELECT p.id, p.name, p.category, p.price, p.image_url, p.archived, sum(i.quantity)::int AS units
        FROM "OrderItem" i JOIN "Order" o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
        WHERE lower(trim(o.status)) NOT IN ('cancelled','canceled')
        GROUP BY p.id, p.name ORDER BY units DESC, p.id LIMIT 4`;
}
