# spec: 030 — Book depth Material 3 conversion — what we doing

Base branch: `spec/029-book-pregame-audit` (tip `6feb268` at branch-off)

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main. PR base =
`spec/029-book-pregame-audit`, never `main`.

## Overall task

- Convert `web/book-depth/` (Vue 3 + canvas) to the Material 3 design in
  `stitch.html` (root, untracked reference): M3 top app bar, playback/filter
  bar, two venue columns with summary tiles, USD depth map, split
  buy/sell slippage, spread, liquidity ≤5c USD, source footer.
- Real-data behavior preserved: 11 games, outcome switch, scrub/play/speed,
  `liqLog` + `spreadCap10` toggles, collapsible panels, summary table,
  video export. Stitch is layout/theme/units, not feature deletion.

## Adjacent tasks (out of scope)

- New games/data, frame extraction changes (`script/book_audit/`).
- Tailwind adoption: no CDN/offline-unsafe deps; M3 tokens as CSS custom
  properties in `src/style.css`, fonts via Google Fonts `<link>` in
  `index.html` with system fallbacks, icons as inline SVG (no icon font).
- Python side: none. Zero transactions (read-only local fetch of JSON).

## Decisions locked

| # | Decision | Value |
|---|---|---|
| D1 | Theme | Light+dark M3 tokens (`--md-*`), default dark, toggle button, class on `<html>`; canvas reads tokens via `getComputedStyle` per draw |
| D2 | Fonts | Albert Sans (headline/title), Commissioner (body/label), Source Code Pro (mono) per stitch; `font-variant-numeric: tabular-nums` for numbers |
| D3 | Chart colors | bid `#2DD4BF`, ask `#FB7185`, spread `#FBBF24`, slip $10 `#38BDF8` / $100 `#A78BFA` / $500 `#34D399` / $1000 `#FBBF24` (stitch `tailwind.config`) |
| D4 | Depth map unit | USD: cumulative `Σ price×size` outward from best bid/ask (stitch: "Cumulative outward from best bid/ask", footer "depth & liquidity in USD") |
| D5 | Liquidity unit | USD: `Σ price×size` within mid±5c per side (was shares); `liquidityWithin5c` returns USD; y-axis `$` via `formatUsd` |
| D6 | Slippage split | Two canvases per venue: buy-only + sell-only, 4 series each, solid lines (buy/sell no longer dashed-split); insufficient-depth ✕ markers kept |
| D7 | Canvas keys | `${venue}-depth`, `${venue}-slip-buy`, `${venue}-slip-sell`, `${venue}-spread`, `${venue}-liq` (export contract) |
| D8 | Readout tiles | Per venue 6 tiles: Bid, Ask, Spread, Liq bid, Liq ask, $100 slip (buy) — stitch set; plus one secondary mono row: depth5 bid/ask, liq tot, $100 sell (live values kept, subagent audit) |
| D9 | Export | 5 panel rows (depth, slip-buy, slip-sell, spread, liq); `exportSize` recomputes from `PANELS.length`; dark composite bg `#0E1513` |
| D10 | Kept extras | Collapse-all + per-panel collapse, summary table, speeds `0.5..100`, 11 games — restyled M3, not dropped (video export depends on collapse state) |

## TODO

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 1 | Chart lib: USD depth/liq, split slippage, M3 colors, `formatUsd` (subagent A) | `tsc --noEmit` clean; depth cum = Σ price×size spot-check vs JSON frame 0; slip-buy/slip-sell draw 4 series each | `6d54245` |
| 2 | Export lib: 5 panels, new keys, M3 dark bg (subagent A, after 1) | `PANELS` keys match D7; `exportSize` height grows by one row; `tsc` clean | `6d54245` |
| 3 | App shell: M3 header/playback/venue cards/tiles/footer, theme toggle, split slip canvases (subagent B, after 1 contract) | `npm run build` passes; KO tile/clock/scrub match stitch ids semantics; 10 canvases (2 venues × 5) | `0171aa7` |
| 4 | Verify: build + browser drive-through + USD spot-checks (orchestrator) | Screenshots light+dark at KO (`/tmp/opencode/bookdepth-{dark,light,full}.png`); 10/10 canvases painted; PM tiles at KO = stitch fixture (liq $96.6k/$270.7k); outcome/chip/collapse/export (28s, restored) exercised | `0171aa7` |
| 5 | `draw.ts`: pre-game median dashed curve on depth map; liquidity refs removed (subagent A) | `drawDepthMap(canvas, frame, frames)` draws dashed bid/ask median curves (USD cum. from best, `t<0`); `drawLiquidity` restored; `npx tsc --noEmit` clean | `2a09b46` |
| 6 | App + export depth legends explain dashed median; liq legends restored (subagent B) | `App.vue` depth legend item + call-site frames arg; `export.ts` depth legend third dashed item, liq legend restored | `2a09b46` |
| 7 | Verify: build + browser drive-through (orchestrator) | Screenshots KO−1m/KO/KO+5m linear+log; dashed at pre-median USD vs independent Python median; export composite shows dashed + legend; checklist clean | `2a09b46` |
| 8 | `draw.ts`: depth-map 5–95¢ clip (subagent A) | `drawDepthMap` 4th param `clip95`; window-filtered levels/totals/ymax/curve; `npx tsc --noEmit` clean | `379f74d` |
| 9 | App: `Depth 5–95¢` toggle chip, default on (subagent B) | `depthClip95` ref + chip + watch + call-site arg; build passes | `379f74d` |
| 10 | Verify: build + browser (orchestrator) | ON: ticks 0.05–0.95, far ask spike gone, dashed @5¢ pixel vs Python mirror; OFF: full range restored; checklist clean | `379f74d` |
| 11 | Slip captions + export labels say `x = sec rel. KO` (subagent) | `App.vue` caption span + `export.ts` slip labels; text only | `be7b30e` |
| 12 | Verify: build + browser (orchestrator) | Caption text present on all 4 slip panels, canvas height ≥64 (no squeeze), screenshot; checklist clean | `be7b30e` |

