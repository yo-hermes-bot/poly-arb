# 034 — Book-depth single-page dashboard: 1:3:3, D3 charts, USD depth — what we doing

Base branch: `spec/029-book-pregame-audit` (tip `6feb268` at branch-off; book-depth
does not exist on `main`). PR targets the base branch, never `main`.

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main.

## Overall task

Redesign `web/book-depth/` (Vue 3 + canvas charts) into a professional
single-page dashboard:

- Whole viewport, no page scrolling (desktop): `100dvh` grid, columns
  `1fr 3fr 3fr` — col 1 game info + controls, col 2 Polymarket,
  col 3 Hyperliquid outcomes (the HL outcome books; labelled
  "Hyperliquid — Outcomes").
- Per venue column, chart grid rows `1fr 1fr 1fr` with 1:1 column pairs:
  row 1 full-width depth map; row 2 slippage buy | slippage sell
  (split charts); row 3 spread | liquidity ≤5c.
- Remove the Summary section.
- Colours from `darvinrio/yoapp` `src/styles/theme.css` (light tokens;
  chart series extensions in ADR 015).
- Migrate charts canvas → D3.js (SVG).
- Depth map + liquidity converted to USD (notional `price × size`
  per level), including readouts. No shares mode.
- Video export + panel collapse removed (canvas `captureStream`
  incompatible with SVG; collapse incompatible with fixed fit;
  HyperFrames path lives on the `spec/032` stack if revived).

## Adjacent tasks (out of scope)

- New data/metrics, halftime mode (`spec/031`), HyperFrames export
  (`spec/032`), theme toggle (`spec/030`), USD/Shares toggle (`spec/033`):
  none carried onto this branch; this branch diverges from `spec/029`.
- Python audit pipeline / frame JSON schema unchanged.

## Decisions locked (orchestrator) — rationale in ADR 015

| # | Decision | Value |
|---|---|---|
| D1 | Columns | `grid-template-columns: 1fr 3fr 3fr`, `100dvh`, body overflow hidden ≥901px width; below that single column + page scroll (mobile exception) |
| D2 | Venue chart grid | rows `1.25fr 1fr 1fr`: depth full width; slip-buy/slip-sell 1:1; spread/liq 1:1 |
| D3 | Charts | D3 v7 (`d3` + `@types/d3`), SVG in `.chart-host` divs, sized from host `clientWidth/Height` each render; redraw on state watch + window resize |
| D4 | USD | level USD = `price*size`; depth cumulative USD; liquidity/″depth≤5c″ = Σ USD within mid±5c band; readouts formatted `$1.2k` |
| D5 | Colours | yoapp light tokens verbatim as CSS vars (chrome); series extensions `--bid/--ask/--spread/--slip-*` documented in ADR 015 |
| D6 | Removed | Summary table, video export (`lib/export.ts`), panel collapse, canvas `lib/draw.ts` |

## Charts API contract (subagent implements exactly this)

File `web/book-depth/src/lib/charts.ts` (replaces `draw.ts`, deleted):

```ts
export const SLIP_SIZES = ['10', '100', '500', '1000'] as const;
export function formatUsd(value: number): string;            // $1.2k / $840 / -$5
export function liquidityUsd(frame: Frame): { bid: number; ask: number } | null;  // ≤5c band, USD
export function spreadCents(frame: Frame): number | null;
export function slipCents(entry: SlipEntry | undefined, side: 'buy' | 'sell', mid: number | null): number | null;
export function renderDepthMap(host: HTMLElement, frame: Frame | null): void;      // cumulative USD vs price 0..1
export function renderSlippage(host: HTMLElement, frames: Frame[], uptoIndex: number, side: 'buy' | 'sell'): void;
export function renderSpread(host: HTMLElement, frames: Frame[], uptoIndex: number, capCents: number | null): void;
export function renderLiquidity(host: HTMLElement, frames: Frame[], uptoIndex: number, logScale: boolean): void; // USD
```

