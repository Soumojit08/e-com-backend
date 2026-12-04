import { getTopProducts } from "../../order/topProducts.js";
import prisma from "../../../lib/prisma.js";

function escapeSearch(term) {
  return term.replace(/[\\%_]/g, "\\$&");
}

export async function getProductSuggestions(req, res, next) {
  const raw = req.query.q ?? "";
  if (typeof raw !== "string" || raw.length > 160) return res.sendStatus(400);
  const term = raw.trim();
  if (term.length < 2) return res.json({ data: [] });
  const prefix = escapeSearch(term) + "%";
  const contains = "%" + prefix;
  try {
    const data = await prisma.$queryRaw`
      SELECT id, name, category, image_url, price FROM products
      WHERE archived = false AND price >= 0 AND name IS NOT NULL
        AND (name ILIKE ${contains} OR brand ILIKE ${contains} OR category ILIKE ${contains})
      ORDER BY CASE WHEN lower(name) = lower(${term}) THEN 0
                    WHEN name ILIKE ${prefix} THEN 1
                    WHEN name ILIKE ${contains} THEN 2 ELSE 3 END,
               lower(name), id
      LIMIT 6`;
    res.json({ data });
  } catch (error) { next(error); }
}

export async function getTopPurchasedProduct(_req, res, next) {
  try {
    const ranking = await getTopProducts(prisma);
    const products = ranking.filter(product => !product.archived && Number(product.price) > 0);
    res.json({ data: products.map(({ id, name, category, price, image_url }) => ({
      id, name, category, price, image_url,
    })) });
  } catch (error) {
    next(error);
  }
}

const getProductData = async (req, res) => {
  const params = new URL(req.originalUrl, "http://localhost").searchParams;
  const requested = Number(params.get("page") ?? 1);
  const min = Number(params.get("min") ?? 0);
  const max = params.has("max") ? Number(params.get("max")) : undefined;
  if (!Number.isSafeInteger(requested) || requested < 1 || !Number.isFinite(min) ||
      (max !== undefined && (!Number.isFinite(max) || max < min))) return res.sendStatus(400);
  const pageSize = 20;
  const scope = { archived: false, price: { not: null } };
  const category = params.get("department");
  if (category) scope.category = { equals: category, mode: "insensitive" };
  const term = params.get("search")?.trim();
  if (term) {
    const contains = escapeSearch(term);
    scope.OR = ["name", "category", "brand"].map(field => ({ [field]: { contains, mode: "insensitive" } }));
  }
  const where = { AND: [scope, { price: { gte: min, lte: max } }] };
  for (const field of ["category", "brand"]) {
    const values = params.getAll(field);
    if (values.length) where.AND.push({ [field]: { in: values } });
  }
  const sort = params.get("sort");
  const orderBy = sort === "low" || sort === "high"
    ? [{ price: sort === "low" ? "asc" : "desc" }, { id: "asc" }]
    : [{ id: sort === "newest" ? "desc" : "asc" }];
  try {
    const result = await prisma.$transaction(async tx => {
      const total = await tx.products.count({ where });
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requested, pages);
      const data = await tx.products.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize });
      const facets = {};
      for (const field of ["category", "brand"]) {
        const rows = await tx.products.groupBy({ by: [field], where: scope });
        facets[field] = rows.map(row => row[field]).filter(Boolean).sort();
      }
      const bounds = await tx.products.aggregate({ where: scope, _max: { price: true } });
      return { data, total, page, pages, facets, ceiling: Math.max(100000, Math.ceil(Number(bounds._max.price) / 1000) * 1000) };
    }, { isolationLevel: "RepeatableRead" });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch data",
    });
    console.log(err);
  }
};

export default getProductData;
