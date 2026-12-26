const sources = {
  cpi: "https://fred.stlouisfed.org/series/CPIAUCNS",
  cape: "https://www.multpl.com/shiller-pe/table/by-month",
  tips: "https://fred.stlouisfed.org/series/DFII10",
  expectedInflation: "https://fred.stlouisfed.org/series/EXPINF10YR",
};

async function getText(url) {
  const response = await fetch(url, {
    headers: { accept: "text/html,text/csv,application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Source returned ${response.status}`);
  return response.text();
}

async function getCpi() {
  const start = new Date(Date.now() - 900 * 86400000)
    .toISOString()
    .slice(0, 10);
  const csv = await getText(
    `https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS&cosd=${start}`
  );
  const points = csv
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((row) => {
      const [date, raw] = row.split(",");
      return { month: date?.slice(0, 7), index: Number(raw) };
    })
    .filter((x) => /^\d{4}-\d{2}$/.test(x.month) && x.index > 0)
    .reverse();
  if (!points.length) throw new Error("CPI data missing");
  const byMonth = new Map(points.map((x) => [x.month, x.index]));
  const [latestYear, latestMonth] = points[0].month.split("-").map(Number);
  const history = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(Date.UTC(latestYear, latestMonth - 1 - i, 1));
    const month = date.toISOString().slice(0, 7);
    const yearAgo = `${date.getUTCFullYear() - 1}-${month.slice(5)}`;
    const current = byMonth.get(month),
      prior = byMonth.get(yearAgo);
    return {
      month,
      yoy:
        current && prior ? Math.round((current / prior - 1) * 1000) / 10 : null,
    };
  });
  if (history[0].yoy === null) throw new Error("Latest CPI comparison missing");
  return {
    latest: history[0],
    history,
    source:
      "BLS CPI-U, U.S. city average, all items, not seasonally adjusted; accessed via FRED",
  };
}

async function getFred(series, monthly = false) {
  const start = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}&cosd=${start}`;
  const rows = (await getText(url)).trim().split(/\r?\n/);
  for (let i = rows.length - 1; i > 0; i--) {
    const [date, raw] = rows[i].split(",");
    const value = Number(raw);
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      raw?.trim() &&
      Number.isFinite(value)
    )
      return { date: monthly ? date.slice(0, 7) : date, value };
  }
  throw new Error(`No recent ${series} observation`);
}

async function getCape() {
  const html = await getText(sources.cape);
  const rows = html.matchAll(
    /<tr[^>]*>\s*<td[^>]*>([^<]+)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/gi
  );
  for (const row of rows) {
    const date = new Date(row[1].trim());
    const number = row[2]
      .replace(/<[^>]+>/g, " ")
      .replace(/&[^;]+;/g, " ")
      .match(/\d+(?:\.\d+)?/);
    const value = Number(number?.[0]);
    if (Number.isFinite(date.getTime()) && value > 5 && value < 100)
      return {
        date: date.toISOString().slice(0, 10),
        value,
        earningsYield: Math.round(10000 / value) / 100,
        source: "Multpl Shiller P/E table",
      };
  }
  throw new Error("CAPE observation missing");
}

export async function getMarket() {
  const jobs = [
    getCpi(),
    capeWithFallback(),
    getFred("DFII10"),
    getFred("EXPINF10YR", true),
  ];
  const settled = await Promise.allSettled(jobs);
  for (const result of settled)
    if (result.status === "rejected")
      console.warn(result.reason.message, result.reason.cause?.code);
  const values = settled.map((x) =>
    x.status === "fulfilled" ? x.value : null
  );
  return {
    fetchedAt: new Date().toISOString(),
    cpi: values[0],
    cape: values[1],
    tips: values[2],
    expectedInflation: values[3],
    sources: { ...sources, cape: values[1]?.url || sources.cape },
    available: settled.map((x) => x.status === "fulfilled"),
  };
}

async function capeWithFallback() {
  const url =
    "https://www.longtermtrends.net/sp500-price-earnings-shiller-pe-ratio/";
  try {
    const primary = await getCape();
    return { ...primary, url: sources.cape };
  } catch {
    const text = (await getText(url))
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ");
    const match = text.match(
      /As of ([A-Za-z]+ \d{1,2}, \d{4}), the PE Ratio.{1,130}?Shiller PE ratio.{0,100}?stands at ([\d.]+\d)/i
    );
    if (!match) throw new Error("Shiller P/E unavailable");
    const date = new Date(match[1] + " UTC").toISOString().slice(0, 10);
    const value = Number(match[2]);
    if (!(value > 5 && value < 100)) throw new Error("Invalid Shiller P/E");
    return {
      date,
      value,
      earningsYield: Math.round(10000 / value) / 100,
      source: "LongtermTrends",
      url,
    };
  }
}
