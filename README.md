# Marginal Savings Allocator

Run `npm run dev` with Node.js 22 and open http://127.0.0.1:4173.
Run `npm test` for offline asset and API checks. No dependencies, API keys,
or build step are required.

First-time visitors see a welcome screen with two options: build their own plan
or preview two switchable in-memory sample personas (Homeowner and Renter)
without touching browser storage. The guide asks about monthly savings,
investments, an optional emergency fund and a mortgage. Completing the
guide saves a plan under `margin-map-v3` in this browser’s local storage.
Returning visitors go straight to results, where inline what-if controls let
them experiment with monthly savings, emergency fund target, and mortgage
rates in a temporary sandbox before saving or resetting. Full market readings
and a personalized 10-year real-dollar projection are available alongside the
plan. Editing in the wizard is also temporary until submitted. Start over clears
the saved profile and older Margin Map entries after confirmation. A different
origin or browser has its own profile.

The 10-year projection uses one year of the user’s monthly savings (capped at
the remaining mortgage balance for homeowners, or $10,000 if monthly savings are
$0) and plots all curves in today’s (real) dollars: homeowners compare their
real mortgage rate against their stock/bond mix, while non-homeowners compare
stocks, 10-year TIPS, and their target mix.

## Calculator mode

A button in the footer of the welcome and results screens switches to calculator
mode: every input, the allocation and the market rates on one page. The same
button switches back. The choice is stored under `margin-map-mode` in local
storage as `calculator` or `consumer`. Opening
`/#calculator` or `/?calculator` goes straight to the calculator and saves that
choice. The modes keep separate numbers: the
calculator saves under `margin-map-calculator-v1`, and the guided mode under
`margin-map-v3`. Manual return estimates are separate too. Only the fetched
market readings are shared. Start over clears only the guided plan. Valid calculator edits save immediately; invalid ones are not saved.
Leave the emergency fund or mortgage principal blank to exclude it. A blank
planning inflation uses the expected inflation reading.

## Allocation rules

This allocator applies to extra monthly savings left after essential bills,
high-interest debt (such as credit cards), and any employer retirement match.

1. If an emergency fund is included, fill the gap between the current
   emergency fund balance and target emergency fund balance.
   Skipping this step leaves the full monthly amount available.
2. Divide remaining savings in proportion to shortfalls relative to the
   target portfolio after contributions. Targets start at 60% stocks and
   40% bonds. Optional assets start at 0% until the user assigns a target.
   In calculator mode a target can be a range (`min` and `max` on the asset).
   The central mix sits equally far along every range and adds up to 100%.
   New savings follow that mix, changed only as needed to lift assets to
   their minimum or hold them to their maximum. If savings cannot cover every
   minimum, they are divided by shortfall. A single target is a range with
   equal ends and gives the same result as before. Ranges are never used to
   seek a higher yield. Guided mode has single targets only.
3. For homeowners, compare the inflation-adjusted mortgage rate with
   the contribution-weighted stock earnings yield and TIPS yield. If the
   loan rate is at least as high, redirect that stock and bond portion
   to principal up to the loan balance. Other assets stay separate. Results
   display the spread, nominal break-even mortgage rate, and a close-call
   callout whenever the real spread is within 0.5%.

The model uses a fixed planning inflation input, initialized from a recent
Cleveland Fed 10-year expected inflation reading (`EXPINF10YR`) if available,
otherwise 2.5%. It excludes taxes, fees
and risk adjustments. The stock yield is an illustrative proxy.
Missing or stale CAPE or TIPS data pauses only the mortgage comparison,
with an optional in-memory manual return fallback until live readings return.
Example rates in the chart never enter recommendations.

## Project layout

- `public/` contains the complete browser app, styles, fonts and font licenses.
- `api/market.js` handles GET requests to `/api/market` on Vercel (with tiered
  CDN/memory caching and `?refresh=1` cache bypass). The local server uses the
  same handler.
- `market.mjs` fetches FRED, Multpl and LongtermTrends data on demand.
  The endpoint is unauthenticated and returns availability flags when
  sources fail. Check all four readings when testing with network access.

## Updating Dayfox

The two stylesheets are snapshots of [dayfox-ds at 7d9ce59](https://github.com/calebtuttle/design-system-1/tree/7d9ce593cf772000f09d0b334c97e13b254c5856).
To update, copy `dist/ds.min.css` to `public/dayfox.css` and
`css/fonts.css` to `public/fonts.css` from the same upstream revision.
Update the revision here and run `npm test` to check font paths.
No sibling checkout is needed to run or publish the app.

## When ready to deploy

Use this directory as the Vercel project root with the Other framework
preset and no build command. The output directory is `public` and the
Node.js function lives in the root `api` directory. Importing a Git
repository into Vercel can start the first deployment.
