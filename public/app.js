import {
  initialAssets,
  sampleProfiles,
  migrate,
  plan,
  fresh,
  investmentRates,
  badAssetName,
  targetTotal,
  rebalanceTargets,
  dropRange,
} from "./planner.js";
import {
  showMarket,
  plotPlan,
  allocationRows,
  allocationHtml,
  escapeText,
  money,
  pct,
} from "./market-view.js";
import { createCalculator } from "./calculator.js";

const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const key = "margin-map-v3";
const modeKey = "margin-map-mode";
const calculatorKey = "margin-map-calculator-v1";
const legacy = ["margin-map-v2", "margin-map-v1"];
const num = (id) => Number($(id).value);
let saved = null,
  sampleId = null,
  draft = null,
  manualRates = null,
  manualFormOpen = false,
  market = null,
  loading = false,
  assets,
  screen,
  mode = "consumer",
  calculatorSaved = null,
  calculatorRates = null;
const defaultInflation = () =>
  fresh(market?.expectedInflation, 60) ? market.expectedInflation.value : 2.5;
const baseProfile = () =>
  sampleId ? sampleProfiles(defaultInflation())[sampleId] : saved;
const activeProfile = () => draft || baseProfile();
function effectiveRates(manual = manualRates) {
  const live = investmentRates(market);
  if (live) return { ...live, source: "live" };
  if (manual) return { ...manual, source: "manual" };
  return null;
}
try {
  if (localStorage.getItem(modeKey) === "calculator") mode = "calculator";
  saved =
    JSON.parse(localStorage.getItem(key)) ||
    migrate(
      JSON.parse(
        localStorage.getItem(legacy[0]) || localStorage.getItem(legacy[1]),
      ),
    );
  if (!Array.isArray(saved?.assets) || saved.assets.length < 2) saved = null;
  const stored = localStorage.getItem(calculatorKey);
  if (stored !== null) calculatorSaved = JSON.parse(stored);
  else {
    // The modes once shared a plan. Copy it once for anyone who had already
    // used the calculator; storing null marks everyone else as done.
    if (localStorage.getItem(modeKey)) calculatorSaved = structuredClone(saved);
    localStorage.setItem(calculatorKey, JSON.stringify(calculatorSaved));
  }
  // Only the calculator has target ranges.
  saved?.assets.forEach(dropRange);
} catch {
  $("storage").textContent = "Storage unavailable";
}

function store(name, value) {
  try {
    localStorage.setItem(name, value);
  } catch {
    $("storage").textContent = "Couldn’t save on this device";
  }
}
function persist(profile) {
  saved = profile;
  sampleId = null;
  draft = null;
  store(key, JSON.stringify(saved));
}

const calculator = createCalculator({
  saved: () => calculatorSaved,
  save: (profile) => {
    calculatorSaved = profile;
    store(calculatorKey, JSON.stringify(profile));
  },
  market: () => market,
  loading: () => loading,
  inflation: defaultInflation,
  rates: () => effectiveRates(calculatorRates),
  liveRates: () => investmentRates(market),
  setManualRates: (rates) => (calculatorRates = rates),
  refresh: () => loadMarket(true),
});

const steps = all(".step").map((el) => el.id);
const dots = $("steps");
dots.setAttribute("aria-valuemax", steps.length - 1);
dots.innerHTML = steps.slice(1).map(() => "<span></span>").join("");
let changing = false;

