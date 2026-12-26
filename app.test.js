import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import market, { resetMarketCache } from "./api/market.js";

test("page assets and self-hosted fonts resolve within public", async () => {
  const root = new URL("./public/", import.meta.url);
  const html = await readFile(new URL("index.html", root), "utf8");
  for (const [, path] of html.matchAll(/(?:href|src)="\/([^"]+)"/g)) {
    const asset = await readFile(new URL(path, root), "utf8");
    assert.ok(asset.length, path);
    if (!path.endsWith(".css")) continue;
    for (const [, ref] of asset.matchAll(/url\("([^"]+)"\)/g)) {
      const url = new URL(ref, "https://localhost/" + path);
      const font = await readFile(new URL("." + url.pathname, root));
      assert.equal(font.toString("ascii", 0, 4), "wOF2");
    }
  }
});

test("onboarding skips standalone market/chart steps and includes sample preview", async () => {
  const html = await readFile(
    new URL("./public/index.html", import.meta.url),
    "utf8",
  );
  const stepIds = [
    ...html.matchAll(/<(?:section|form)\s+id="([^"]+)"\s+class="step/g),
  ].map((m) => m[1]);
  assert.deepEqual(stepIds, [
    "intro",
    "numbers",
    "portfolio",
    "reserve",
    "mortgage",
  ]);
  assert.match(html, /id="trySample"/);
  assert.match(html, /id="sampleBanner"/);
  assert.match(html, /id="whatIfMonthly"/);
  assert.match(html, /id="whatIfBar"/);
  assert.match(html, /high-interest debt/i);
  assert.match(html, /employer retirement match/i);
  assert.doesNotMatch(html, /id="(?:market|growth)"\s+class="step"/);
  assert.doesNotMatch(html, /id="mortgageMarket"/);
});

test("market endpoint caches responses, deduplicates concurrent fetches, and supports ?refresh=1", async (t) => {
  resetMarketCache();
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("multpl.com"))
      return new Response("<tr><td>Jan 1, 2026</td><td>32</td></tr>");
    if (url.includes("CPIAUCNS"))
      return new Response("date,index\n2025-01-01,100\n2026-01-01,103");
    if (url.includes("EXPINF10YR"))
      return new Response("date,value\n2026-01-01,2.35");
    return new Response("date,value\n2026-01-01,2.1");
  });

  async function request(url = "/api/market") {
    let data, cacheControl;
    await market({ method: "GET", url }, {
      writeHead(status, headers) {
        assert.equal(status, 200);
        cacheControl = headers["Cache-Control"];
        assert.equal(headers["Content-Type"], "application/json");
      },
      end(body) { data = JSON.parse(body); },
    });
    return { data, cacheControl };
  }

  const [first, second] = await Promise.all([request(), request()]);
  assert.deepEqual(first.data, second.data);
  assert.deepEqual(first.data.available, [true, true, true, true]);
  assert.equal(first.data.cpi.latest.yoy, 3);
  assert.equal(first.data.cape.value, 32);
  assert.deepEqual(first.data.expectedInflation, {
    date: "2026-01",
    value: 2.35,
  });
  assert.match(first.cacheControl, /s-maxage=3600/);
  assert.equal(fetch.mock.callCount(), 4);

  // Subsequent normal request serves from in-memory cache
  const third = await request();
  assert.deepEqual(third.data, first.data);
  assert.match(third.cacheControl, /s-maxage=3600/);
  assert.equal(fetch.mock.callCount(), 4);

  // Explicit refresh bypasses cache and returns no-store
  const refreshed = await request("/api/market?refresh=1");
  assert.equal(refreshed.cacheControl, "no-store");
  assert.equal(fetch.mock.callCount(), 8);
});

test("market endpoint uses shorter cache header when a source fails", async (t) => {
  resetMarketCache();
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("multpl.com") || url.includes("longtermtrends"))
      return new Response("down", { status: 503 });
    if (url.includes("CPIAUCNS"))
      return new Response("date,index\n2025-01-01,100\n2026-01-01,103");
    return new Response("date,value\n2026-01-01,2.1");
  });

  let cacheControl, data;
  await market({ method: "GET", url: "/api/market" }, {
    writeHead(status, headers) {
      assert.equal(status, 200);
      cacheControl = headers["Cache-Control"];
    },
    end(body) { data = JSON.parse(body); },
  });
  assert.deepEqual(data.available, [true, false, true, true]);
  assert.match(cacheControl, /s-maxage=300/);
});

test("calculator and its mode toggle are separate from the guided steps", async () => {
  const html = await readFile(
    new URL("./public/index.html", import.meta.url),
    "utf8",
  );
  assert.match(html, /<section id="calculator" class="calc" hidden>/);
  assert.match(html, /<footer[\s\S]*id="modeToggle"[\s\S]*<\/footer>/);
  const script = await readFile(
    new URL("./public/calculator.js", import.meta.url),
    "utf8",
  );
  for (const [, id] of script.matchAll(/\$\("(calc\w+)"\)/g))
    if (!/^calc(Name|Balance|Min|Max|Now)$/.test(id))
      assert.ok(html.includes(`id="${id}"`), id);
});
