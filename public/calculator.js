import {
  badAssetName,
  bounds,
  centerTargets,
  dropRange,
  fresh,
  hasRange,
  initialAssets,
  plan,
  rebalanceTargets,
} from "./planner.js";
import {
  allocationHtml,
  allocationRows,
  dateLabel,
  escapeText,
  money,
  pct,
} from "./market-view.js";

const $ = (id) => document.getElementById(id);
const round = (n, digits = 2) => Number(n.toFixed(digits));
const value = (id, digits) => round(Number($(id).value) || 0, digits);
const show = (n) => n || "";

const percent = (id, label, value) =>
  `<span class="input"><span>%</span><input class="ds-input" id="${id}" aria-label="${label}" type="number" inputmode="decimal" min="0" max="100" step="any" placeholder="0" value="${value}"></span>`;

// `app` supplies shared state: saved(), save(profile), market(), loading(),
// inflation(), rates(), liveRates(), setManualRates(rates) and refresh().
export function createCalculator(app) {
  let assets = initialAssets();

  function drawAssets() {
    $("calcAssets").innerHTML = assets
      .map((a, i) => {
        const name = escapeText(a.name);
        const label = name || "Asset " + (i + 1);
        return `<div class="calcAsset">
      ${a.custom ? `<input class="ds-input" id="calcName${i}" aria-label="Asset name ${i + 1}" value="${name}" placeholder="Name" maxlength="32">` : `<strong>${name}</strong>`}
      <span class="input prefix"><span>$</span><input class="ds-input" id="calcBalance${i}" aria-label="${label} balance" type="number" inputmode="decimal" min="0" max="100000000000" step="any" placeholder="0" value="${show(a.balance)}"></span>
      <output id="calcNow${i}" aria-label="${label} current share"></output>
      ${percent("calcMin" + i, label + " min", show(bounds(a)[0]))}
      ${percent("calcMax" + i, label + " max", hasRange(a) ? a.max : "")}
      ${i >= 2 ? `<button type="button" class="link remove" aria-label="Remove ${label}" data-remove="${i}">×</button>` : ""}
    </div>`;
      })
      .join("");
    $("calcAdd").innerHTML = ["Gold", "Crypto", "Custom asset"]
      .filter((name) => !assets.some((a) => !a.custom && a.name === name))
      .map(
        (name) =>
          `<button type="button" class="link" data-add="${name}">+ ${name}</button>`,
      )
      .join("");
  }

  function open() {
    const profile = app.saved();
    const { loan } = profile || {};
    const legacyTarget = profile?.expenses * profile?.reserveMonths || 0;
    $("calcMonthly").value = show(profile?.monthly);
    $("calcCash").value = show(profile?.cash);
    $("calcCashTarget").value = show(profile?.cashTarget ?? legacyTarget);
    $("calcPrincipal").value = show(loan?.mortgageBalance);
    $("calcRate").value = loan?.mortgageRate ?? "";
    $("calcInflation").value = loan?.planningInflation ?? "";
    const rates = app.rates();
    const manual = rates?.source === "manual" ? rates : null;
    $("calcStocks").value = manual?.stocks ?? "";
    $("calcBonds").value = manual?.bonds ?? "";
    assets = structuredClone(profile?.assets || initialAssets());
    drawAssets();
    render();
  }

  function read() {
    const hasCash = $("calcCash").value || $("calcCashTarget").value;
    return {
      monthly: value("calcMonthly"),
      ...(hasCash
        ? { cash: value("calcCash"), cashTarget: value("calcCashTarget") }
        : {}),
      assets: assets.map((a) => {
        const asset = { ...a, name: a.name.trim() };
        if (a.min === a.max) dropRange(asset);
        return asset;
      }),
      loan: value("calcPrincipal")
        ? {
            mortgageBalance: value("calcPrincipal"),
            mortgageRate: value("calcRate", 3),
            planningInflation: $("calcInflation").value
              ? value("calcInflation")
              : app.inflation(),
          }
        : null,
    };
  }

  // Returns a message for the first problem, or "" when the inputs are usable.
  function problem() {
    $("calcRate").required = value("calcPrincipal") > 0;
    assets.forEach((a, i) => {
      if (a.custom)
        $("calcName" + i).setCustomValidity(
          badAssetName(assets, i) ? "Choose a unique name." : "",
        );
    });
    const invalid = $("calcForm").querySelector("input:invalid");
    if (invalid) {
      const label =
        invalid.getAttribute("aria-label") ||
        invalid.closest("label").firstChild.textContent.trim();
      return `${label}: ${invalid.validationMessage}`;
    }
    return centerTargets(assets);
  }

  function renderReadings() {
    const { cape, tips, expectedInflation } = app.market() || {};
    const reading = (name, item, rate, days) =>
      `<div><dt>${name}</dt><dd>${item ? pct(rate) : "—"} <small>${item ? dateLabel(item.date) + (fresh(item, days) ? "" : " · stale") : app.loading() ? "loading" : "unavailable"}</small></dd></div>`;
    $("calcReturns").innerHTML =
      reading("Stocks (1 ÷ Shiller P/E)", cape, cape?.earningsYield, 45) +
      reading("Bonds (10-year TIPS)", tips, tips?.value, 14);
    $("calcReadings").innerHTML = reading(
      "Expected inflation",
      expectedInflation,
      expectedInflation?.value,
      60,
    );
    $("calcRefresh").disabled = app.loading();
  }

  function comparisonHtml(profile, result) {
    if (!profile.loan) return "";
    const { cost, yieldEstimate, spread, breakevenMortgageRate, confidence } =
      result;
    const row = (name, text) =>
      `<div><dt>${name}</dt><dd>${text}</dd></div>`;
    const known = spread !== null;
    return `<dl class="calcList">
      ${row("Mortgage, real", pct(cost))}
      ${row("Stock/bond mix, real", known ? pct(yieldEstimate) : "—")}
      ${row("Break-even mortgage rate", known ? pct(breakevenMortgageRate) : "—")}
      ${known ? row("Favors", (spread >= 0 ? "Mortgage" : "Investing") + (confidence === "close" ? " · close call" : "")) : ""}
    </dl>`;
  }

  function render() {
    const manual =
      !app.liveRates() && !app.loading() && value("calcPrincipal") > 0;
    $("calcManual").hidden = !manual;
    for (const id of ["calcStocks", "calcBonds"]) $(id).disabled = !manual;
    $("calcInflation").placeholder = app.inflation();
    renderReadings();

    const total = assets.reduce((sum, a) => sum + a.balance, 0);
    assets.forEach((a, i) => {
      $("calcNow" + i).textContent = total
        ? pct(round((a.balance / total) * 100, 1))
        : "—";
      // A blank max means a single target, so show it matching the min.
      $("calcMax" + i).placeholder = bounds(a)[0];
    });
    $("calcTotal").textContent = money(total);

    const message = problem();
    $("calcError").textContent = message;
    $("calcError").hidden = !message;
    $("calcOutput").hidden = Boolean(message);
    if (message) return false;
    const profile = read();
    const result = plan(profile, app.rates());
    $("calcOutput").innerHTML =
      allocationHtml(allocationRows(profile, result, true), profile.monthly) +
      (result.waiting
        ? `<p class="muted">${app.loading() ? "Loading market rates." : "Enter stock and bond real returns to resolve the pending amount."}</p>`
        : "") +
      comparisonHtml(profile, result);
    return profile;
  }

  function changed() {
    const profile = render();
    if (profile) app.save(profile);
  }

  $("calcForm").onsubmit = (e) => e.preventDefault();
  $("calcForm").oninput = ({ target }) => {
    if (target.id === "calcStocks" || target.id === "calcBonds") {
      const inputs = [$("calcStocks"), $("calcBonds")];
      const [stocks, bonds] = inputs.map((el) => Number(el.value));
      app.setManualRates(
        inputs.every((el) => el.value && el.validity.valid)
          ? { stocks, bonds }
          : null,
      );
      render();
      return;
    }
    const match = target.id.match(/^calc(Name|Balance|Min|Max)(\d+)$/);
    if (match) {
      const i = Number(match[2]);
      if (match[1] === "Name") assets[i].name = target.value;
      else if (match[1] === "Balance")
        assets[i].balance = round(Number(target.value) || 0);
      else {
        const number = round(Number(target.value) || 0);
        const asset = assets[i];
        if (match[1] === "Max" && target.value) {
          asset.min ??= asset.target;
          asset.max = number;
        } else if (match[1] === "Min" && hasRange(asset)) asset.min = number;
        else {
          asset.target = match[1] === "Min" ? number : bounds(asset)[0];
          dropRange(asset);
        }
        if (!assets.some(hasRange)) {
          rebalanceTargets(assets, i);
          for (const other of [0, 1])
            if (other !== i)
              $("calcMin" + other).value = show(assets[other].target);
        }
      }
    }
    changed();
  };
  $("calcAdd").onclick = ({ target }) => {
    const name = target.dataset.add;
    if (!name) return;
    const custom = name === "Custom asset";
    assets.push({ name: custom ? "" : name, custom, balance: 0, target: 0 });
    drawAssets();
    changed();
    $((custom ? "calcName" : "calcBalance") + (assets.length - 1)).focus();
  };
  $("calcAssets").onclick = ({ target }) => {
    if (!target.dataset.remove) return;
    assets.splice(Number(target.dataset.remove), 1);
    if (!assets.some(hasRange)) rebalanceTargets(assets);
    drawAssets();
    changed();
    $("calcAdd").querySelector("button").focus();
  };
  $("calcRefresh").onclick = () => app.refresh();

  return { open, render };
}