async function go(id) {
  if (changing || screen === id) return;
  const previous = $(screen);
  const next = $(id);
  const animate =
    previous?.animate &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (animate) {
    changing = true;
    previous.inert = true;
    await previous
      .animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 140,
        easing: "ease-in",
      })
      .finished.catch(() => {});
    previous.inert = false;
    changing = false;
  }
  if (previous) previous.hidden = true;
  screen = id;
  const index = steps.indexOf(id);
  $("controls").hidden = index < 0;
  $("modeToggle").hidden = index > 0;
  $("modeToggle").textContent =
    id === "calculator" ? "Switch to guided mode" : "Switch to calculator mode";
  $("back").hidden = index === 0;
  $("cancel").hidden = index === 0 ? !saved : !saved && !sampleId;
  dots.hidden = index <= 0;
  dots.setAttribute("aria-valuenow", Math.max(1, index));
  [...dots.children].forEach((dot, i) =>
    dot.classList.toggle("current", i === index - 1),
  );
  if (id === "results") {
    all("#results details").forEach((el) => (el.open = false));
    renderPlan();
  }
  if (id === "calculator") calculator.open();
  if (id === "mortgage") updateLoan();
  next.hidden = false;
  window.scrollTo(0, 0);
  next.querySelector("h1").focus({ preventScroll: true });
  if (animate)
    next.animate(
      [
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 300, easing: "cubic-bezier(.2,.7,.3,1)" },
    );
}

const home = () =>
  mode === "calculator"
    ? "calculator"
    : saved || sampleId
      ? "results"
      : "intro";
function setMode(next) {
  mode = next;
  store(modeKey, mode);
}
// /#calculator and /?calculator open the calculator directly.
const linksToCalculator = () =>
  location.hash === "#calculator" ||
  new URLSearchParams(location.search).has("calculator");
function unlinkCalculator() {
  const url = new URL(location.href);
  if (url.hash === "#calculator") url.hash = "";
  url.searchParams.delete("calculator");
  history.replaceState(null, "", url);
}
$("modeToggle").onclick = () => {
  if (changing) return;
  setMode(mode === "calculator" ? "consumer" : "calculator");
  // Otherwise a reload would reopen the calculator.
  if (mode === "consumer" && linksToCalculator()) unlinkCalculator();
  go(home());
};
window.addEventListener("hashchange", () => {
  if (changing || !linksToCalculator()) return;
  setMode("calculator");
  go(home());
});

function advance(e) {
  e.preventDefault();
  go(steps[steps.indexOf(screen) + 1]);
}
for (const id of steps.slice(0, -1)) {
  const step = $(id);
  if (step.matches("form")) step.onsubmit = advance;
  else
    step.querySelector(".advance").onclick = (e) => {
      e.preventDefault();
      if (id === "intro") {
        sampleId = null;
        draft = null;
        prepare(saved);
      }
      go(steps[steps.indexOf(screen) + 1]);
    };
}
$("back").onclick = () => go(steps[steps.indexOf(screen) - 1]);
$("cancel").onclick = () => go("results");
$("trySample").onclick = () => {
  sampleId = "homeowner";
  draft = null;
  go("results");
};
$("viewSamples").onclick = () => {
  sampleId = "homeowner";
  draft = null;
  all("#results details").forEach((el) => (el.open = false));
  renderPlan();
  window.scrollTo(0, 0);
};
$("startOwn").onclick = () => {
  sampleId = null;
  draft = null;
  if (saved) {
    all("#results details").forEach((el) => (el.open = false));
    renderPlan();
    window.scrollTo(0, 0);
  } else {
    prepare(null);
    go("numbers");
  }
};
$("exitSample").onclick = () => {
  sampleId = null;
  draft = null;
  if (saved) {
    all("#results details").forEach((el) => (el.open = false));
    renderPlan();
    window.scrollTo(0, 0);
  } else {
    prepare(null);
    go("intro");
  }
};
for (const tab of all(".sampleTab")) {
  tab.onclick = () => {
    sampleId = tab.dataset.sample;
    draft = null;
    renderPlan();
  };
}

