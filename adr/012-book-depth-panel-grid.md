# ADR 012 — Book-depth 1-2-2 panel grid, split slippage, no container padding (spec 032 Part 1)

Status: accepted 2026-12-17 (human request; decisions D1-D5 in spec 032).

## Context

- Each venue column stacked 4 full-width panels: depth map, combined
  buy+sell slippage, spread, liquidity ≤5c. Buy and sell slippage shared
  one canvas (solid buy / dashed sell, 8 series), hard to compare.
- The `.app` container carried 24px side padding (14px mobile) and the
  sticky transport compensated with negative margins to stretch edge to
  edge — wasted width on every chart.

## Decisions

- D1 Container padding removed from `.app` (desktop + mobile) and from
  `.transport` (its `-24px`/`-14px` negative-margin stretch hack goes with
  it). Interior venue/panel padding stays: headings and canvas labels need
  an inset once charts run edge to edge.
- D2 Panels become a 2-column grid per venue: row 1 depth map full width,
  row 2 buy slippage | sell slippage, row 3 spread | 5c liquidity.
  One column below 640px. Dividers are hairlines between cells, no gap.
- D3 `drawSlippage` keeps combined mode by default and gains a `side`
  filter: a split panel plots only its side (solid lines, y-domain and
  legend from that side alone), so buy and sell scales never mask each other.
- D4/D5 Panel keys and the video-export composite mirror the grid exactly
  (`depth`, `slip-buy`, `slip-sell`, `spread`, `liq`); export height derives
  from per-row source aspects instead of one shared aspect (supersedes the
  equal-panels maths of ADR 007, width stays 1080).

## Consequences

- Page is one row shorter: 3 chart rows instead of 4 stacked panels.
- Half-width slip/spread/liq charts keep the 170px height, so their aspect
  widens; fixed y-gutters in `draw.ts` take a larger share — acceptable,
  labels stay legible at 13px.
- Collapse-all now covers 5 panels/venue (10 canvases total paint).
- Exported videos show the same 1-2-2 arrangement as the page.
