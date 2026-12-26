import { getMarket } from "../market.mjs";

const FULL_TTL_MS = 15 * 60 * 1000;
const PARTIAL_TTL_MS = 2 * 60 * 1000;
const FULL_CACHE_CONTROL =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";
const PARTIAL_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=3600";

let cached = null;
let pending = null;

export function resetMarketCache() {
  cached = null;
  pending = null;
}

export default async function market(req, res) {
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" }).end();
    return;
  }

  const force =
    new URL(req.url || "/api/market", "http://localhost").searchParams.get(
      "refresh",
    ) === "1";
  const now = Date.now();
  if (!force && cached && now < cached.expiresAt) {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": cached.cacheControl,
    });
    res.end(JSON.stringify(cached.data));
    return;
  }

  pending ??= getMarket().finally(() => {
    pending = null;
  });
  const data = await pending;
  const full = Array.isArray(data.available) && data.available.every(Boolean);
  const cacheControl = full ? FULL_CACHE_CONTROL : PARTIAL_CACHE_CONTROL;
  cached = {
    data,
    cacheControl,
    expiresAt: Date.now() + (full ? FULL_TTL_MS : PARTIAL_TTL_MS),
  };
  res.writeHead(200, {
    "Content-Type": "application/json",
    "Cache-Control": force ? "no-store" : cacheControl,
  });
  res.end(JSON.stringify(data));
}