function sizeInlineMonthly() {
  const input = $("whatIfMonthly");
  input.style.width = Math.max(2.5, input.value.length + 0.5) + "ch";
}
function updateDraft(mutate) {
  const base = baseProfile();
  if (!base) return;
  draft ??= structuredClone(base);
  mutate(draft);
  renderPlan({ preserveInputs: true });
}
$("whatIfMonthly").oninput = ({ target }) => {
  sizeInlineMonthly();
  const value = Number(target.value);
  if (!Number.isFinite(value) || value < 0 || value > 1e11) return;
  updateDraft((p) => {
    p.monthly = value;
  });
};
$("whatIfTarget").oninput = ({ target }) => {
  const value = Number(target.value);
  if (!Number.isFinite(value) || value < 0 || value > 1e11) return;
  updateDraft((p) => {
    p.cashTarget = value;
    delete p.expenses;
    delete p.reserveMonths;
  });
};
$("whatIfRate").oninput = ({ target }) => {
  const value = Number(target.value);
  if (!Number.isFinite(value) || value < 0 || value > 30) return;
  updateDraft((p) => {
    if (p.loan) p.loan.mortgageRate = value;
  });
};
$("whatIfReset").onclick = () => {
  draft = null;
  renderPlan();
};
$("whatIfSave").onclick = () => {
  if (!draft) return;
  const { label, ...clean } = draft;
  persist(clean);
  renderPlan();
};

function includeReserve(enabled) {
  $("reserveFields").hidden = !enabled;
  $("addReserve").hidden = enabled;
  $("addReserve").setAttribute("aria-expanded", enabled);
  $("skipReserve").textContent = enabled
    ? "Leave out emergency fund"
    : "Skip for now";
  all("#budget input").forEach((input) => (input.disabled = !enabled));
}
$("addReserve").onclick = () => {
  includeReserve(true);
  $("cash").focus();
};
$("skipReserve").onclick = () => {
  includeReserve(false);
  go("mortgage");
};

function field(id, label, unit = "$", max = 1e11, min = 0, required = true) {
  return `<label>${label}<span class="input ${unit === "$" ? "prefix" : ""}"><span>${unit}</span><input class="ds-input" id="${id}" type="number" inputmode="decimal" step="${unit === "mo" ? 1 : id === "mortgageRate" ? 0.001 : 0.01}" ${required ? "required " : ""}min="${min}" max="${max}" placeholder="0"></span></label>`;
}
$("budget").innerHTML =
  field("cash", "Current emergency fund balance", "$", 1e11, 0, false) +
  field("cashTarget", "Target emergency fund balance");
$("terms").innerHTML =
  field("mortgageBalance", "Remaining principal", "$", 1e11, 0.01) +
  field("mortgageRate", "Annual interest rate", "%", 30);
$("assumption").innerHTML = field(
  "planningInflation",
  "Planning inflation",
  "%",
  30,
  -5,
);

function sizeMonthly() {
  $("monthly").style.width =
    Math.max(1.2, $("monthly").value.length + 0.3) + "ch";
}
$("monthly").oninput = sizeMonthly;
function prepare(source = saved) {
  const legacyTarget =
    source?.expenses != null && source?.reserveMonths != null
      ? source.expenses * source.reserveMonths
      : undefined;
  const defaults = {
    ...source,
    ...source?.loan,
    cashTarget: source?.cashTarget ?? legacyTarget,
  };
  for (const input of all("#monthly, #budget input, #terms input"))
    input.value =
      input.id === "cash"
        ? Number(defaults.cash)
          ? defaults.cash
          : ""
        : (defaults[input.id] ?? "");
  sizeMonthly();
  $("planningInflation").value =
    defaults.planningInflation ?? defaultInflation();
  $("mortgage").elements.owns.value = source
    ? source.loan
      ? "yes"
      : "no"
    : "";
  $("assumptions").open = false;
  assets = structuredClone(source?.assets || initialAssets());
  drawAssets();
  includeReserve(source?.cash != null || defaults.cashTarget != null);
  cashGoal();
  updateLoan();
}

function cashGoal() {
  const current = Number($("cash").value) || 0;
  const target = Number($("cashTarget").value) || 0;
  $("cashGoal").textContent = $("cashTarget").value
    ? target > current
      ? `${money(target - current)} left to reach your ${money(target)} target.`
      : `Your ${money(target)} target is already funded.`
    : "A common target is 3 to 6 months of essential expenses.";
}
$("budget").oninput = cashGoal;

