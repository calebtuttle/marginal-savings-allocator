import test from "node:test";
import assert from "node:assert/strict";
import {
  initialAssets,
  sampleProfiles,
  plan,
  migrate,
  investmentRates,
  growth,
  chartModel,
  badAssetName,
  centerTargets,
  rebalanceTargets,
  targetTotal,
} from "./public/planner.js";

const profile = (changes = {}) => ({
  monthly: 1000,
  cash: 3000,
  cashTarget: 3000,
  assets: initialAssets(),
  loan: null,
  ...changes,
});
const rates = { stocks: 4, bonds: 2 };
const loan = {
  mortgageBalance: 200000,
  mortgageRate: 7,
  planningInflation: 2.5,
};

test("new investors start at 60/40 and can allocate without market data", () => {
  assert.deepEqual(plan(profile(), null).investments, [600, 400]);
  assert.deepEqual(plan(profile({ monthly: 0 }), rates).investments, [0, 0]);
});

test("cash shortfall takes priority, even with a mortgage and unavailable rates", () => {
  const p = plan(profile({ cash: 2350, loan }), null);
  assert.equal(p.reserve, 650);
  assert.equal(p.waiting, 350);
  assert.equal(p.principal, 0);
  assert.deepEqual(p.investments, [0, 0]);
  assert.equal(plan(profile({ cash: 0, loan }), rates).reserve, 1000);
});

test("contributions rebalance underweight holdings without selling", () => {
  const v = profile();
  v.assets[0].balance = 5000;
  assert.deepEqual(plan(v, rates).investments, [0, 1000]);
  v.assets[1].balance = 4000;
  assert.deepEqual(plan(v, rates).investments, [1000, 0]);
});

test("compare the proposed mix with real loan cost and cap extra payments", () => {
  const v = profile({ loan: { ...loan } });
  const result = plan(v, rates);
  assert.equal(result.principal, 1000);
  assert.equal(result.yieldEstimate, 3.2);
  assert.equal(result.cost.toFixed(2), "4.39");
  v.loan.mortgageBalance = 200;
  assert.deepEqual(plan(v, rates).investments, [480, 320]);
  v.loan.mortgageRate = 3;
  assert.deepEqual(plan(v, rates).investments, [600, 400]);
});

test("optional assets only receive money with a target and are outside the loan comparison", () => {
  const assets = [
    { name: "Stocks", balance: 0, target: 48 },
    { name: "Bonds", balance: 0, target: 32 },
    { name: "Gold", balance: 0, target: 10 },
    { name: "Crypto", balance: 0, target: 0 },
    { name: "Real estate", balance: 0, target: 10 },
  ];
  const p = plan(profile({ loan, assets }), rates);
  assert.deepEqual(p.investments, [0, 0, 100, 0, 100]);
  assert.equal(p.principal, 800);
  for (let i = 1; i <= 333; i++) {
    const r = plan(profile({ loan, assets, monthly: i / 100 }), rates);
    assert.equal(
      Math.round(
        (r.principal + r.investments.reduce((a, b) => a + b, 0)) * 100,
      ),
      i,
    );
  }
});

test("untouched legacy demo starts onboarding, edited profiles retain balances", () => {
  assert.equal(migrate(null), null);
  assert.equal(migrate({ monthly: 3000, cash: 21000 }), null);
  const edited = migrate({
    monthly: 800,
    cash: 9000,
    mortgageBalance: 0,
    gold: 0,
    crypto: 150,
  });
  assert.equal(edited.monthly, 800);
  assert.equal(edited.cashTarget, 20000);
  assert.equal(edited.loan, null);
  assert.deepEqual(edited.assets[2], {
    name: "Crypto",
    balance: 150,
    target: 0,
  });
  const legacyProfile = {
    monthly: 1000,
    cash: 2500,
    expenses: 1000,
    reserveMonths: 3,
    assets: initialAssets(),
    loan: null,
  };
  assert.equal(plan(legacyProfile, null).reserve, 500);
});

test("chart compounds annually with custom principal and stale readings cannot drive a decision", () => {
  assert.equal(growth(2, 0), 10000);
  assert.equal(Math.round(growth(2, 10)), 12190);
  assert.equal(Math.round(growth(2, 10, 30000)), 36570);
  const date = new Date().toISOString().slice(0, 10);
  const data = { cape: { date, earningsYield: 4 }, tips: { date, value: 2 } };
  assert.deepEqual(investmentRates(data), rates);
  data.tips.date = "2001-01-01";
  assert.equal(investmentRates(data), null);
  assert.equal(investmentRates(null), null);
});

