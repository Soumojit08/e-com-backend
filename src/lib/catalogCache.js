import redisClient from "./redis.js";

const prefix = "ecom:catalog:v1";
const versionKey = prefix + ":version";
const pending = new Map();

export async function invalidateCatalogCache() {
  if (redisClient.isReady) {
    await redisClient.incr(versionKey).catch(() => {});
  }
}

export async function readCatalog(key, load, res) {
  const timing = state => res.set("Server-Timing", `catalog;desc="${state}"`);
  if (!key || key.length > 512 || process.env.CATALOG_CACHE_DISABLED === "1" || !redisClient.isReady) {
    timing("bypass");
    return load();
  }

  let cacheKey;
  try {
    const version = await redisClient.get(versionKey);
    cacheKey = `${prefix}:${version ?? "0"}:${key}`;
    const cached = await redisClient.get(cacheKey);
    if (cached !== null) {
      const result = JSON.parse(cached);
      timing("hit");
      return result;
    }
  } catch {
    timing("bypass");
    return load();
  }

  if (pending.has(cacheKey)) {
    timing("shared");
    return pending.get(cacheKey);
  }

  timing("miss");
  const request = (async () => {
    const result = await load();
    if (result != null) {
      await redisClient.set(cacheKey, JSON.stringify(result), { EX: 10 }).catch(() => {});
    }
    return result;
  })();
  pending.set(cacheKey, request);
  try {
    return await request;
  } finally {
    pending.delete(cacheKey);
  }
}