function drawAssets() {
  $("assets").innerHTML = assets
    .map(
      (a, i) => `<div class="assetRow">
    ${a.custom ? `<input class="ds-input" id="name${i}" aria-label="Asset name ${i + 1}" value="${escapeText(a.name)}" placeholder="Asset name" maxlength="32" required>` : `<strong>${escapeText(a.name)}</strong>`}
    ${field("amount" + i, `<span class="ds-sr-only">${a.custom ? "Asset " + (i + 1) : escapeText(a.name)} balance</span>`, "$", 1e11, 0, false)}
    ${field("target" + i, `<span class="ds-sr-only">${a.custom ? "Asset " + (i + 1) : escapeText(a.name)} target</span>`, "%", 100, 0, false)}
    ${i >= 2 ? `<button type="button" class="link remove" aria-label="Remove ${escapeText(a.name) || "asset"}" data-remove="${i}">×</button>` : ""}
    </div>`,
    )
    .join("");
  assets.forEach((a, i) => {
    $("amount" + i).value = Number(a.balance) ? a.balance : "";
    $("target" + i).value = Number(a.target) ? a.target : "";
  });
  $("options").innerHTML = ["Gold", "Crypto", "Custom asset"]
    .filter((name) => !assets.some((a) => !a.custom && a.name === name))
    .map(
      (name) =>
        `<button type="button" class="link" data-add="${name}">+ ${name}</button>`,
    )
    .join("");
  validateAssets();
}

function validateAssets() {
  assets.forEach((a, i) => {
    if (a.custom)
      $("name" + i).setCustomValidity(
        badAssetName(assets, i) ? "Choose a unique name for this asset." : "",
      );
  });
  const total = targetTotal(assets);
  $("total").textContent = pct(total) + " total";
  $("total").classList.toggle("error", total !== 100);
  $("target0").setCustomValidity(
    total === 100 ? "" : "Adjust your targets so they add up to 100%.",
  );
}
function balanceTargets(index) {
  rebalanceTargets(assets, index);
  for (const i of [0, 1])
    if (i !== index) $("target" + i).value = assets[i].target || "";
}
$("assets").oninput = ({ target }) => {
  const [, type, index] = target.id.match(/^(amount|name|target)(\d+)$/);
  const i = Number(index);
  if (type === "name") assets[i].name = target.value;
  else if (type === "amount") assets[i].balance = target.value;
  else {
    assets[i].target = Number(target.value) || 0;
    balanceTargets(i);
  }
  validateAssets();
};
$("options").onclick = ({ target }) => {
  const name = target.dataset.add;
  if (!name) return;
  const custom = name === "Custom asset";
  assets.push({ name: custom ? "" : name, custom, balance: 0, target: 0 });
  drawAssets();
  $((custom ? "name" : "amount") + (assets.length - 1)).focus();
};
$("assets").onclick = ({ target }) => {
  if (!target.dataset.remove) return;
  assets.splice(Number(target.dataset.remove), 1);
  balanceTargets();
  drawAssets();
  $("options").querySelector("button").focus();
};

function manualRateDefaults() {
  const stocks =
    manualRates?.stocks ??
    (fresh(market?.cape, 45) ? market.cape.earningsYield : "");
  const bonds =
    manualRates?.bonds ?? (fresh(market?.tips, 14) ? market.tips.value : "");
  return { stocks, bonds };
}

