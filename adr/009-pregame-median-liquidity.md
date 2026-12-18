# ADR 009 — Pre-game median dashed reference on liquidity chart

- Spec: `spec/030-book-depth-material3.md` Part 2 (D11-D14)
- Date: 2026-12-18

## Context

The liquidity ≤5¢ chart (USD, walk-to-cursor) shows liquidity falling after
KO, but with no fixed reference the drop has no visible baseline. Human asked
for the pre-game median depth as dashed lines to showcase the drop.

## Decisions

- Median is per venue × outcome × side over pre-KO frames `t<0` of the chart
  window (n=120), of the same USD `liquidityWithin5c` values the chart plots.
  The summary table's `depthPre` is unsuitable: shares, sides summed,
  `[-600,-60)` window.
- Dashed refs are full-width reference lines (bid teal / ask rose, `[6,4]`),
  drawn under the solid walk and folded into the y-domain so they never clip.
  Full width (not walked-to-cursor) because a median is a constant baseline,
  like the KO gridline; it must be visible at every scrub position.
- Median `null` or `≤0` skips the ref (log10 is undefined at 0; a 0 line in
  linear mode is the axis). All-null walked ranges still draw empty.
- Export needs no chart change (composite bitmaps the page canvas); only a
  grey dashed legend swatch explains the lines in video.

## Evidence

Recomputed from committed frame JSONs (132 venue×outcome×side series):
every pre median defined (min $234, no null-mid frames); pooled post/pre
median ratios PM 0.30, HL 0.14, all 132 < 1.

## Correction (2026-12-18, same day)

Human corrected the chart: depth map, not liquidity ≤5¢. The liquidity
scalar implementation (PR #24 first pass) was removed. On the depth map
(x = price, y = cumulative USD from best) the median is a *curve*: for
price offsets d = 0…0.50 (0.01 steps) from best bid/ask, the median over
pre-KO frames `t<0` of cumulative USD within d of that frame's best,
anchored at the current frame's best and drawn dashed under the solid
fills. Horizontal lines at median total depth were rejected: total-depth
post/pre median ratios are PM 0.55 / HL 0.77 (some series >1), a weaker
and noisier showcase than near-book cumulative depth. ADR title/decisions
above describe the superseded liquidity placement.
