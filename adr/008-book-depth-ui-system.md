# ADR 008 — Book depth dashboard visual system (spec 030)

Status: accepted 2026-12-17 (orchestrator; direction set by the frontend-design
brief in the session).

## Context

- `web/book-depth/` is a dense analyst page: two venues, eleven readouts each,
  four canvas panels each, a scrubber, playback, export.
- The first version used the stock dark slate kit (rounded cards, one border
  radius, blue accent). It reads as a default template and fights the data:
  bid/ask green/red sit on near-black, and the long readout line wraps without
  hierarchy.
- The subject is football match order books. The tool is used around kickoff,
  where the clock is the anchor.

## Decisions

- D1 **Light "floodlit paper" theme.** Warm-neutral paper background, white
  sheets, ink text. Deliberate departure from the dark-terminal default;
  charts read better as ink on paper and the page is easier to scan.
- D2 **Monochrome chrome, semantic data colour.** Interactive states use ink,
  not a brand accent. Green/red/ochre and the four slip hues are reserved for
  bid, ask, spread and slippage series. No gradients, no shadows.
- D3 **Type pairing.** Archivo Variable for UI and display (tight tracking,
  weights 500-650), IBM Plex Mono for every numeral (clock, prices, sizes,
  table cells) with tabular figures. Both bundled via `@fontsource` so builds
  stay offline and consistent across machines.
- D4 **Ledger structure.** Each venue is one white sheet: header, stat grid,
  then chart sections separated by hairlines. No nested rounded-card kit;
  hierarchy comes from rules, spacing and type scale.
- D5 **Sticky transport bar.** Play, scrubber, ticks, speed, log/cap toggles
  and collapse-all stay pinned while the charts scroll. Long pages keep their
  controls.
- D6 **Scoreboard hero.** Match title, competition, kickoff, the live
  `KO±mm:ss` clock and wall clock, and the outcome segmented control. The
  clock is the largest numeral on the page.
- D7 **One identity across page and export.** `draw.ts` and `export.ts` use the
  same palette and font families; export dimensions/aspect behaviour is
  unchanged (ADR 007).
- D8 **No behaviour change.** Data loading, playback speeds, scrub mapping,
  collapse state, keyboard/aria labels and the export loop are untouched.

## Palette

| Token | Value |
|---|---|
| paper | `#f1f2ed` |
| surface | `#ffffff` |
| ink | `#16190f` |
| text | `#333a2e` |
| muted | `#656c5f` |
| line | `#dadcd2` |
| line strong | `#c6c9bd` |
| grid (canvas) | `#e3e5dc` |
| ink hover | `#2a2f22` |
| bid | `#0b7a4b` |
| ask | `#c43d2b` |
| spread | `#8a6410` |
| slip 10/100/500/1000 | `#3b6fd4` `#0b7a4b` `#8a6410` `#b03a8c` |

Charts sit on the white surface (`--surface`) on both the page and the
exported composite, so the video ground matches the page ground.

## Consequences

- The page and the exported video look like one product, not a chart dump.
- Fonts add ~200 KB of woff2 assets; no runtime network dependency.
- Chart colours are duplicated in `draw.ts` / `export.ts` and the CSS tokens;
  keep the tables in this ADR as the single reference when changing them.
- `dist/` is ignored; deployers must rebuild to pick up the fonts.