function manualRatesHtml(prefix) {
  const { stocks, bonds } = manualRateDefaults();
  return `<div class="manualRatesForm" data-manual="${prefix}">
    <div class="manualRatesFields">
      <label>Stock real return<span class="input"><span>%</span><input class="ds-input" id="${prefix}Stocks" type="number" inputmode="decimal" min="-10" max="25" step="0.01" placeholder="3.5" value="${stocks}"></span></label>
      <label>Bond / TIPS real yield<span class="input"><span>%</span><input class="ds-input" id="${prefix}Bonds" type="number" inputmode="decimal" min="-10" max="25" step="0.01" placeholder="2.0" value="${bonds}"></span></label>
    </div>
    <p class="manualRatesError" id="${prefix}Error" role="alert" hidden></p>
    <div class="manualRatesActions">
      <button type="button" class="ds-btn ds-btn-primary" id="${prefix}Apply">Apply estimates</button>
      <button type="button" class="link" id="${prefix}Cancel">Cancel</button>
    </div>
  </div>`;
}

function bindManualRates(prefix) {
  const apply = $(prefix + "Apply");
  const cancel = $(prefix + "Cancel");
  if (!apply) return;
  apply.onclick = () => {
    const stocksRaw = $(prefix + "Stocks").value.trim();
    const bondsRaw = $(prefix + "Bonds").value.trim();
    const stocks = Number(stocksRaw);
    const bonds = Number(bondsRaw);
    const err = $(prefix + "Error");
    if (
      !stocksRaw ||
      !bondsRaw ||
      !Number.isFinite(stocks) ||
      !Number.isFinite(bonds) ||
      stocks < -10 ||
      stocks > 25 ||
      bonds < -10 ||
      bonds > 25
    ) {
      err.textContent = "Enter both real return estimates between -10% and 25%.";
      err.hidden = false;
      return;
    }
    manualRates = { stocks, bonds };
    manualFormOpen = false;
    if (screen === "results") renderPlan({ preserveInputs: true });
  };
  cancel.onclick = () => {
    manualFormOpen = false;
    if (screen === "results") renderPlan({ preserveInputs: true });
  };
}

function updateLoan() {
  const yes = $("mortgage").elements.owns.value === "yes";
  $("loan").hidden = !yes;
  all("#loan input").forEach((el) => (el.disabled = !yes));
  const inflation = num("planningInflation");
  const cost =
    100 * ((1 + num("mortgageRate") / 100) / (1 + inflation / 100) - 1);
  $("realRate").textContent =
    ($("mortgageRate").value &&
    $("planningInflation").value &&
    Number.isFinite(cost)
      ? `Estimated real interest rate of ${pct(cost)}. `
      : "") +
    `We assume ${pct(inflation)} annual inflation. Adjust this below if needed.`;
}
$("mortgage").oninput = updateLoan;
$("useExpectedInflation").onclick = () => {
  $("planningInflation").value = market.expectedInflation.value;
  updateLoan();
};
$("planningInflation").oninvalid = () => {
  $("assumptions").open = true;
};

$("mortgage").onsubmit = (e) => {
  e.preventDefault();
  persist({
    monthly: num("monthly"),
    ...($("reserveFields").hidden
      ? {}
      : {
          cash: num("cash") || 0,
          cashTarget: num("cashTarget"),
        }),
    assets: assets.map((a) => ({
      ...a,
      name: a.name.trim(),
      balance: Number(a.balance) || 0,
      target: Number(a.target) || 0,
    })),
    loan:
      $("mortgage").elements.owns.value === "yes"
        ? {
            mortgageBalance: num("mortgageBalance"),
            mortgageRate: num("mortgageRate"),
            planningInflation: num("planningInflation"),
          }
        : null,
  });
  go("results");
};
$("edit").onclick = () => {
  prepare(activeProfile());
  go("numbers");
};

$("reset").onclick = () => {
  if (
    !confirm(
      "Clear your guided plan on this device and restart the guide? Calculator numbers are kept.",
    )
  )
    return;
  try {
    for (const k of [key, ...legacy]) localStorage.removeItem(k);
  } catch {
    $("storage").textContent = "Couldn’t clear browser storage";
    return;
  }
  saved = null;
  sampleId = null;
  draft = null;
  prepare();
  go("intro");
};

