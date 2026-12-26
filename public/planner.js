// Rates and weights use percentage points. Distribute in cents so the displayed
// transfers always add up to exactly the amount entered.
const cents = (n) => Math.round(n * 100);
export const initialAssets = () => [
  { name: "Stocks", balance: 0, target: 60 },
  { name: "Bonds", balance: 0, target: 40 },
];

const reservedNames = [
  "gold",
  "crypto",
  "emergency cash",
  "mortgage principal",
  "pending comparison",
];
export function badAssetName(assets, index) {
  const names = assets.map((a) => a.name.trim().toLowerCase());
  const name = names[index];
  return !name || names.indexOf(name) !== index || reservedNames.includes(name);
}

const round = (n) => Math.round(n * 100) / 100;
export const targetTotal = (assets) =>
  round(assets.reduce((sum, a) => sum + a.target, 0));

// An asset aims for `target` alone, or for anywhere from `min` to `max`. A
// ranged asset still stores a `target`, its share of the central mix.
export const hasRange = (a) => a.min != null && a.max != null;
export const bounds = (a) =>
  hasRange(a) ? [a.min, a.max] : [a.target, a.target];
export function dropRange(asset) {
  delete asset.min;
  delete asset.max;
}

// Place every ranged target the same fraction of the way from min to max, so
// that the mix adds up to 100%. Returns a message if no such mix exists.
export function centerTargets(assets) {
  const inverted = assets.find((a) => hasRange(a) && a.max < a.min);
  if (inverted) return `${inverted.name || "Asset"}: max is below min.`;
  const total = (side) =>
    round(assets.reduce((sum, a) => sum + bounds(a)[side], 0));
  const low = total(0);
  const high = total(1);
  if (!assets.some(hasRange))
    return low === 100 ? "" : `Targets add up to ${low}%, not 100%.`;
  if (low > 100) return `Minimums add up to ${low}%, more than 100%.`;
  if (high < 100) return `Maximums add up to ${high}%, less than 100%.`;
  const position = high > low ? (100 - low) / (high - low) : 0;
  const ranged = assets.filter(hasRange);
  for (const a of ranged) a.target = round(a.min + position * (a.max - a.min));
  // Give any rounding remainder to the widest range.
  const widest = ranged.reduce((a, b) => (b.max - b.min > a.max - a.min ? b : a));
  widest.target = round(widest.target + 100 - targetTotal(assets));
  return "";
}

// Keep stocks and bonds filling whatever the other targets leave. `index` is
// the asset just edited, which keeps its own value.
export function rebalanceTargets(assets, index) {
  const left = Math.max(0, round(100 - targetTotal(assets.slice(2))));
  const [stock, bond] = assets;
  if (index === 0) bond.target = Math.max(0, round(left - stock.target));
  else if (index === 1) stock.target = Math.max(0, round(left - bond.target));
  else {
    const core = stock.target + bond.target;
    stock.target = round(left * (core ? stock.target / core : 0.6));
    bond.target = round(left - stock.target);
  }
}

export const sampleProfiles = (planningInflation = 2.5) => ({
  homeowner: {
    label: "Homeowner · 6.5% mortgage",
    monthly: 2500,
    cash: 12700,
    cashTarget: 13500,
    assets: [
      { name: "Stocks", balance: 36000, target: 60 },
      { name: "Bonds", balance: 24000, target: 40 },
    ],
    loan: {
      mortgageBalance: 310000,
      mortgageRate: 6.5,
      planningInflation,
    },
  },
  renter: {
    label: "Renter · Rebalancing",
    monthly: 1500,
    cash: 12000,
    cashTarget: 12000,
    assets: [
      { name: "Stocks", balance: 34500, target: 70 },
      { name: "Bonds", balance: 14000, target: 30 },
    ],
    loan: null,
  },
});

export function migrate(old) {
  // The old dashboard wrote this example on first render, even with no input.
  const example = {
    monthly: 3000,
    mortgageRate: 6.1,
    mortgageBalance: 340000,
    cash: 21000,
    expenses: 4000,
    reserveMonths: 5,
    stocks: 28000,
    bonds: 25000,
    gold: 23000,
    crypto: 9000,
    planningInflation: 2.5,
    cryptoAuto: false,
  };
  if (
    !old ||
    !Object.keys(example).some((k) => k in old && old[k] !== example[k])
  )
    return null;
  const data = { ...example, ...old };
  const assets = initialAssets();
  if (data.gold) assets.push({ name: "Gold", target: 0 });
  if (data.crypto) assets.push({ name: "Crypto", target: 0 });
  for (const asset of assets) asset.balance = data[asset.name.toLowerCase()];
  const {
    monthly,
    expenses,
    cash,
    reserveMonths,
    mortgageBalance,
    mortgageRate,
    planningInflation,
  } = data;
  return {
    monthly,
    cash,
    cashTarget: expenses * reserveMonths,
    assets,
    loan:
      mortgageBalance > 0
        ? { mortgageBalance, mortgageRate, planningInflation }
        : null,
    migrated: true,
  };
}

export function fresh(reading, days) {
  const age = (Date.now() - Date.parse(reading?.date)) / 86400000;
  return age >= -1 && age <= days;
}

export function investmentRates(market) {
  if (!fresh(market?.cape, 45) || !fresh(market?.tips, 14)) return null;
  return { stocks: market.cape.earningsYield, bonds: market.tips.value };
}

export function growth(rate, years, principal = 10000) {
  return principal * (1 + rate / 100) ** years;
}

function realLoanCost(loan) {
  return (
    100 *
    ((1 + loan.mortgageRate / 100) / (1 + loan.planningInflation / 100) - 1)
  );
}