test("skipping the emergency fund leaves all savings available", () => {
  const input = { monthly: 1000, assets: initialAssets() };
  const result = plan(input, null);
  assert.equal(result.reserve, 0);
  assert.equal(result.gap, 0);
  assert.deepEqual(result.investments, [600, 400]);
  assert.equal(plan({ ...input, loan }, rates).principal, 1000);
});

test("mortgage comparison computes spread, break-even rate, and confidence bands", () => {
  // yieldEstimate = 0.6 * 4 + 0.4 * 2 = 3.2% real.
  // Break-even nominal rate at 2.5% inflation = ((1.032 * 1.025) - 1) * 100 = 5.78%.
  const close = plan(
    profile({ loan: { ...loan, mortgageRate: 5.9 } }),
    rates,
  );
  assert.equal(close.breakevenMortgageRate.toFixed(2), "5.78");
  assert.equal(close.confidence, "close");
  assert.ok(close.spread > 0 && close.spread < 0.5);

  const moderate = plan(
    profile({ loan: { ...loan, mortgageRate: 6.8 } }),
    rates,
  );
  assert.equal(moderate.confidence, "moderate");

  const clear = plan(
    profile({ loan: { ...loan, mortgageRate: 7.5 } }),
    rates,
  );
  assert.equal(clear.confidence, "clear");

  const noLoan = plan(profile(), rates);
  assert.equal(noLoan.spread, null);
  assert.equal(noLoan.breakevenMortgageRate, null);
  assert.equal(noLoan.confidence, null);
});

test("personalized chart model scales to 1 year of savings and handles mortgage caps", () => {
  const samples = sampleProfiles(2.5);
  const homeownerPlan = plan(samples.homeowner, { stocks: 3, bonds: 2 });
  const homeownerChart = chartModel(samples.homeowner, homeownerPlan, {
    stocks: 3,
    bonds: 2,
  });
  assert.equal(homeownerChart.mode, "mortgage");
  assert.equal(homeownerChart.basis, 30000);
  assert.equal(homeownerChart.cappedToLoan, false);
  assert.equal(homeownerChart.usedExampleRates, false);
  assert.equal(homeownerChart.mixRate, homeownerPlan.yieldEstimate);

  const smallLoan = {
    ...samples.homeowner,
    loan: { ...samples.homeowner.loan, mortgageBalance: 12000 },
  };
  const cappedChart = chartModel(smallLoan, plan(smallLoan, rates), rates);
  assert.equal(cappedChart.basis, 12000);
  assert.equal(cappedChart.cappedToLoan, true);

  const renterChart = chartModel(samples.renter, plan(samples.renter, rates), rates);
  assert.equal(renterChart.mode, "invest");
  assert.equal(renterChart.basis, 18000);
  assert.equal(renterChart.stockShare, 70);
  assert.equal(renterChart.bondShare, 30);
  assert.equal(renterChart.mixRate.toFixed(2), "3.40");

  const zeroChart = chartModel(profile({ monthly: 0 }), null, null);
  assert.equal(zeroChart.basis, 10000);
  assert.equal(zeroChart.usedExampleAmount, true);
  assert.equal(zeroChart.usedExampleRates, true);
});

test("sample personas cover mortgage comparison and contribution rebalancing", () => {
  const samples = sampleProfiles(2.4);
  assert.deepEqual(Object.keys(samples), ["homeowner", "renter"]);
  for (const sample of Object.values(samples)) {
    assert.ok(sample.monthly > 0);
    assert.equal(
      sample.assets.reduce((sum, asset) => sum + asset.target, 0),
      100,
    );
  }
  assert.equal(samples.homeowner.loan.planningInflation, 2.4);

  const homeownerPlan = plan(samples.homeowner, { stocks: 3, bonds: 2 });
  assert.equal(homeownerPlan.reserve, 800);
  assert.equal(homeownerPlan.principal, 1700);
  assert.deepEqual(homeownerPlan.investments, [0, 0]);

  const homeownerOffline = plan(samples.homeowner, null);
  assert.equal(homeownerOffline.reserve, 800);
  assert.equal(homeownerOffline.waiting, 1700);

  const renterPlan = plan(samples.renter, null);
  assert.equal(renterPlan.reserve, 0);
  assert.equal(renterPlan.principal, 0);
  assert.deepEqual(renterPlan.investments, [500, 1000]);
});