function decisionCardHtml(loan, result) {
  const { cost, yieldEstimate, spread, breakevenMortgageRate, confidence } =
    result;
  if (!loan || spread === null) return "";
  const isClose = confidence === "close";
  const relation = isClose ? "close to" : spread >= 0 ? "above" : "below";
  const headline = `Your ${pct(loan.mortgageRate)} interest saved is ${relation} the ~${pct(breakevenMortgageRate)} investing estimate.`;
  return `<div class="decisionCard${isClose ? " close" : ""}">
    <div class="decisionHeader">
      <span class="decisionEyebrow">Rule of thumb · Mortgage vs. investing</span>
      ${isClose ? '<span class="confidenceBadge close">Close call</span>' : ""}
    </div>
    <p class="decisionHeadline">${headline}</p>
    <div class="compareGrid">
      <div class="compareCol">
        <span class="compareLabel">Money saved · Mortgage principal</span>
        <strong>${pct(loan.mortgageRate)} <small>interest avoided</small></strong>
        <span class="compareMeta">Guaranteed · locked in home equity</span>
      </div>
      <div class="compareCol">
        <span class="compareLabel">Money earned · Stock/bond mix</span>
        <strong>~${pct(breakevenMortgageRate)} <small>estimated return</small></strong>
        <span class="compareMeta">Uncertain · stays liquid</span>
      </div>
    </div>
    <p class="compareFootnote">Compared after ${pct(loan.planningInflation)} assumed inflation (${pct(cost)} vs. ~${pct(yieldEstimate)} real). These aren’t apples-to-apples—the rate comparison is only a heuristic.</p>
    <div class="considerations">
      <strong>${isClose ? "Within 0.5%—weigh these factors more than the narrow rate gap:" : "Beyond this rule of thumb, weigh:"}</strong>
      <ul>
        <li><b>Liquidity:</b> Extra principal is hard to access without selling or borrowing.</li>
        <li><b>Taxes:</b> 401(k)/IRA tax breaks or itemized mortgage interest can shift the math.</li>
        <li><b>Risk:</b> Avoided interest is certain; stock returns fluctuate and can lose value.</li>
      </ul>
    </div>
  </div>`;
}

