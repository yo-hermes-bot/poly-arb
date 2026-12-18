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

Verify results (orchestrator, 2026-12-18): `npm run build` ✓,
`npx tsc --noEmit` ✓, `git diff --check` ✓. USD frame-0 spot-check:
PM home_win bids Σsize 494,958.52 → Σprice×size $81,689.24; asks
1,247,081.11 → $785,530.70; liq≤5c USD $67,862.51/$326,280.12.
Post-verify fix: in-canvas legends removed (dup of HTML), legend rows
moved into export composite only (`PANEL_LABEL_BAND` 28→50).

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
