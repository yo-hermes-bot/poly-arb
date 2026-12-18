# ADR 016 — Book-depth chart palette, dark mode, two fonts (spec 034 expansion)

## Context

Spec 034 shipped yoapp light tokens verbatim with hand-picked chart
series colours (bid = accent teal, ask `#b3372f`, spread `#a16207`,
slip sizes darkening teal→ink) and a system-sans stack (ADR 015
decisions 6–7). The human then supplied a chart palette
(`--chart-1…8` + grid/axis/tick, light and dark) and a full light/dark
chrome token set (written as a Tailwind v4 `@theme` /
`@custom-variant` snippet), and asked for better chart colours, a dark
mode, Merriweather for text, and JetBrains Mono for numbers/charts.
This app is plain CSS (Vue + Vite, no Tailwind build step), so the
snippets are token values to transplant, not a framework to adopt.

## Decisions

1. **Chart palette verbatim, series are aliases.** `--chart-*` tokens
   are declared in `:root` and `.dark` exactly as supplied. Series
   colours reference them: bid `--chart-1` (teal, mirrors
   `--color-accent`), spread `--chart-2` (amber), ask `--chart-4`
   (rose), slip `$10/$100/$500/$1000` = `--chart-3/5/6/7`
   (sky/violet/lime/orange), depth-map mid line `--chart-8` (slate).
   Reserving 1/2/4 for bid/spread/ask keeps slip hues from colliding
   with those series when comparing panels; distinct hues per slip
   size replace the old teal→ink ramp, whose mid sizes were hard to
   tell apart. Gridlines/domain/tick text use `--chart-grid` /
   `--chart-axis` / `--chart-tick` instead of chrome line/ink tokens.
   No per-mode darkened adaptations (the ADR 015 spread darkening is
   gone): the supplied dark block already brightens every token for
   zinc-900 surfaces.
2. **Dark mode = `.dark` class on `<html>`, plain CSS.** The Tailwind
   snippet is translated token-for-token into `:root` (light) and
   `.dark` (dark) blocks in `style.css`; no `tailwindcss` dependency,
   `@theme`, or `@custom-variant` is added to a no-build-step CSS
   file. `--color-surface-sunken` (not in the snippet, unused by any
   selector) is kept and mapped to the hover tone in each mode so the
   token does not silently vanish. `color-scheme: light|dark` follows
   the class so native selects/range scrollbars match.
3. **Theme init order: stored choice > OS > light, applied pre-paint.**
   A blocking inline script in `index.html` reads
   `localStorage["book-depth-theme"]` then
   `matchMedia("(prefers-color-scheme: dark)")` and sets the class
   before first paint (no FOUC, no flash of wrong chart colours —
   charts read computed vars at first draw). The col-1 segmented
   Light|Dark control mirrors the Outcome control; choosing persists
   to the same key. Until the user chooses, an OS change is followed
   live. Toggling redraws every chart: renderers read
   `getComputedStyle(host)` vars on each draw (spec 034), so the
   class flip + next-tick redraw is the whole integration.
4. **Two fonts, loaded from Google Fonts with local fallbacks.**
   Merriweather (`--font-text`) carries body/UI text; JetBrains Mono
   (`--font-mono`) carries numbers and charts — readout values,
   timestamps, tick rows, venue mid, panel units, and every SVG text
   element (`CHART_FONT` in `charts.ts`, replacing `system-ui`).
   ADR 015 chose no webfont for offline-first; the explicit ask for
   named fonts supersedes that, softened by fallback stacks
   (Georgia / `ui-monospace`) so offline or blocked-font renders stay
   legible and layout-stable. Self-hosting woff2 was rejected: binary
   blobs + subsetting for two families to serve a local audit tool
   is cost without a requirement (the data JSONs are already served
   from the same origin; fonts degrade gracefully).

## Consequences

- ADR 015 decision 6 (yoapp light tokens verbatim, series extensions)
  and decision 7 (no webfont) are superseded for colours/fonts; its
  layout, D3, and USD decisions stand.
- Light accent moves `#0f766e` → `#14b8a6` (now identical to
  `--chart-1` by design in the supplied tokens): chips, play button,
  segmented active state, focus rings, and range accents all brighten
  in light mode; `accent-soft-ink` keeps the darker `#0f766e` for
  small text on soft fills.
- Dark surfaces invert the usual raised/surface order exactly as
  supplied (surface `#27272a` lighter than raised `#18181b`); panels
  sit on raised, page ground on surface, per token names — kept
  verbatim rather than "corrected".
- `--color-ink-faintest` is defined in both modes but no selector
  uses it yet; it is available for future tertiary text.
- Verification must cover both modes (computed `--chart-1` flip,
  chart redraw, persistence across reload) — see spec 034 expansion
  task 9.
