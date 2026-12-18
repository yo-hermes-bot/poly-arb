# ADR 017 — Book-depth layout v2: top nav, 24px column gap, 5:3 panels (spec 034 expansion 2)

## Context

Spec 034's fixed `1fr 3fr 3fr` viewport grid stretches chart panels to
fill whatever height the viewport offers: at 1440×900 the depth panels
render ≈1.9:1 while the slippage/spread/liquidity pairs render ≈1.1:1,
so the same chart type has a different shape per row and the small
panels waste vertical space. The three main columns sit 10px apart,
which reads as one block rather than PM | HL | controls. Match title,
kick-off, and the Game selector live at the top of the narrow info
column, where the title wraps and competes with readouts for height
(it already forced the ≤850px compaction in expansion 1). The human
asked for: chart rectangles at a nice 5:3, more space between columns,
and match selection/title/kick-off in a top nav bar.

## Decisions

1. **Top nav bar (`.topnav` in a new `.shell`).** The root becomes a
   `100dvh` flex column: nav bar on top, the existing `.layout` grid
   filling the rest (`flex: 1; min-height: 0`). Nav contents, left to
   right: brand (`Book depth` eyebrow, the old `.game-head h1`),
   match title + kick-off stacked (`.game-title` / `.game-sub`,
   classes preserved), and the Game `<select>` right-aligned
   (`margin-left: auto`, 220px). Moving these out of `.col-info`
   removes ~120px of stacked height from col 1 — the Outcome/Theme/
   transport/scrubber/toggles/readouts column no longer needs the
   ≤850px emergency compaction for title space (compaction stays for
   readout fit). Below 900px the nav wraps and `.shell` height goes
   `auto` with page scroll, per the existing mobile exception.
2. **Columns separated by 24px.** `.layout` gets
   `column-gap: 24px; row-gap: 12px` (was `gap: 10px`). One uniform
   column gap keeps PM/HL symmetric; venue identity still comes from
   headers. Chart-grid internal gap stays 8px — intra-venue panels
   should read as one venue's set.
3. **Every chart panel is 5:3 (border-box).** `figure.panel` gets
   `aspect-ratio: 5 / 3` (caption + padding inside the ratio; the SVG
   host flexes to the remainder). `.chart-grid` rows become `auto`
   with `align-content: space-between` and `padding-block: 10px`:
   when the viewport is taller than the 5:3 stack needs, the slack
   is distributed as row spacing plus top/bottom padding instead of
   distorting panels — this is the "add top/bottom padding" half of
   the ask. Depth (full width) and pair panels (half width) then
   share one shape language at every viewport.
4. **Height-aware layout width keeps the no-scroll guarantee.**
   Fixed-aspect panels size from column width, so total height is
   now a function of width: venue stack ≈ `1.2·W + 58px` (depth
   `0.6W`, two pair rows `0.3(W−8)` each, panel gaps 16px, grid
   padding-block 20px, venue head ≈31px) + nav ≈53px + layout
   padding 20px ≈ `1.2·W + 136px`, where `W` (one venue column) is
   `3/7` of layout inner width `L − 68px` (padding 20 + gaps 48).
   Inverting `1.2·W + 136 ≤ 100dvh` gives
   `L ≤ 68 + 1.944·(100dvh − 140)`, applied as
   `max-width: min(1680px, calc(68px + (100dvh - 140px) * 1.944))`
   on `.layout` (centered by the existing auto margins). Wide-but-
   short viewports (e.g. 1680×900) get a narrower, still-centered
   layout instead of vertical overflow; tall viewports hit the
   1680px cap as before. The mobile (≤900px) media query overrides
   `max-width` as it already does for columns.

## Consequences

- Panel heights no longer absorb viewport height: on a tall monitor
  the venue columns show breathing room between chart rows
  (`space-between`) rather than taller charts. Chart text/axes keep
  their sizes; only panel shape is fixed.
- Col 1 shrinks to controls + readouts; its `margin-top: auto`
  frame-note now anchors against a much shorter column, so the
  ≤850px fit fix from expansion 1 has slack to spare at 1280×800
  (re-verified in expansion 2 task 14).
- The `1.944`/`140px` constants couple nav height, venue-head
  height, paddings, and gaps: changing any of those requires
  re-deriving the cap or the no-scroll guarantee silently breaks
  at wide+short viewports. The browser check therefore includes
  1680×900 and 1920×1080, not just the two reference sizes.
- Mobile keeps 5:3 panels in a scrolling single column (natural
  heights, no fixed 210px rows), which is taller than the old
  mobile stack but scroll was already accepted there.
