# ADR 015 — Book-depth single-page D3 dashboard (spec 034)

## Context

`web/book-depth/` (spec 029 canvas build) scrolls: header + per-venue
panel stacks + summary table. The human asked for a professional
single-page view, yoapp theme colours, D3 charts, split buy/sell
slippage, USD depth/liquidity, no summary. Siblings on the unmerged
stack already prototyped pieces (030 light theme, 032 split slip +
1-2-2 grid, 033 USD toggle) but with scroll layouts, canvas charts,
extra modes (halftime, theme toggle, HyperFrames) outside this ask.
This spec branches from the 029 tip instead of stacking on 033.

## Decisions

1. **Layout is a fixed viewport grid, not a document.** `.app` is
   `100dvh` with columns `1fr 3fr 3fr`; each venue column is a
   `1.25fr/1fr/1fr` row grid (depth full width, then 1:1 pairs).
   Charts size to their host each render, so shrinking the viewport
   shrinks charts instead of overflowing. Below 900px width the page
   falls back to one scrolling column — the no-scroll guarantee is a
   desktop-desk guarantee, and phones get a readable stack.
2. **Col 3 is Hyperliquid, labelled "Hyperliquid — Outcomes".**
   The ask's "col 3 -> outcomes" is read as the second venue whose
   books are the HIP-4 outcome tokens (data labels `HOME WIN YES` …).
   Keeping both venues preserves the PM-vs-HL comparison the tool
   exists for; the outcome selector in col 1 drives both columns.
3. **D3/SVG replaces canvas.** Renderers are pure
   `host + data → SVG` functions (contract in spec 034), sized from
   the host box. SVG gives crisp hairlines, real text (axis labels
   selectable/searchable), and no manual DPR maths. Cost: the
   MediaRecorder video export (spec 029 `export.ts`) captured canvas
   streams and cannot capture SVG the same way, so export is removed
   here rather than emulated with SVG-serialisation hacks; the
   deterministic HyperFrames path on the 032 stack remains the
   way back if video is wanted again.
4. **Panel collapse is removed.** Collapsing existed to manage
   scroll length; with a fit-to-viewport grid every panel is always
   visible, which is the point of the redesign.
5. **USD = notional `price × size`, computed client-side.**
   Depth map plots cumulative USD outward from best bid/ask;
   liquidity ≤5c and the depth≤5c readouts sum USD over levels
   priced within mid±5c. This matches backend `depth5_*` shares
   band definitionally (minus backend EPS) with price weighting.
   No shares toggle: the ask was "convert", and one unit everywhere
   removes unit-mismatch errors between panels and readouts.
6. **yoapp light tokens are the chrome palette, verbatim.**
   Source `darvinrio/yoapp@main/src/styles/theme.css` light block
   (`#fafafa` ground, `#09090b` ink, `#0f766e` accent, `#e4e4e7`
   hairlines). Chart series need hues the token set lacks
   (ask red, spread amber readable on white, 4 slip sizes), so
   those are documented extensions in CSS vars: bid = accent,
   ask `#b3372f`, spread `#a16207` (warning `#eab308` darkened to
   pass on white), slip sizes darkening teal→ink
   (`#0d9486/#0f766e/#134e4a/#09090b`) so line identity rides on
   the legend + monotonic size order. Dark-mode tokens from yoapp
   are not adopted; a theme toggle was spec 030's scope.
7. **No webfont.** System sans with `tabular-nums`: instrument-like,
   zero extra requests, offline-first (matches D3 SVG text).

## Consequences

- `lib/draw.ts` and `lib/export.ts` deleted; `d3` is the only new
  runtime dependency. Existing playback/scrub semantics (plot up to
  cursor, hold-last 5s frames) are preserved in the D3 renderers.
- Summary medians are gone with the summary section (spec 029
  analytics remain available in the Python audit pipeline).
- Branch diverges from `spec/030…033`; merging the stacks later
  needs a human decision on halftime/HyperFrames/theme-toggle.
