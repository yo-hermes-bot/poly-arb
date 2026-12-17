# 014 — Book-depth: USD toggle for depth map + liquidity

## Context

Depth map y-axis and Liquidity ≤5c were share counts. Shares mislead across
prices: 100k shares at 0.05c-vs-0.95c are opposite economic sizes. Request:
show USD, with a toggle back to shares.

## Decisions

- D1 Global toggle `USD | Shares`, default USD, in the transport row next to
  existing panel toggles (segmented control pattern, same as theme/mode).
- D2 USD level value = `price × size` from existing `[price, size]` levels —
  no JSON regen, no backend change. Depth map: cumulative Σ price×size outward
  from best bid/ask. Liquidity: Σ price×size inside the unchanged mid±5c band.
- D3 The toggle also drives the mirrors of those quantities — venue readouts
  (`liq ≤5c`, `liq≤5c bid/ask`, `depth5 bid/ask`), summary Depth5 medians, and
  (via readouts) the video-export composite strings — so one quantity never
  shows two units at once. Summary keeps its median definition; only the
  per-frame sum changes unit.
- D4 Shares mode preserves legacy numbers exactly: depth5/summary from the
  precomputed `depth5_*` fields, liquidity as Σ size. USD depth5 is computed
  from levels over the same band as liquidity (the frontend band already
  duplicated `depth5` without the backend EPS).
- D5 Formatting: USD labels = `$` + existing `formatSize` magnitude. Log-scale
  liquidity applies `log10(v+1)` to whichever unit is active.
- D6 Not persisted (theme is; this toggle is a view default the request fixes
  to USD). HyperFrames composition mirror untouched — follow-up.

## Consequences

- USD totals are ≤ shares totals (prices ≤ 1), typically ~mid× shares.
- Cross-venue PM vs HL comparisons become like-for-like in quote-currency
  notional instead of share counts at different price scales.
