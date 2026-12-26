import { chartModel, fresh, growth } from "./planner.js";

export const money = (n) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
export const pct = (n) => Number(n.toFixed(2)) + "%";
export const escapeText = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const $ = (id) => document.getElementById(id);

export function allocationRows(profile, result, includeZero = false) {
  const hasCash = profile.cash != null || profile.cashTarget != null;
  return [
    ["Emergency cash", result.reserve, "#287980", hasCash],
    ["Mortgage principal", result.principal, "#162c4e", profile.loan],
    ...profile.assets.map((a, i) => [
      escapeText(a.name),
      result.investments[i],
      ["#2848a9", "#6588be", "#906d40", "#704c79", "#42716b"][i % 5],
      true,
    ]),
    ["Pending comparison", result.waiting, "#968e83", false],
  ].filter(([, amount, , applies]) => amount > 0 || (includeZero && applies));
}

export function allocationHtml(rows, monthly) {
  const share = (amount) => (monthly ? (amount / monthly) * 100 : 0);
  return `
  ${monthly ? `<div class="bar" aria-hidden="true">${rows.map(([, amount, color]) => (amount ? `<span style="width:${share(amount)}%;background:${color}"></span>` : "")).join("")}</div>` : ""}
  ${rows.map(([name, amount, color]) => `<div class="transfer"><i style="background:${color}"></i><b>${name}</b><small>${pct(share(amount))}</small><strong>${money(amount)}</strong></div>`).join("")}`;
}
export const dateLabel = (date) =>
  new Date(date).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    day: date.length > 7 ? "numeric" : undefined,
    timeZone: "UTC",
  });

const x = (t) => 66 + t * 43;

function niceStep(range) {
  const rough = Math.max(range, 100) / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const scaled = rough / pow;
  const mult =
    scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10;
  return mult * pow;
}

function shortMoney(value) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e6) return sign + "$" + Number((abs / 1e6).toFixed(1)) + "M";
  if (abs >= 1000) return sign + "$" + Number((abs / 1000).toFixed(1)) + "k";
  return sign + "$" + Math.round(abs);
}

function axes(low, step, count) {
  const y = (v) => 204 - (184 * (v - low)) / (step * count);
  const grid =
    Array.from({ length: count + 1 }, (_, i) => {
      const value = low + i * step;
      return `<path d="M66 ${y(value)}h430" stroke="#e4ddd4" /><text x="54" y="${y(value) + 5}" text-anchor="end">${shortMoney(value)}</text>`;
    }).join("") +
    [0, 2, 4, 6, 8, 10]
      .map(
        (t) =>
          `<text x="${x(t)}" y="232" text-anchor="middle">${t ? t + " yr" : "Now"}</text>`,
      )
      .join("");
  return { y, grid };
}

function renderLines(series, basis) {
  const values = [basis, ...series.map((s) => growth(s.rate, 10, basis))];
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const step = niceStep(maxVal - minVal);
  const low = Math.floor(minVal / step) * step;
  const count = Math.max(2, Math.ceil((maxVal - low) / step));
  const { y, grid } = axes(low, step, count);
  const lines = series
    .map((s) => {
      const points = Array.from(
        { length: 11 },
        (_, i) => x(i) + "," + y(growth(s.rate, i, basis)),
      ).join(" ");
      const dashAttr = s.dash ? `stroke-dasharray="${s.dash}"` : "";
      return `<polyline points="${points}" stroke="${s.color}" stroke-width="${s.width || 3.5}" stroke-linejoin="round" fill="none" ${dashAttr}/><circle cx="496" cy="${y(growth(s.rate, 10, basis))}" r="5" fill="${s.color}" stroke="white" stroke-width="2"/>`;
    })
    .join("");
  const legend = series
    .map(
      (s) =>
        `<div><span class="swatch" style="--swatch:${s.color};--swatch-style:${s.swatchStyle || "solid"}">${s.label} · ${pct(s.rate)}</span><strong>${money(Math.round(growth(s.rate, 10, basis)))}</strong></div>`,
    )
    .join("");
  return { grid, lines, legend };
}