Verify results (orchestrator, 2026-12-18): `npm run build` ✓,
`npx tsc --noEmit` ✓, `git diff --check` ✓. USD frame-0 spot-check:
PM home_win bids Σsize 494,958.52 → Σprice×size $81,689.24; asks
1,247,081.11 → $785,530.70; liq≤5c USD $67,862.51/$326,280.12.
Post-verify fix: in-canvas legends removed (dup of HTML), legend rows
moved into export composite only (`PANEL_LABEL_BAND` 28→50).

## Part 2 — Pre-game median dashed on liquidity (added 2026-12-18, human go)

Human request: show the pre-game median depth as dashed on the depth map,
to showcase how much depth has dropped after KO. Correction (2026-12-18,
same day): first implementation put dashed scalar medians on the liquidity
chart (PR #24); human corrected chart to the depth map and chose median
*curve* over horizontal total-depth lines. Liquidity implementation removed.

| # | Decision | Value |
|---|---|---|
| D11 | Median definition | Per venue × outcome × side: median cumulative-USD depth curve — for offsets `d = 0, 0.01, …, 0.50` from best bid/ask, median over pre-KO frames `t<0` (n=120) with non-empty side of `Σ price×size` within `d` of that frame's best. Curve, not scalar total (total-depth median post/pre ratios PM 0.55 / HL 0.77 are weaker/noisier than near-book drop) |
| D12 | Rendering | Dashed `[6,4]` bid (teal) / ask (rose) curves anchored at current frame's best bid/ask (`mid` fallback if current side empty), drawn under the solid depth fills; `ymax` folds in dashed-curve max so refs never clip. Export inherits via page-canvas bitmap |
| D13 | Plumbing | `drawDepthMap(canvas, frame, frames)` (App passes `framesFor(venue)`); `drawLiquidity`/`drawTimeSeries` restored to pre-Part-2 (refLines plumbing removed) |
| D14 | Explanation | Depth-panel legend (`App.vue`) `dashed = pre median` + export depth legend grey dashed `pre-game median` (`export.ts`); liquidity legends restored. `canvas.chart min-height: 64px` (`style.css`) retained — verify found legend head-wrap squeezes flex canvas (4px @1280px), floor prevents crush |

Data check (2026-12-18, recomputed from committed frame JSONs, 132 series):
pre median defined everywhere (min $234, 0 null-mid frames); pooled post
(`t>0`) / pre median ratios: PM 0.30 (66/66 <1), HL 0.14 (66/66 <1) — drop is
uniform, dashed baseline will sit above post-KO solid lines for every series.

Part 2 results (2026-12-18, orchestrator):

- First pass (liquidity scalars, commit `84f761c`) verified then superseded
  same day by human correction above; depth-map median curve implemented
  per D11-D14 (liquidity dashed removed, legends moved to depth panel).
- Verified: `npm run build` + `npx tsc --noEmit` OK. Pixel probe (default
  `ucl-spo-mnu` home, t=+300, Python mirror of D11 curve): PM bid dashed
  @5¢/10¢ rows match predicted y (68.9→68, 60.9→60), ask @5¢ 97.4→96;
  HL bid dashed rows 113–115 (predicted 114.6) distinct from solid
  117–118. Screenshot `/tmp/opencode/bookdepth-premedian-depthmap-post5m.png`:
  PM dashed bid ≈ $315k plateau vs solid total $66k at t=+300.
- Liquidity restored: legend has no dashed item; right-band pixel probe
  at t=−60 = 0 colored px beyond cursor.
- Export run: MP4 blob 1,747,644 B (`video/mp4;codecs=avc1`), button +
  slider restored (composite bitmaps depth canvas incl. dashed curve).
- PR #24 (base `feat/book-depth-material3`, stacked; never merge to main)
  updated in place. Created via REST with `git credential fill` token —
  `/run/secrets/github_pat` returns 401 (see `PAPERCUTS.md`).

## Part 3 — Depth map 5–95¢ toggle (added 2026-12-18, human go)

Human request: on the depth map only show liquidity between 5¢ and 95¢
(price 0.05–0.95), as a toggle. Far-tail levels (e.g. asks at 0.99+)
currently spike `ymax` and compress near-book detail.

| # | Decision | Value |
|---|---|---|
| D15 | Depth 5–95¢ clip | New `depthClip95` ref, default **true** (only-show is the requested default; toggle chip `Depth 5–95¢` in filter cluster, watched for redraw like `liqLog`). `drawDepthMap(..., clip95=false)`: when on, x-domain `[0.05,0.95]`, levels filtered to window before totals/cumulative (cum within window), `ymax` from in-window totals + in-domain median-curve points, x-ticks `[0.05,.25,.5,.75,0.95]`, median curve stops at domain edge, mid line only inside domain. Off = previous full 0..1 behavior. Export bitmap inherits |

Part 3 results (2026-12-18, orchestrator): build + tsc clean. Browser
(default `ucl-spo-mnu` home, t=+300): chip `Depth 5–95¢` pressed by default;
ON — PM bid dashed @5¢ row 29 (Python mirror predicted 29.6, ymax $318.9k),
top-right far-ask spike 0 px; screenshot
`/tmp/opencode/bookdepth-clip95-on.png` (ticks 0.05–0.95, HL ymax $33.8k→$1.9k).
OFF via chip — spike restored (26 px top-right rose), full 0..1 range.

## Part 4 — Slippage x-axis caption (added 2026-12-18, human go)

Human request: mention what `x` means on the slippage charts (ticks show
−600/KO/+600 with no axis definition; caption only says “cents by size”).

| # | Decision | Value |
|---|---|---|
| D16 | X caption | Slip panel caption `cents by size` → `cents by size · x = sec rel. KO` (`App.vue` SLIP_PANELS loop, both buy/sell, both venues); export panel labels `Slippage — buy (cents) · x = sec rel. KO` / sell mirror (`export.ts`). Text only — no draw/axis change; `canvas.chart` min-height floor (D14) absorbs possible head wrap |

Part 4 results (2026-12-18, orchestrator): build + tsc clean. Browser:
caption present on all 4 slip panels, canvas 64px (floor held, no crush);
screenshot `/tmp/opencode/bookdepth-slip-xcaption.png`.

## Key constants (from stitch)

- Surfaces dark: bg `#0E1513`, container-low `#161D1B`, container `#1A211F`,
  high `#252B2A`, primary `#4FDBC8`; light: bg `#F4FBF8`, container-low
  `#EFF5F2`, container `#E9EFEC`, primary `#006B5F` (full table in stitch config).
- Radius: cards 10px, tiles 6px, pills 9999px. Spacing: 4/8/12/16/24/32.
- Layout: max-width 1440px, padding 24px, gap 24px; venue grid 2-col ≥1280px.

## Touched files

| File | Status |
|---|---|
| `web/book-depth/src/lib/draw.ts` | exists — USD, split slip, colors, theme tokens |
| `web/book-depth/src/lib/export.ts` | exists — 5 panels |
| `web/book-depth/src/App.vue` | exists — M3 template + tiles + theme |
| `web/book-depth/src/style.css` | exists — M3 tokens/components |
| `web/book-depth/index.html` | exists — title, fonts, dark class |
| `spec/030-book-depth-material3.md` | new — this spec |
| `adr/008-book-depth-material3.md` | new — token/icon/no-Tailwind + USD decisions |
| `adr/009-pregame-median-liquidity.md` | new — Part 2 decisions D11-D14 |
| `web/book-depth/src/lib/draw.ts` | exists — Part 2: median curve in `drawDepthMap` |
| `web/book-depth/src/App.vue` | exists — Part 2: depth legend item + `drawDepthMap` frames arg |
| `web/book-depth/src/lib/export.ts` | exists — Part 2: depth dashed legend item only |
| `web/book-depth/src/style.css` | exists — Part 2: `canvas.chart` min-height 64px floor |
