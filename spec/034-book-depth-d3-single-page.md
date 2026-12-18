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
| 6 | Expansion: this section + ADR 016 (orchestrator) | Mapping tables below + ADR 016 exist; base branch unchanged | `1ad3b75` |
| 7 | Chart palette + chart font in `charts.ts` (subagent A) | `paletteFor` reads `--chart-*`; no `system-ui` left in `charts.ts`; `tsc --noEmit` clean | `01a8367` |
| 8 | Theme tokens, dark mode, fonts: `style.css` + `App.vue` toggle + `index.html` font links/FOUC script (orchestrator) | Light/dark `:root`/`.dark` token blocks verbatim; toggle persists; charts redraw on toggle | `01a8367` |
| 9 | Verify offline + browser (subagent B) | `tsc` + build pass; at 1440×900 light and dark: no scroll, 10 SVGs, `--chart-1` flips `#14b8a6`→`#2dd4bf`, body font Merriweather, readout/SVG JetBrains Mono, toggle survives reload, 0 console errors | `01a8367` (results below) |
| 10 | Push to same branch (updates PR #22, never merge to main) | PR #22 head = new tip | this commit |
| 11 | Expansion 2: this section + ADR 017 (orchestrator) | F1–F3 tables above + ADR 017 exist | `39da9b3` |
| 12 | Top nav restructure in `App.vue` (subagent A) | `.shell`/`.topnav` exist; Game select + title + kickoff inside header, absent from aside; all ids/handlers unchanged | `17486b6` |
| 13 | 5:3 panels + 24px column gap + nav CSS (orchestrator) | `aspect-ratio: 5/3`, `column-gap: 24px`, height-aware `max-width` in `style.css`; `tsc` + build pass | `17486b6` |
| 14 | Verify offline + browser 4 viewports (subagent B) | 1440×900, 1280×800, 1680×900, 1920×1080: no scroll, 10 panels ratio 1.60–1.73, column gap ≈24px, nav contains title/select/kickoff, charts paint, 0 console errors | `17486b6` (results below) |
| 15 | Push same branch (PR #22 update, never merge) | PR #22 head = new tip | this commit |

## Expansion (2026-12-18) — chart palette, dark mode, two fonts

Overrides per `.opencode/commands/supreme_orchestrator.md` (branch/commit/PR
by orchestrator, subagents per task, never merge to `main` expands PR #22
on this branch). Rationale in ADR 016; ADR 015 decisions 6–7 superseded
for colours/fonts only (layout/D3/USD stands).

### Decisions locked (orchestrator) — rationale in ADR 016

| # | Decision | Value |
|---|---|---|
| E1 | Chart palette | `--chart-1…8`, `--chart-grid`, `--chart-axis`, `--chart-tick` verbatim (light + `.dark`) beside chrome tokens; series aliases: `--bid: var(--chart-1)`, `--spread: var(--chart-2)`, `--ask: var(--chart-4)`, `--slip-10: var(--chart-3)`, `--slip-100: var(--chart-5)`, `--slip-500: var(--chart-6)`, `--slip-1000: var(--chart-7)`, mid line `var(--chart-8)`; reserve 1/2/4 for bid/spread/ask so slip hues never collide cross-chart |
| E2 | Dark mode | `.dark` class on `<html>`; user tokens translated 1:1 from the Tailwind `@theme`/`@custom-variant` snippet into plain CSS `:root`/`.dark` blocks (no Tailwind dependency added — app is plain CSS); segmented Light\|Dark toggle in col 1; init: `localStorage["book-depth-theme"]` → `prefers-color-scheme: dark` → light; blocking inline script in `index.html` `<head>` sets the class pre-render (no FOUC); `color-scheme: light`/`dark`; toggling redraws all charts (they read computed vars) |
| E3 | Fonts | Merriweather = text/UI (body, headings, buttons, selects, labels); JetBrains Mono = numbers + charts (readout values, timestamps, tick row, `venue-mid`, `panel-unit`, all SVG text in `charts.ts`); vars `--font-text` / `--font-mono`; loaded via Google Fonts `<link>` in `index.html`, stacks fall back to Georgia / `ui-monospace` offline |
| E4 | Light chrome refresh | Light `--color-*` tokens replaced verbatim with the given light block (accent `#14b8a6` now mirrors `--chart-1`); `--color-surface-sunken` kept, mapped to hover tone per mode; `--color-ink-faintest` added (defined, unused selectors unchanged) |

`charts.ts` contract additions (subagent A, only this file):
`paletteFor` reads `--chart-grid` (gridlines), `--chart-axis` (domain),
`--chart-tick` (tick text, cursor, legend text), `--chart-8` (mid line),
series via the `--bid/--ask/--spread/--slip-*` aliases with `--chart-*`
hex fallbacks matching the light block; every SVG `font-family` becomes
`'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` (one
`CHART_FONT` constant). No renderer signatures or semantics change.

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

## Expansion results (orchestrator, 2026-12-18)

- Subagent A: `charts.ts` — `CHART_FONT` (JetBrains Mono) replaces all 6
  `system-ui` attrs; `paletteFor` reads `--chart-grid/axis/tick/8` +
  `--bid/--ask/--spread/--slip-*` aliases with light `--chart-*` hex
  fallbacks; `tsc` clean (orchestrator re-verified diff + `tsc` + build).
- Orchestrator: `style.css` light/dark token blocks verbatim + chart
  aliases + `--font-text/--font-mono`; `App.vue` inline Theme segmented
  (Light|Dark), `localStorage["book-depth-theme"]` → OS → light, live OS
  follow until chosen, charts redraw via theme watch; `index.html`
  Google Fonts (Merriweather 400/700/900, JetBrains Mono 400/600/700) +
  pre-paint `.dark` script.
- Subagent B browser (1440×900 + 1280×800): PASS all after one fit fix —
  first pass found HL readout clipped 50px at 1280×800 (new Theme field);
  fixed by inlining the Theme row (31px) + readout tightening + ≤850px
  compaction. Re-verify: 1440×900 frame-note slack +14.9px, 1280×800 HL
  readout slack +33px, no scroll, 10 SVGs, `--chart-1` flips
  `#14b8a6`↔`#2dd4bf`, `--color-surface` `#ffffff`↔`#27272a`, depth bid
  stroke dark `#2dd4bf` / ask `#fb7185`, toggle persists across reload,
  body = Merriweather, readout/SVG = JetBrains Mono (both `document.fonts`
  loaded), 0 console errors. Screenshots
  `/tmp/opencode/book-depth-034-{light,dark}.png`,
  `/tmp/opencode/book-depth-034-1440x900-light2.png`,
  `/tmp/opencode/book-depth-034-1280x800-dark2.png`.
- Checklist: `ruff format .` (164 unchanged), `ruff check . --fix`,
  `ruff check .`, `ty check`, `git diff --check` — all pass (no Python touched).

## Expansion 2 (2026-12-18) — 5:3 chart panels, column separation, top nav

Same orchestrator overrides (subagents, commits/PR by orchestrator, never
merge to `main`; branch still updates PR #22). Rationale in ADR 017.
Layout/D3/USD/theme behaviour otherwise unchanged.

### Decisions locked (orchestrator) — rationale in ADR 017

| # | Decision | Value |
|---|---|---|
| F1 | Chart panels 5:3 | `figure.panel { aspect-ratio: 5/3 }` (border-box, caption inside); `.chart-grid` rows `auto`, `align-content: space-between`, `padding-block: 10px` — slack becomes top/bottom padding + inter-row space instead of stretching panels. Fit guarantee: `.layout` `max-width: min(1680px, calc(68px + (100dvh - 140px) * 1.944))` so 1.2·venue-width + nav/head/padding ≤ `100dvh` at any desktop viewport (derivation in ADR 017) |
| F2 | Column separation | `.layout` `column-gap: 24px` (was uniform `gap: 10px`); `row-gap: 12px` (mobile stack) |
| F3 | Top nav bar | New `.shell` (100dvh column: nav + layout) and `<header class="topnav">`: brand `Book depth`, match title + kick-off, Game `<select>` (right-aligned). Moved out of `.col-info`: `.game-head` block + Game field (ids/classes preserved). Col 1 keeps Outcome/Theme/transport/scrubber/toggles/readouts. Mobile ≤900px: nav wraps, shell height auto, page scrolls (existing exception), panels keep 5:3 |

Touched by this expansion: `App.vue` (subagent A: shell/nav restructure
only), `style.css` (orchestrator), this spec + ADR 017. `charts.ts`,
`index.html`, theme/font logic untouched.

## Expansion 2 results (orchestrator, 2026-12-18)

- Subagent A: `App.vue` template-only — `.shell` + `header.topnav`
  (brand, `.nav-match` title/kick-off, Game select right-aligned);
  `.game-head` + Game field removed from aside; ids/`v-model`/handlers
  verbatim; no script changes.
- Orchestrator: `style.css` — `.shell` 100dvh column, `.layout`
  `column-gap: 24px`, `figure.panel` `aspect-ratio: 5/3`, chart-grid
  `auto` rows + `space-between` + `padding-block: 10px`, height-aware
  `max-width: min(1680px, calc(68px + (100dvh - 140px) * 1.944))`,
  mobile nav-wrap + natural-height 5:3 panels.
- Subagent B browser (4 viewports): PASS all — no scroll at
  1440×900 / 1280×800 / 1680×900 / 1920×1080; all 10 panels ratio
  1.667; column gaps 24px/24px; layout width 1440 / 1280 / 1545
  (height cap) / 1680 (max cap); nav holds title+kick-off+select,
  aside has neither `.game-head` nor `#game-select`; col-info slack
  +181px (1440×900) / +97px (1280×800); theme flip regression PASS;
  0 console errors. Screenshots `/tmp/opencode/book-depth-034-nav-*.png`.
- Checklist: `ruff format .` (165 unchanged), `ruff check . --fix`,
  `ruff check .`, `ty check`, `git diff --check` — all pass.

## Touched files (verified against working tree)

| Path | Status |
|---|---|
| `spec/034-book-depth-d3-single-page.md` | new (this file) |
| `adr/015-book-depth-d3-single-page.md` | new |
| `web/book-depth/package.json` (+lock) | exists — add `d3`, `@types/d3` |
| `web/book-depth/src/lib/charts.ts` | new (D3) |
| `web/book-depth/src/lib/draw.ts` | exists — deleted |
| `web/book-depth/src/lib/export.ts` | exists — deleted |
| `web/book-depth/src/App.vue` | exists — rewritten shell; expansion adds theme toggle |
| `web/book-depth/src/style.css` | exists — rewritten theme/layout; expansion rewrites token blocks |
| `web/book-depth/index.html` | exists — title only if needed; expansion adds font links + theme init script |
| `adr/016-book-depth-theme-dark-charts-fonts.md` | new (expansion) |
| `adr/017-book-depth-layout-nav-5to3.md` | new (expansion 2) |

## Verification commands (offline, one per line)

- `cd web/book-depth && ./node_modules/.bin/tsc --noEmit`
- `cd web/book-depth && npm run build`
- Browser: agent-browser at 1440x900 + 1280x800 (no-scroll + SVG paint check)
- Browser expansion: 1440x900 light + dark (toggle click, computed `--chart-1`/`--color-surface`, reload persistence, body/readout/SVG fonts, no scroll, 0 console errors)

## Zero code constants

- yoapp light tokens: surface `#fafafa`, raised `#ffffff`, sunken `#f4f4f5`,
  ink-strong `#09090b`, ink `#18181b`, ink-muted `#52525b`, ink-faint `#68686f`,
  line `#e4e4e7`, line-strong `#d4d4d8`, accent `#0f766e`, accent-bright `#0d9486`,
  accent-soft `#ccfbf1`, control `#ffffff`, warning `#eab308`.
- Series extensions: bid `#0f766e`, ask `#b3372f`, spread `#a16207`,
  slip `$10 #0d9486 / $100 #0f766e / $500 #134e4a / $1000 #09090b`.
  (Superseded by the expansion block below; kept as the 034-as-shipped record.)

### Expansion constants (2026-12-18, verbatim from the ask)

- Chart light: `--chart-1 #14b8a6`, `--chart-2 #f59e0b`, `--chart-3 #38bdf8`,
  `--chart-4 #f43f5e`, `--chart-5 #a78bfa`, `--chart-6 #84cc16`,
  `--chart-7 #fb923c`, `--chart-8 #94a3b8`, `--chart-grid #e5e7eb`,
  `--chart-axis #d1d5db`, `--chart-tick #6b7280`.
- Chart dark (`.dark`): `--chart-1 #2dd4bf`, `--chart-2 #fbbf24`,
  `--chart-3 #7dd3fc`, `--chart-4 #fb7185`, `--chart-5 #c4b5fd`,
  `--chart-6 #a3e635`, `--chart-7 #fdba74`, `--chart-8 #cbd5e1`,
  `--chart-grid #3f3f46`, `--chart-axis #52525b`, `--chart-tick #a1a1aa`.
- Chrome light: surface `#ffffff`, raised `#ffffff`, hover `#f3f4f6`,
  control `#ffffff`, ink `#000000`, ink-strong `#000000`,
  ink-muted `#374151`, ink-faint `#6b7280`, ink-faintest `#9ca3af`,
  line `#e5e7eb`, line-strong `#d1d5db`, accent `#14b8a6`,
  accent-bright `#14b8a6`, accent-soft `#ccfbf1`, accent-soft-ink `#0f766e`,
  on-accent `#ffffff`, warning `#eab308`.
- Chrome dark (`.dark`): surface `#27272a`, raised `#18181b`,
  hover `#3f3f46`, control `#3f3f46`, ink `#e8e5ef`, ink-strong `#f1eef7`,
  ink-muted `#d4d4d8`, ink-faint `#a1a1aa`, ink-faintest `#71717a`,
  line `#3f3f46`, line-strong `#52525b`, accent `#2dd4bf`,
  accent-bright `#5eead4`, accent-soft `#3f3f46`, accent-soft-ink `#5eead4`,
  on-accent `#18181b`, warning `#fde047`.
- Fonts: `--font-text: 'Merriweather', Georgia, 'Times New Roman', serif`;
  `--font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`;
  theme storage key `book-depth-theme` (`light`|`dark`).