function mortgagePlot(model, rateSource) {
  const {
    basis,
    monthly,
    cappedToLoan,
    usedExampleAmount,
    usedExampleRates,
    mortgageRate,
    mixRate,
    nominalLoanRate,
    inflation,
  } = model;
  const series = [
    {
      label: "Debt & interest avoided",
      rate: mortgageRate,
      color: "#162c4e",
      swatchStyle: "solid",
    },
    {
      label: "Estimated investment value",
      rate: mixRate,
      color: "#287980",
      dash: "8 5",
      swatchStyle: "dashed",
    },
  ];
  const { grid, lines, legend } = renderLines(series, basis);
  const mortgageEnd = Math.round(growth(mortgageRate, 10, basis));
  const mixEnd = Math.round(growth(mixRate, 10, basis));
  const diff = Math.abs(mortgageEnd - mixEnd);
  const takeaway =
    mortgageEnd === mixEnd
      ? "Roughly even after ten years"
      : mortgageEnd > mixEnd
        ? `${money(diff)} more debt avoided than estimated investment value`
        : `${money(diff)} higher estimated investment value than debt avoided`;
  const basisNote = usedExampleAmount
    ? "Example $10,000 lump sum"
    : cappedToLoan
      ? `Your remaining ${money(basis)} mortgage balance`
      : `1 year of your savings (${money(monthly)}/mo)`;
  const badge = usedExampleRates
    ? '<span class="exampleLabel">Example market rates</span>'
    : rateSource === "manual"
      ? '<span class="exampleLabel">Manual return estimates</span>'
      : "";
  return {
    title: `What could ${money(basis)} do in 10 years?`,
    intro: `${basisNote}, comparing debt & interest avoided on your ${nominalLoanRate}% mortgage against estimated growth from your stock/bond mix in today’s dollars.`,
    chart: `
      ${badge}
      <div class="legend">${legend}</div>
      <svg viewBox="0 0 532 248" role="img" aria-label="Ten-year real-dollar heuristic comparing ${money(basis)} in debt and interest avoided against estimated investment value">
      ${grid}
      ${lines}
      </svg>
      <div class="takeaway"><strong>${takeaway}</strong>
      <p>Both lines are a rough heuristic in today’s dollars (assuming ${pct(inflation)} annual inflation)—not an apples-to-apples guarantee.</p></div>
      <p class="caption">${usedExampleRates ? "Using example market rates until live or manual yields are set. " : ""}Assumes the loan stays open for 10 years and steady real returns. Avoided debt builds illiquid home equity; stocks can lose value.</p>`,
    question: "How does this comparison work?",
    explanation: `<p>Your ${nominalLoanRate}% nominal mortgage rate equals about ${pct(mortgageRate)} per year after ${pct(inflation)} inflation. Each dollar put toward principal avoids that interest risk-free as long as the loan remains open—saving money rather than earning a liquid return.</p>
    <p>Your stock/bond mix reflects the weighted real yield estimate of your proposed stock and bond allocation (${pct(mixRate)}). Both curves are a simplified heuristic and exclude taxes, fees, and retirement account benefits. <a href="https://www.consumerfinance.gov/ask-cfpb/how-does-paying-down-a-mortgage-work-en-1943/" target="_blank" rel="noopener">How mortgage payments work ↗</a></p>`,
  };
}

function investmentPlot(model, rateSource) {
  const {
    basis,
    monthly,
    usedExampleAmount,
    usedExampleRates,
    stocks,
    bonds,
    mixRate,
    stockShare,
    bondShare,
  } = model;
  const series = [
    {
      label: "Stocks",
      rate: stocks,
      color: "#2848a9",
      swatchStyle: "solid",
    },
    {
      label: "10-year TIPS",
      rate: bonds,
      color: "#287980",
      dash: "8 5",
      swatchStyle: "dashed",
    },
  ];
  if (mixRate !== null) {
    series.push({
      label: `Your ${stockShare}/${bondShare} mix`,
      rate: mixRate,
      color: "#162c4e",
      dash: "3 4",
      width: 3,
      swatchStyle: "dotted",
    });
  }
  const { grid, lines, legend } = renderLines(series, basis);
  const stockEnd = Math.round(growth(stocks, 10, basis));
  const bondEnd = Math.round(growth(bonds, 10, basis));
  const mixEnd = mixRate !== null ? Math.round(growth(mixRate, 10, basis)) : null;
  const difference = Math.abs(stockEnd - bondEnd);
  const basisNote = usedExampleAmount
    ? "Compare ten years of growth on $10,000 in today’s dollars."
    : `1 year of your savings (${money(monthly)}/mo) compounded for ten years in today’s dollars.`;
  const badge = usedExampleRates
    ? '<span class="exampleLabel">Example rates</span>'
    : rateSource === "manual"
      ? '<span class="exampleLabel">Manual return estimates</span>'
      : "";
  return {
    title: `What could ${money(basis)} become in 10 years?`,
    intro: basisNote,
    chart: `
      ${badge}
      <div class="legend">${legend}</div>
      <svg viewBox="0 0 532 248" role="img" aria-label="Annual real compound growth of ${money(basis)} over ten years at the rates shown above">
      ${grid}
      ${lines}
      </svg>
      <div class="takeaway"><strong>${mixEnd !== null ? `${money(mixEnd)} projected with your ${stockShare}/${bondShare} mix` : `${money(difference)} apart after ten years`}</strong>
      <p>${mixEnd !== null ? `Stocks and 10-year TIPS finish ${money(difference)} apart in today’s dollars.` : "Even a small difference in annual real returns adds up over time."}</p></div>
      <p class="caption">${usedExampleRates ? "Current readings pending or unavailable. " : "Illustration only. "}Assumes steady real growth and reinvested earnings. Stocks can lose value.</p>`,
    question: "Where do these rates come from?",
    explanation: `<p>${usedExampleRates ? "The chart uses example rates until live Shiller P/E and TIPS readings (or your manual estimates) are available. Example rates never affect your plan." : rateSource === "manual" ? "This chart uses your manual return estimates. Clear them or refresh readings whenever live market data is available." : "We use the inverse of the Shiller P/E as a rough real stock return estimate. The TIPS yield is the real yield on inflation-protected Treasury bonds."} Earnings yield cannot predict stock returns. All lines show purchasing power before taxes and fees.</p>`,
  };
}

