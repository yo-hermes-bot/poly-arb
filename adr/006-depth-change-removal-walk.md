# ADR 006 — Depth-change chart removed; spread/liquidity walk (spec 029 Part 7)

Status: accepted 2026-12-17 (human request; decisions D27-D29 in spec 029).
Supersedes D14 (full-series spread/liq draw) and D16 (full-series y-domain)
for those panels; extends ADR 005's export-only depth-change removal to the page.

## Context

- Depth-change panel exists on the page (2 canvases); export already drops it.
- Spread/liquidity panels draw the full −600…+600s series with a cursor,
  unlike slippage which draws history-to-cursor only.

## Decisions

- D27 Delete the depth-change chart everywhere: page figure/canvas,
  `drawDepthChange` + helpers, baseline/Δ label code, chart CSS.
- D28 Spread + liquidity become walks like slippage: draw frames
  `0…cursor` only on the fixed −600…+600s x-axis; y-domain from the
  walked portion; no cursor line/dots (endpoint marks cursor).

## Consequences

- Page and export now show the same 8 panels; scrubbing reveals
  spread/liq progressively instead of revealing future values.
- `>10c excluded` strip on spread reflects only walked exclusions —
  a spike ahead of the cursor no longer rescales/labels the walked chart.
