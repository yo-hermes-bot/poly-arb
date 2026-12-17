# ADR 009 — Dark mode and export parity (spec 030 Part 2)

Status: accepted 2026-12-17 (human ask: "add dark mode", "video export
doesn't match how the frontend looks").

## Context

- ADR 008 shipped one light theme. The dashboard is used over long sessions,
  so a dark counterpart is wanted, but the identity (paper/ink, monochrome
  chrome, semantic data colour) must survive the inversion.
- The video composite was built before the UI refresh: it drew its own
  minimal header and venue lines instead of the page's scoreboard, stats and
  panel vocabulary, so the exported clip did not look like the product.
- Canvas colours were hardcoded in `draw.ts`/`export.ts`; a second theme
  would have duplicated the palette in three more places.

## Decisions

- D1 **Two themes, one token set.** `:root` is light; `[data-theme='dark']`
  overrides the same custom properties. No component-level theme branches.
- D2 **Dark is an inversion of the paper identity, not a neon terminal.**
  Deep olive-ink ground (`#12150e`), raised sheets (`#1a1e15`), warm paper
  text (`#f0f1e8`), muted sage (`#9aa18c`). Data hues lift for dark contrast
  (mint bid, coral ask, amber spread) but stay in the same families.
- D3 **System default, explicit choice persists.** An inline head script sets
  `data-theme` before first paint (localStorage → `prefers-color-scheme`),
  the top-bar toggle writes the choice back. No flash of the wrong theme.
- D4 **Canvas reads the tokens.** `src/lib/palette.ts` resolves CSS custom
  properties; `draw.ts` and `export.ts` consume it, so page, charts and video
  cannot drift from the stylesheet.
- D5 **Export mirrors the page.** The composite repeats the scoreboard header
  (match, competition/date, outcome, phase, KO clock, wall clock, kickoff),
  per-venue stat blocks (mid / spread / liq≤5c + detail line) and the same
  panel titles, on the same paper/surface grounds, in both themes. Width stays
  1080 with height derived from the chart aspect (ADR 007).

## Dark palette

| Token | Light | Dark |
|---|---|---|
| paper | `#f1f2ed` | `#12150e` |
| surface | `#ffffff` | `#1a1e15` |
| ink | `#16190f` | `#f0f1e8` |
| text | `#333a2e` | `#d4d7c9` |
| muted | `#656c5f` | `#9aa18c` |
| line | `#dadcd2` | `#30362a` |
| line strong | `#c6c9bd` | `#454c3b` |
| grid | `#e3e5dc` | `#272c21` |
| shade (canvas) | `rgba(22,25,15,.06)` | `rgba(240,241,232,.08)` |
| ink hover | `#2a2f22` | `#dcded2` |
| bid | `#0b7a4b` | `#46c98d` |
| ask | `#c43d2b` | `#ef7b66` |
| spread | `#8a6410` | `#d9a83f` |
| slip 10/100/500/1000 | `#3b6fd4` `#0b7a4b` `#8a6410` `#b03a8c` | `#7aa2ff` `#46c98d` `#d9a83f` `#e98bc9` |

## Consequences

- Every chart draw resolves ~12 CSS variables; negligible against canvas
  painting, and a theme toggle simply triggers a redraw.
- The export loop re-renders the composite per frame, so the clip inherits the
  active theme automatically.
- Theme choice is per-browser (localStorage), not per-game.