export function plotPlan(profile, planResult, rates, rateSource = "live") {
  const model = chartModel(profile, planResult, rates);
  const example =
    model.mode === "mortgage"
      ? mortgagePlot(model, rateSource)
      : investmentPlot(model, rateSource);
  $("resultsTitle").textContent = example.title;
  $("resultsIntro").textContent = example.intro;
  $("chart").innerHTML = example.chart;
  if ($("explanationTitle").textContent !== example.question)
    $("explanation").open = false;
  $("explanationTitle").textContent = example.question;
  $("comparison").innerHTML = example.explanation;
}

const icons = [
  "M3 4h3l3 12h10l3-9H7 M11 20h.1 M18 20h.1",
  "M4 20V4 M4 20h17 M7 15l5-6 4 3 5-7",
  "M3 9l9-6 9 6H3 M6 12v6m6-6v6m6-6v6 M3 21h18",
  "M5 19L19 5 M7 4a3 3 0 1 0 .01 6A3 3 0 0 0 7 4 M17 14a3 3 0 1 0 .01 6A3 3 0 0 0 17 14",
];

export function showMarket(data, loading) {
  const { cpi, cape, tips, expectedInflation } = data || {};
  const entries = [
    [
      "Inflation",
      cpi && pct(cpi.latest.yoy),
      cpi?.latest.month,
      95,
      "Consumer prices over the last 12 months",
      "https://fred.stlouisfed.org/series/CPIAUCNS",
    ],
    [
      "Shiller P/E",
      cape && cape.value.toFixed(2) + "×",
      cape?.date,
      45,
      "S&P 500 price divided by ten years of average inflation-adjusted earnings",
      data?.sources?.cape || "https://www.multpl.com/shiller-pe/table/by-month",
    ],
    [
      "10-year TIPS",
      tips && pct(tips.value),
      tips?.date,
      14,
      "Real yield on U.S. Treasury Inflation-Protected Securities",
      "https://fred.stlouisfed.org/series/DFII10",
    ],
    [
      "Expected inflation",
      expectedInflation && pct(expectedInflation.value),
      expectedInflation?.date,
      60,
      "Federal Reserve Bank of Cleveland 10-year expected inflation model (combining Treasury yields, inflation swaps, and surveys)",
      "https://fred.stlouisfed.org/series/EXPINF10YR",
    ],
  ];
  $("readings").innerHTML = entries
    .map(
      ([name, value, date, age, definition], i) => `<div>
    <div class="metric" title="${definition}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[i]}"/></svg>${name}</div>
    <strong>${value || "—"}</strong><small>${date ? dateLabel(date) + (fresh({ date }, age) ? "" : " · stale") : loading ? "Loading…" : "Unavailable"}</small></div>`,
    )
    .join("");
  $("feed").textContent =
    !loading && entries.some((e) => !e[1])
      ? "Some readings are unavailable. You can still enter your numbers."
      : "";
  $("inflation").textContent =
    (cpi
      ? `What cost $100 a year earlier cost about ${money(100 + cpi.latest.yoy)} in ${dateLabel(cpi.latest.month)}. `
      : "Inflation tracks how prices change over a year. ") +
    "Expected inflation estimates average annual inflation over the next ten years (Cleveland Fed model).";
  $("sourceBody").innerHTML =
    entries
      .map(
        ([name, , , , definition, url]) =>
          `<p><a href="${url}" target="_blank" rel="noopener">${name} ↗</a> · ${definition}.</p>`,
      )
      .join("") +
    '<p>The Shiller P/E is also called CAPE. Its earnings yield measures earnings per dollar of price. It cannot predict market returns. TIPS prices can change if you sell before maturity. <a href="https://www.treasurydirect.gov/marketable-securities/tips/" target="_blank" rel="noopener">About TIPS ↗</a></p>' +
    (cpi
      ? `<h3>Annual change in CPI-U</h3><div class="history">${cpi.history.map((item) => `<div class="row">${dateLabel(item.month)} <b>${item.yoy === null ? "—" : pct(item.yoy)}</b></div>`).join("")}</div>`
      : "");
  $("refresh").disabled = loading;
  $("useExpectedInflation").disabled = !fresh(expectedInflation, 60);
}
