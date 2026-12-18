# ADR 008 — Book depth Material 3: CSS tokens, inline SVG, USD units

Status: accepted 2026-12-18 (orchestrator, spec 030; stitch.html reference).

## Context

- `stitch.html` is a Tailwind-CDN + Material Symbols mock with hardcoded
  fixture numbers. The app is a Vite/Vue build fetching real JSON for
  11 games, canvas-drawn, with video export. CDN Tailwind/icon fonts
  would add network-only runtime deps and break offline build/preview.

## Decisions

- M3 color/typography/spacing tokens become CSS custom properties in
  `src/style.css` (light via `:root`, dark via `html.dark`); components
  use them directly, no Tailwind. Google Fonts `<link>` only, with
  system-ui/monospace fallbacks so offline still renders.
- Icons needed (chart, sport, check, play/pause, theme) are inline SVG
  in `App.vue`, not the Material Symbols font.
- Canvas charts read token values (`--md-bid`, `--md-grid`, `--md-ink`,
  …) via `getComputedStyle(document.documentElement)` in `prep()`, so
  light/dark toggle recolors charts without a palette prop threaded
  through every draw call. Series colors (bid/ask/spread/slip sizes)
  are theme-invariant hex from the stitch config.
- Depth + liquidity switch from shares to USD (`Σ price×size`), per
  stitch labels/footer. `liquidityWithin5c` keeps its name/signature,
  changes unit; summary-table depth5 (shares, from `depth5_*` fields)
  is unchanged — it is a separate median stat, not the chart.

## Consequences

- Light theme is fully supported (stitch default was dark; app default
  stays dark, toggle flips `<html class>`).
- Export composite stays dark-styled regardless of page theme (video
  artifact, ADR 004/005 unchanged).
- Fonts degrade offline; layout uses pill/card geometry independent of
  font files.
