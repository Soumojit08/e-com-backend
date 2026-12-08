import { getTopProducts } from "../../order/topProducts.js";
import prisma from "../../../lib/prisma.js";
import { Prisma } from "@prisma/client";
import { readCatalog } from "../../../lib/catalogCache.js";

function escapeSearch(term) {
  return term.replace(/[\\%_]/g, "\\$&");
}

function substringMatch(term, pattern) {
  // An interior match shorter than three characters has no usable trigram.
  // Use the equivalent unindexed expression to avoid scanning three GIN indexes.
  if (Array.from(term).length < 3) {
    return Prisma.sql`((name || '') ILIKE ${pattern} OR (brand || '') ILIKE ${pattern}
      OR (category || '') ILIKE ${pattern})`;
  }
  return Prisma.sql`(name ILIKE ${pattern} OR brand ILIKE ${pattern} OR category ILIKE ${pattern})`;
}

export async function getProductSuggestions(req, res, next) {
  const raw = req.query.q ?? "";
  if (typeof raw !== "string" || raw.length > 160) return res.sendStatus(400);
  const term = raw.trim();
  if (term.length < 2) return res.json({ data: [] });
  const prefix = escapeSearch(term) + "%";
  const contains = "%" + prefix;
  try {
    const data = await readCatalog("suggest:" + term, () => prisma.$queryRaw`
      SELECT id, name, category, image_url, price FROM products
      WHERE archived = false AND price >= 0 AND name IS NOT NULL
        AND ${substringMatch(term, contains)}
      ORDER BY CASE WHEN lower(name) = lower(${term}) THEN 0
                    WHEN name ILIKE ${prefix} THEN 1
                    WHEN name ILIKE ${contains} THEN 2 ELSE 3 END,
               lower(name), id
      LIMIT 6`, res);
    res.json({ data });
  } catch (error) { next(error); }
}

export async function getTopPurchasedProduct(_req, res, next) {
  try {
    const ranking = await readCatalog("top-purchased", () => getTopProducts(prisma), res);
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
  const scope = [Prisma.sql`archived = false AND price IS NOT NULL`];
  const category = params.get("department");
  if (category) scope.push(Prisma.sql`category ILIKE ${category}`);
  const term = params.get("search")?.trim();
  if (term) {
    const pattern = "%" + escapeSearch(term) + "%";
    scope.push(substringMatch(term, pattern));
  }
  const scopeSql = Prisma.join(scope, " AND ");
  const filters = [scopeSql, Prisma.sql`price >= ${String(min)}::numeric`];
  if (max !== undefined) filters.push(Prisma.sql`price <= ${String(max)}::numeric`);
  for (const field of ["category", "brand"]) {
    const values = params.getAll(field);
    if (values.length) filters.push(Prisma.sql`${Prisma.raw(field)} IN (${Prisma.join(values)})`);
  }
  const sort = params.get("sort");
  const orderBy = new Map([
    ["low", Prisma.sql`price ASC, id ASC`],
    ["high", Prisma.sql`price DESC, id ASC`],
    ["newest", Prisma.sql`id DESC`],
  ]).get(sort) ?? Prisma.sql`id ASC`;
  const columns = params.get("view") === "card"
    ? Prisma.sql`id, name, brand, category, price, image_url`
    : Prisma.sql`id, name, brand, category, price, image_url, archived, rating_count, metadata_specs`;
  const where = Prisma.join(filters, " AND ");
  try {
    const cacheKey = "shop:" + JSON.stringify([
      requested, min, max, category, term, sort, params.get("view") === "card",
      params.getAll("category").sort(), params.getAll("brand").sort(),
    ]);
    const result = await readCatalog(cacheKey, () => prisma.$transaction(async tx => {
      const [count] = await tx.$queryRaw`SELECT count(*) AS total FROM products WHERE ${where}`;
      const total = Number(count.total);
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requested, pages);
      const data = await tx.$queryRaw`SELECT ${columns} FROM products WHERE ${where}
        ORDER BY ${orderBy} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
      const [metadata] = await tx.$queryRaw`
        SELECT array_agg(DISTINCT category) FILTER (WHERE category <> '') AS categories,
               array_agg(DISTINCT brand) FILTER (WHERE brand <> '') AS brands,
               max(price) AS maximum
        FROM products WHERE ${scopeSql}`;
      const facets = { category: (metadata.categories ?? []).sort(), brand: (metadata.brands ?? []).sort() };
      return { data, total, page, pages, facets, ceiling: Math.max(100000, Math.ceil(Number(metadata.maximum) / 1000) * 1000) };
    }, { isolationLevel: "RepeatableRead" }), res);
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
