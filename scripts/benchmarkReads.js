import { performance } from "node:perf_hooks";

// Run the same workload against each staging revision with the same database snapshot.
const base = new URL(process.env.BENCHMARK_BASE_URL);
const token = process.env.BENCHMARK_TOKEN;
const concurrency = Number(process.env.BENCHMARK_CONCURRENCY ?? 1);
const requests = Number(process.env.BENCHMARK_REQUESTS ?? 1000);
if (![requests, concurrency].every(n => Number.isSafeInteger(n) && n >= 1) || concurrency > requests) {
  throw new Error("Set positive integer request and concurrency counts, with concurrency <= requests.");
}
if (token && base.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) {
  throw new Error("Use HTTPS for an authenticated remote benchmark.");
}

const rare = encodeURIComponent(process.env.BENCHMARK_MODEL ?? "dc-155a915z");
const workloads = [
  ["suggestions", ["q=cp", "q=amd", "q=cpu", "q=no-such-product", `q=${rare}`]
    .map(query => `/api/get-product/suggestions?${query}`)],
  ["shop", ["", "search=a", "search=%25", "search=amd", `search=${rare}`, "sort=high",
    "department=CPU&brand=amd&brand=intel&sort=low", "page=10000", "search=no-such-product"]
    .map(query => `/api/get-product?view=card&${query}`)],
];
if (process.env.BENCHMARK_PRODUCT_ID) {
  workloads.push(["detail", [`/api/get-product/${encodeURIComponent(process.env.BENCHMARK_PRODUCT_ID)}`]]);
}
if (token) {
  for (const route of ["cart", "wishlist", "addresses", "orders"]) {
    workloads.push([route, [`/api/${route}`]]);
  }
}

async function read(path, authenticated) {
  const start = performance.now();
  const response = await fetch(new URL(path, base), {
    headers: authenticated ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(30_000),
    redirect: "error",
  });
  const bytes = (await response.arrayBuffer()).byteLength;
  if (!response.ok) throw new Error(`GET ${path} returned HTTP ${response.status}`);
  const cache = response.headers.get("server-timing")?.match(/catalog;desc="([^"]+)"/)?.[1] ?? "uncached";
  return { ms: performance.now() - start, bytes, cache };
}

for (const [route, paths] of workloads) {
  const authenticated = ["cart", "wishlist", "addresses", "orders"].includes(route);
  for (const path of paths) await read(path, authenticated);
  const samples = [];
  let next = 0;
  async function worker() {
    while (next < requests) {
      const path = paths[next++ % paths.length];
      samples.push(await read(path, authenticated));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  samples.sort((a, b) => a.ms - b.ms);
  const percentile = fraction => Number(samples[Math.ceil(samples.length * fraction) - 1].ms.toFixed(2));
  const cacheGroups = {};
  for (const key of new Set(samples.map(sample => sample.cache))) {
    const group = samples.filter(sample => sample.cache === key);
    cacheGroups[key] = { count: group.length, p95Ms: Number(group[Math.ceil(group.length * 0.95) - 1].ms.toFixed(2)) };
  }
  console.log(JSON.stringify({
    route, requests, concurrency, p50Ms: percentile(0.5), p95Ms: percentile(0.95),
    p99Ms: percentile(0.99), cacheGroups, meanBytes: Math.round(samples.reduce((n, s) => n + s.bytes, 0) / requests),
  }));
}