export function chartModel(profile, planResult, rates) {
  const effective = rates || { stocks: 3.5, bonds: 2 };
  const usedExampleRates = !rates;
  const monthly = profile?.monthly > 0 ? profile.monthly : 0;
  const usedExampleAmount = monthly === 0;
  const annual = monthly > 0 ? monthly * 12 : 10000;
  const assets = profile?.assets || initialAssets();
  const stockTarget = assets[0]?.target ?? 60;
  const bondTarget = assets[1]?.target ?? 40;
  const coreTotal = stockTarget + bondTarget;
  const stockWeight = coreTotal > 0 ? stockTarget / coreTotal : 0.6;
  const targetMixRate =
    effective.stocks * stockWeight + effective.bonds * (1 - stockWeight);

  if (profile?.loan) {
    const cappedToLoan = monthly > 0 && profile.loan.mortgageBalance < annual;
    const basis = cappedToLoan ? profile.loan.mortgageBalance : annual;
    const mortgageRate = planResult?.cost ?? realLoanCost(profile.loan);
    const mixRate =
      rates && planResult?.yieldEstimate !== null && planResult?.yieldEstimate !== undefined
        ? planResult.yieldEstimate
        : targetMixRate;
    return {
      mode: "mortgage",
      basis,
      monthly,
      cappedToLoan,
      usedExampleAmount,
      usedExampleRates,
      mortgageRate,
      mixRate,
      nominalLoanRate: profile.loan.mortgageRate,
      inflation: profile.loan.planningInflation,
      stocks: effective.stocks,
      bonds: effective.bonds,
    };
  }

  const showMix = stockTarget > 0 && bondTarget > 0;
  return {
    mode: "invest",
    basis: annual,
    monthly,
    usedExampleAmount,
    usedExampleRates,
    stocks: effective.stocks,
    bonds: effective.bonds,
    mixRate: showMix ? targetMixRate : null,
    stockShare: Math.round(stockWeight * 100),
    bondShare: Math.round((1 - stockWeight) * 100),
  };
}

// Split new money by the target mix, changed only as far as needed to lift
// assets to their minimum and hold them to their maximum. If the minimums need
// more than there is, divide it in proportion to the shortfalls. Single targets
// always take that second path, because min and max are then the same.
function split(amount, assets) {
  if (!amount) return assets.map(() => 0);
  const total = assets.reduce((sum, a) => sum + cents(a.balance), amount);
  const room = (side) =>
    assets.map((a) =>
      Math.max(0, (total * bounds(a)[side]) / 100 - cents(a.balance)),
    );
  const low = room(0);
  const sum = low.reduce((n, x) => n + x, 0);
  let shares;
  if (sum >= amount - 1e-6 || !assets.some(hasRange))
    shares = low.map((gap) => (amount * gap) / sum);
  else {
    const high = room(1);
    const at = (scale) =>
      assets.map((a, i) =>
        Math.min(high[i], Math.max(low[i], scale * a.target)),
      );
    // The total rises with scale, so bisect for the one that spends it all.
    let from = 0;
    let to = Math.max(...assets.map((a, i) => (a.target ? high[i] / a.target : 0)));
    for (let i = 0; i < 100; i++) {
      const middle = (from + to) / 2;
      if (at(middle).reduce((n, x) => n + x, 0) < amount) from = middle;
      else to = middle;
    }
    shares = at(from);
  }
  const parts = shares.map(Math.floor);
  const order = shares
    .map((x, i) => i)
    .sort((a, b) => shares[b] - parts[b] - (shares[a] - parts[a]));
  const spare = amount - parts.reduce((n, x) => n + x, 0);
  for (const index of order.slice(0, spare)) parts[index]++;
  return parts;
}

export function plan(profile, rates) {
  const {
    monthly,
    cashTarget,
    expenses = 0,
    reserveMonths = 0,
    cash = 0,
    assets,
    loan,
  } = profile;
  const target = cashTarget ?? expenses * reserveMonths;
  const goal = cents(target);
  const gap = Math.max(0, goal - cents(cash));
  const reserve = Math.min(cents(monthly), gap);
  const remaining = cents(monthly) - reserve;
  const parts = split(remaining, assets);
  const scored = parts[0] + parts[1];
  const cost = loan ? realLoanCost(loan) : null;
  const yieldEstimate =
    rates && scored
      ? (rates.stocks * parts[0] + rates.bonds * parts[1]) / scored
      : null;
  const spread =
    cost !== null && yieldEstimate !== null ? cost - yieldEstimate : null;
  const breakevenMortgageRate =
    loan && yieldEstimate !== null
      ? 100 *
        ((1 + yieldEstimate / 100) * (1 + loan.planningInflation / 100) - 1)
      : null;
  const confidence =
    spread === null
      ? null
      : Math.abs(spread) < 0.5
        ? "close"
        : Math.abs(spread) < 1.5
          ? "moderate"
          : "clear";
  let principal = 0,
    waiting = 0;
  // Only compare the stock/bond portion. Other holdings have no yield model.
  if (loan && scored) {
    if (!rates) waiting = scored;
    else if (cost >= yieldEstimate)
      principal = Math.min(scored, cents(loan.mortgageBalance));
    const left = scored - principal - waiting;
    parts[0] = Math.round((left * parts[0]) / scored);
    parts[1] = left - parts[0];
  }
  return {
    goal: goal / 100,
    gap: gap / 100,
    reserve: reserve / 100,
    principal: principal / 100,
    waiting: waiting / 100,
    investments: parts.map((n) => n / 100),
    cost,
    yieldEstimate,
    spread,
    breakevenMortgageRate,
    confidence,
  };
}