test("target edits keep stocks and bonds filling the remainder", () => {
  const assets = initialAssets();
  assets[0].target = 75;
  rebalanceTargets(assets, 0);
  assert.equal(assets[1].target, 25);
  assets.push({ name: "Gold", balance: 0, target: 20 });
  rebalanceTargets(assets, 2);
  assert.deepEqual(assets.map((a) => a.target), [60, 20, 20]);
  assets[2].target = 101;
  rebalanceTargets(assets, 2);
  assert.equal(targetTotal(assets), 101);
});

test("custom asset names must be present, unique and not reserved", () => {
  const named = (name) => [...initialAssets(), { name, custom: true }];
  for (const name of ["", " stocks ", "Gold", "Emergency cash"])
    assert.equal(badAssetName(named(name), 2), true, name);
  assert.equal(badAssetName(named("REITs"), 2), false);
});

const ranged = (balances, ranges) => {
  const names = ["Stocks", "Bonds", "Gold"];
  const assets = ranges.map(([min, max], i) => ({
    name: names[i],
    balance: balances[i],
    target: min,
    ...(max == null ? {} : { min, max }),
  }));
  assert.equal(centerTargets(assets), "");
  return assets;
};
const invest = (assets, monthly = 1000) =>
  plan(profile({ assets, monthly }), rates).investments;

test("ranges leave in-range drift alone and correct what falls outside", () => {
  const ranges = [[60, 70], [30, 40]];
  assert.deepEqual(invest(ranged([62000, 38000], ranges)), [650, 350]);
  assert.deepEqual(invest(ranged([55000, 45000], ranges)), [1000, 0]);
  assert.deepEqual(invest(ranged([80000, 20000], ranges)), [0, 1000]);
  assert.deepEqual(invest(ranged([0, 0], ranges)), [650, 350]);
  // Just under the minimum: only enough extra to reach 60% of $101,000.
  assert.deepEqual(invest(ranged([59800, 40200], ranges)), [800, 200]);
});

test("equal range ends match single targets exactly", () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 2000; i++) {
    const stocks = random(101), bonds = random(101 - stocks);
    const targets = [stocks, bonds, 100 - stocks - bonds];
    const balances = targets.map(() => random(5000000) / 100);
    const monthly = random(1000000) / 100;
    assert.deepEqual(
      invest(ranged(balances, targets.map((t) => [t, t])), monthly),
      invest(ranged(balances, targets.map((t) => [t])), monthly),
    );
  }
});

test("range splits spend every cent and respect limits when they can", () => {
  let seed = 11;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let checked = 0;
  for (let i = 0; i < 3000; i++) {
    const ranges = [0, 1, 2].map(() => {
      const min = random(50);
      return [min, min + random(50)];
    });
    if (ranges.reduce((s, r) => s + r[0], 0) > 100) continue;
    if (ranges.reduce((s, r) => s + r[1], 0) < 100) continue;
    const balances = ranges.map(() => random(5000000) / 100);
    const monthly = random(3000000) / 100;
    const assets = ranged(balances, ranges);
    assert.equal(targetTotal(assets), 100);
    const parts = invest(assets, monthly);
    assert.equal(Math.round(parts.reduce((s, x) => s + x, 0) * 100), Math.round(monthly * 100));
    const total = balances.reduce((s, x) => s + x, monthly);
    const need = assets.map((a, j) => Math.max(0, (total * a.min) / 100 - balances[j]));
    const funded = need.reduce((s, x) => s + x, 0) <= monthly;
    parts.forEach((part, j) => {
      assert.ok(part >= 0);
      if (part > 0.01)
        assert.ok(balances[j] + part <= (total * assets[j].max) / 100 + 0.011);
      if (funded) assert.ok(part >= need[j] - 0.011);
    });
    checked++;
  }
  assert.ok(checked > 500);
});

test("impossible ranges are reported", () => {
  const make = (a, b) => [
    { name: "Stocks", balance: 0, target: 0, min: a[0], max: a[1] },
    { name: "Bonds", balance: 0, target: 0, min: b[0], max: b[1] },
  ];
  assert.match(centerTargets(make([70, 80], [40, 50])), /Minimums/);
  assert.match(centerTargets(make([10, 20], [40, 50])), /Maximums/);
  assert.match(centerTargets(make([70, 60], [30, 40])), /max is below min/);
});
