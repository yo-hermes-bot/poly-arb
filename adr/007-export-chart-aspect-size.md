# ADR 007 — Export sized to chart aspect, tighter padding, bigger numbers (spec 029 Part 8)

Status: accepted 2026-12-17 (human request; decisions D30-D32 in spec 029).
Supersedes D23's fixed 1080×1920 height (ADR 005) and Part 6's ×1.5 layout
constants in `export.ts`.

## Context

- Fixed 1080×1920 composite letterboxed the wide, short page charts
  (100% × 180px) into tall panels: most of each panel was empty band.
- Composite chrome padding was generous and chart axis numbers
  (10-11px source) were hard to read in the exported clip.

## Decisions

- D30 Width stays 1080; height derived from the live chart aspect via
  `exportSize(source)` so each panel's chart area exactly matches the
  chart's width/height ratio. Even height for h264.
- D32 Composite padding tightened (margin/gaps/header/panel pads);
  chart fonts raised 11→13px / 10→12px with wider y-gutters.

## Consequences

- Export aspect follows the page layout at export time (chart CSS aspect),
  typically ~1080×1000 instead of 1080×1920 — very little empty space.
- Export sharpness still bounded by the live page canvas bitmap
  (ADR 004 D20); bigger source fonts are the readability fix, not upscale.