Semantics preserved from canvas `draw.ts`: time series plot frames
`0..uptoIndex` only with cursor at the end; slippage y-domain from the
current frame's side only (min 1c floor), `!ok` entries break the line
and draw an × marker; spread values above cap are gaps (not clamped)
with a `>10c excluded` note; liquidity log = `log10(v+1)` scale.
Empty host/data → centred "no book" text. Colours read from the CSS
variables above via `getComputedStyle(host)` with hex fallbacks.

## TODO

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 1 | This spec + ADR 015 + branch (orchestrator) | Files exist; base branch named | `c1d6048` |
| 2 | D3 charts lib + `d3` deps (subagent A) | `src/lib/charts.ts` exports contract above; `tsc --noEmit` clean on lib; USD helpers spot-checked vs raw JSON | `8e0bf84` |
| 3 | App shell: 1:3:3 no-scroll layout, yoapp theme, USD readouts, no summary/export/collapse (orchestrator) | `App.vue`+`style.css` rewritten; 10 chart hosts (5/venue); col3 labelled Hyperliquid — Outcomes | `8e0bf84` |
| 4 | Verify offline + browser (subagent B + orchestrator) | `tsc --noEmit` + `npm run build` pass; at 1440×900 and 1280×800: no page scroll (`scrollHeight≤innerHeight`), 10 SVGs painted, depth y-axis shows `$`, 0 console errors | `8e0bf84` (results below) |
| 5 | Push + PR against `spec/029-book-pregame-audit` (never merge) | PR URL recorded here | PR #22 |

## Results (orchestrator, 2026-12-17)

- Subagent A: `charts.ts` D3 renderers + USD helpers; spot-check PM home_win
  t=0: liquidity bid $67,862.5122 / ask $326,280.1203, cumulative totals
  bid $81,689.2412 / ask $785,530.7050 — exact vs raw JSON. `tsc` clean.
- Orchestrator polish after screenshot review: stacked readout cells
  (no clipping at 177px col), transport wrap, depth-label halo,
  frame-note hidden ≤850px height, right margin 14px.
- Subagent B browser verify (1440×900 + 1280×800): PASS all — no scroll
  (900/800 == innerHeight), cols 200/600/600 at 1440 (177.14/531.42 at
  1280 = exact 1:3:3), 10 SVGs each ≥3 paths, depth ticks `$658.8k`…,
  no Summary text, outcome/play/scrub/log10 controls work, 0 console
  errors. Screenshots `/tmp/opencode/book-depth-034*.png`.
- PR: https://github.com/yo-hermes-bot/poly-arb/pull/22 (base
  `spec/029-book-pregame-audit`, not merged).

## Touched files (verified against working tree)

| Path | Status |
|---|---|
| `spec/034-book-depth-d3-single-page.md` | new (this file) |
| `adr/015-book-depth-d3-single-page.md` | new |
| `web/book-depth/package.json` (+lock) | exists — add `d3`, `@types/d3` |
| `web/book-depth/src/lib/charts.ts` | new (D3) |
| `web/book-depth/src/lib/draw.ts` | exists — deleted |
| `web/book-depth/src/lib/export.ts` | exists — deleted |
| `web/book-depth/src/App.vue` | exists — rewritten shell |
| `web/book-depth/src/style.css` | exists — rewritten theme/layout |
| `web/book-depth/index.html` | exists — title only if needed |

## Verification commands (offline, one per line)

- `cd web/book-depth && ./node_modules/.bin/tsc --noEmit`
- `cd web/book-depth && npm run build`
- Browser: agent-browser at 1440x900 + 1280x800 (no-scroll + SVG paint check)

## Zero code constants

- yoapp light tokens: surface `#fafafa`, raised `#ffffff`, sunken `#f4f4f5`,
  ink-strong `#09090b`, ink `#18181b`, ink-muted `#52525b`, ink-faint `#68686f`,
  line `#e4e4e7`, line-strong `#d4d4d8`, accent `#0f766e`, accent-bright `#0d9486`,
  accent-soft `#ccfbf1`, control `#ffffff`, warning `#eab308`.
- Series extensions: bid `#0f766e`, ask `#b3372f`, spread `#a16207`,
  slip `$10 #0d9486 / $100 #0f766e / $500 #134e4a / $1000 #09090b`.