function renderPlan({ preserveInputs = false } = {}) {
  const profile = activeProfile();
  if (!profile) return;
  const preview = Boolean(sampleId);
  $("sampleBanner").hidden = !preview;
  if (preview) {
    for (const tab of all(".sampleTab"))
      tab.setAttribute("aria-pressed", String(tab.dataset.sample === sampleId));
    $("startOwn").textContent = saved
      ? "Return to my plan"
      : "Enter my own numbers";
  }
  $("edit").textContent = preview ? "Edit these numbers" : "Edit my numbers";
  $("viewSamples").hidden = preview;
  $("exitSample").hidden = !preview;
  $("exitSample").textContent = saved ? "Return to my plan" : "Back to welcome";
  $("reset").hidden = preview;

  const { monthly, loan, cash, assets } = profile;
  const rates = effectiveRates();
  const result = plan(profile, rates);
  const {
    reserve,
    principal,
    investments,
    waiting,
    cost,
    yieldEstimate,
    gap,
    goal,
  } = result;
  const hasCash = cash != null || profile.cashTarget != null;
  const hasLoan = Boolean(loan);
  $("whatIfExtras").hidden = !hasCash && !hasLoan;
  $("whatIfTargetWrap").hidden = !hasCash;
  $("whatIfRateWrap").hidden = !hasLoan;
  if (!preserveInputs || document.activeElement !== $("whatIfMonthly")) {
    $("whatIfMonthly").value = monthly;
    sizeInlineMonthly();
  }
  if (hasCash && (!preserveInputs || document.activeElement !== $("whatIfTarget")))
    $("whatIfTarget").value = goal;
  if (hasLoan && (!preserveInputs || document.activeElement !== $("whatIfRate")))
    $("whatIfRate").value = loan.mortgageRate;

  $("whatIfBar").hidden = !draft;
  if (draft) {
    $("whatIfStatus").textContent = preview
      ? "Tweaking sample · Not saved"
      : "Previewing changes · Not saved yet";
    $("whatIfSave").textContent = preview ? "Save as my plan" : "Save changes";
  }
  $("month").textContent = new Date().toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  $("migration").hidden = preview || Boolean(draft) || !profile.migrated;
  const rows = allocationRows(profile, result);
  const total = assets.reduce((s, a) => s + a.balance, 0);
  const reason = [];
  if (!monthly)
    reason.push(
      "Enter the amount you can set aside this month to see your plan.",
    );
  if (reserve)
    reason.push(
      `Your emergency fund is ${money(gap)} short of your ${money(goal)} target. Fill that gap first.`,
    );
  if (principal)
    reason.push(
      `Paying down principal saves an estimated ${pct(cost)} after inflation, compared with ${pct(yieldEstimate)} for the proposed stock and bond mix.`,
    );
  if (waiting)
    reason.push(
      loading
        ? "Checking market rates before comparing your loan with investing."
        : "The mortgage comparison needs current Shiller P/E and TIPS readings—or temporary manual estimates—before deciding on the pending amount.",
    );
  if (investments.some(Boolean)) {
    if (loan && !principal && yieldEstimate !== null)
      reason.push(
        `The stock and bond estimate of ${pct(yieldEstimate)} exceeds your inflation-adjusted loan rate of ${pct(cost)}.`,
      );
    const under = assets.filter(
      (a, i) =>
        investments[i] && total && (a.balance / total) * 100 < a.target - 0.01,
    );
    if (under.length) {
      const a = under[0];
      reason.push(
        `Your ${escapeText(a.name)} allocation is ${pct((a.balance / total) * 100)}, below your ${pct(a.target)} target. New savings can narrow that gap without selling anything.`,
      );
    } else if (!principal && !waiting) {
      const mix = assets
        .filter((a) => a.target)
        .map((a) => pct(a.target) + " " + escapeText(a.name));
      reason.push(
        `${total ? "Your contributions follow your chosen mix." : "You’re starting from zero."} Your target is ${new Intl.ListFormat("en").format(mix)}.`,
      );
    } else {
      reason.push(
        "Your additional assets follow their own targets, separate from the loan comparison.",
      );
    }
  }
  $("allocationBody").innerHTML = allocationHtml(rows, monthly);

  const manualNotice =
    rates?.source === "manual"
      ? `<p class="manualNotice">Using manual real return estimates (Stocks ${pct(rates.stocks)}, Bonds ${pct(rates.bonds)}). <button type="button" class="link" id="editResultManual">Edit</button> · <button type="button" class="link" id="clearResultManual">Clear</button> · <button type="button" class="link" id="retryManual">Retry live readings</button></p>`
      : "";
  const pendingTools =
    waiting && !loading
      ? `<div class="pendingActions"><button type="button" class="link" id="retry">Refresh readings</button>${manualFormOpen ? "" : ' · <button type="button" class="link" id="openResultManual">Enter rates manually</button>'}</div>`
      : "";
  const showManualForm =
    manualFormOpen && !investmentRates(market) && (waiting || rates?.source === "manual");

  $("planWhy").innerHTML = `${decisionCardHtml(loan, result)}
  <div class="why"><h2>Why this plan?</h2><p>${reason.join(" ")}</p>
  ${manualNotice}${pendingTools}${showManualForm ? manualRatesHtml("resultManual") : ""}</div>`;

  if ($("retry")) $("retry").onclick = () => loadMarket(true);
  if ($("retryManual")) $("retryManual").onclick = () => loadMarket(true);
  if ($("openResultManual")) {
    $("openResultManual").onclick = () => {
      manualFormOpen = true;
      renderPlan({ preserveInputs: true });
    };
  }
  if ($("editResultManual")) {
    $("editResultManual").onclick = () => {
      manualFormOpen = true;
      renderPlan({ preserveInputs: true });
    };
  }
  if ($("clearResultManual")) {
    $("clearResultManual").onclick = () => {
      manualRates = null;
      manualFormOpen = false;
      renderPlan({ preserveInputs: true });
    };
  }
  bindManualRates("resultManual");

  $("method").innerHTML =
    `<p>This plan assumes you have already covered essential bills, high-interest debt, and any employer retirement match.</p>
  <p>${cash != null ? `Your cash goal is ${money(goal)}. We set aside ${money(reserve)} this month. ` : ""}For each investment, we calculate its target value after adding your available savings, then divide contributions in proportion to the shortfalls. We never suggest selling.</p>
  ${loan ? `<p>We adjust your ${loan.mortgageRate}% mortgage rate for ${pct(loan.planningInflation)} inflation by dividing one plus the rate by one plus inflation and subtracting one. That gives ${pct(cost)} in real terms.</p><p>We compare that cost with the weighted yield of the proposed stock and bond contributions. If the loan cost is at least as high, those dollars go to principal up to your outstanding balance. Extra assets follow your targets separately.</p>` : "<p>Without a mortgage, your targets determine the split. Market yields are for context only.</p>"}
  <p>${rates ? `${rates.source === "manual" ? "Manual stock real return" : "Stock earnings yield (1 ÷ Shiller P/E)"} is ${pct(rates.stocks)}. ${rates.source === "manual" ? "Manual bond real yield" : "The 10-year TIPS yield"} is ${pct(rates.bonds)}.` : "Current yield estimates are unavailable."} We require Shiller P/E within 45 days and TIPS within 14 days for an automatic loan comparison. Estimates ignore volatility, taxes, fees, rate changes and deductions. Your investments may perform differently.</p>`;

  $("balances").innerHTML =
    `${cash != null ? `<p>Emergency cash · ${money(cash)} of ${money(goal)}</p>` : ""}
    ${loan ? `<p>Mortgage · ${money(loan.mortgageBalance)} at ${loan.mortgageRate}%</p>` : ""}
    <table><thead><tr><th>Investment</th><th>Balance</th><th>Now</th><th>Target</th></tr></thead><tbody>
    ${assets.map((a) => `<tr><td>${escapeText(a.name)}</td><td>${money(a.balance)}</td><td>${total ? pct((a.balance / total) * 100) : "—"}</td><td>${pct(a.target)}</td></tr>`).join("")}</tbody></table>
    <div class="sectionLinks">
      <button type="button" class="link" data-jump="portfolio">Edit portfolio</button>
      <button type="button" class="link" data-jump="reserve">Edit emergency fund</button>
      <button type="button" class="link" data-jump="mortgage">Edit mortgage</button>
    </div>`;
  for (const btn of all("#balances [data-jump]")) {
    btn.onclick = () => {
      prepare(activeProfile());
      go(btn.dataset.jump);
    };
  }

  plotPlan(profile, result, rates, rates?.source || "example");
}

function renderScreen() {
  if (screen === "results") renderPlan({ preserveInputs: true });
  if (screen === "calculator") calculator.render();
}

async function loadMarket(force = false) {
  loading = true;
  showMarket(market, loading);
  renderScreen();
  try {
    const response = await fetch(
      force ? "/api/market?refresh=1" : "/api/market",
      {
        cache: force ? "no-store" : "default",
        signal: AbortSignal.timeout(25000),
      },
    );
    if (!response.ok) throw new Error("Market request failed");
    market = await response.json();
    if (investmentRates(market)) {
      manualRates = null;
      calculatorRates = null;
      manualFormOpen = false;
    }
  } catch {
    market = null;
  }
  loading = false;
  showMarket(market, loading);
  if (
    !saved?.loan &&
    !sampleId &&
    screen !== "mortgage" &&
    fresh(market?.expectedInflation, 60) &&
    !$("mortgage").elements.owns.value
  )
    $("planningInflation").value = market.expectedInflation.value;
  renderScreen();
}

$("refresh").onclick = () => loadMarket(true);
prepare();
if (linksToCalculator()) setMode("calculator");
go(home());
loadMarket();
