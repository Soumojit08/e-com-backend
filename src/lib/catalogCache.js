// Only public suggestions and compact storefront pages use this process-local cache.
const entries = new Map();
const maxEntries = 128;
const ttlMs = 10_000;

export function invalidateCatalogCache() {
  entries.clear();
}

export async function readCatalog(key, load, res) {
  if (!key || key.length > 512 || process.env.CATALOG_CACHE_DISABLED === "1") {
    res.set("Server-Timing", 'catalog;desc="bypass"');
    return load();
  }
  const existing = entries.get(key);
  if (existing && existing.expires > Date.now()) {
    res.set("Server-Timing", existing.pending ? 'catalog;desc="shared"' : 'catalog;desc="hit"');
    return existing.value;
  }
  res.set("Server-Timing", 'catalog;desc="miss"');
  entries.delete(key);
  if (entries.size >= maxEntries) entries.delete(entries.keys().next().value);
  const entry = { expires: Date.now() + ttlMs, pending: true, value: Promise.resolve(load()) };
  entries.set(key, entry);
  try {
    const result = await entry.value;
    entry.pending = false;
    return result;
  } catch (error) {
    if (entries.get(key) === entry) entries.delete(key);
    throw error;
  }
}
