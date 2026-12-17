# spec: 030 — Book depth dashboard UI refresh — what we doing

Base branch: `spec/029-book-pregame-audit` (tip `6feb268` at branch-off)

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main. PR base =
`spec/029-book-pregame-audit`, never `main` (the app does not exist on main).
PR: https://github.com/yo-hermes-bot/poly-arb/pull/19

## Overall task

- Modernise the single-page `web/book-depth/` dashboard (Vue 3 + Vite) without
  changing behaviour: same data loading, playback, scrubbing, collapse and
  video export, new visual system and page structure.
- Carry the new system through the canvas charts and the exported composite so
  the page and the video share one identity.

## Adjacent tasks (out of scope here)

- New panels, new metrics, or data-shape changes in the frame JSONs.
- Rebuilding the `dist/` artefacts (ignored; produced by `npm run build`).
- Mobile-specific interactions beyond responsive layout.

## Decisions locked (orchestrator, 2026-12-17)

| # | Decision | Value |
|---|---|---|
| D1 | Direction | Light "floodlit paper" theme, not another dark terminal |
| D2 | Colour discipline | Monochrome chrome; colour only for data semantics |
| D3 | Type | Archivo Variable (UI/display) + IBM Plex Mono (all numerals), bundled |
| D4 | Structure | Ledger sheets with hairline-divided sections, no card kit |
| D5 | Transport | Sticky playback/scrub bar |
| D6 | Hero | Scoreboard block: match, outcome, KO clock, wall clock |
| D7 | Charts | Canvas + export re-themed to the same tokens, layout unchanged |
| D8 | Behaviour | Zero functional change; all aria labels and controls kept |

Full rationale in `adr/008-book-depth-ui-system.md`.

## TODO

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 1 | Design tokens + global CSS (orchestrator) | `src/style.css` defines the token block from ADR 008; page renders on paper background with no dark-theme leftovers | `1a5f31a` |
| 2 | Restructure `App.vue` markup (orchestrator) | Top bar, scoreboard hero, sticky transport, two venue sheets, summary; every existing control/readout still present; `npm run build` passes | `1a5f31a` |
| 3 | Bundle fonts (orchestrator) | `@fontsource-variable/archivo` + `@fontsource/ibm-plex-mono` in `package.json`, imported from `main.ts`; build emits woff2 assets | `1a5f31a` |
| 4 | Re-theme canvas renderers (subagent A) | `src/lib/draw.ts` + `src/lib/export.ts` use ADR 008 chart palette; no behaviour edits; build passes | `6fe99be` |
| 5 | Verify build + browser drive-through (subagent B + orchestrator) | `npm run build` passes; agent-browser screenshots at KO−1m/KO/KO+5m, 0 console errors, 8 canvases painted, readout spot-check vs JSON | this commit |

Verification results (2026-12-17):

- `npm run build` pass; `npx tsc --noEmit` pass; `git diff --check` clean.
- agent-browser on the dev server: Archivo Variable + IBM Plex Mono loaded,
  8/8 canvases painted, no horizontal overflow, sticky transport pins at
  top=0, zero runtime errors while switching outcome, scrubbing to KO,
  playing at 100×, toggling log10, collapsing all panels and switching game
  (PSG–Roma loaded, readouts refreshed, export button enabled).
- Contrast audit: all text pairs meet WCAG AA (lowest 4.77:1) after
  darkening `--muted` `#6d7466` → `#656c5f` (was 4.3:1 on paper) and
  `--spread` `#a87b14` → `#8a6410` (delta text was 3.8:1 on white).
- Independent audit subagent: behaviour diff clean, no dark hexes, no dead
  CSS, palette consistent; its three findings (delta contrast, canvas/export
  ground mismatch, undocumented tokens) are fixed above.

## Part 2 (human ask, 2026-12-17): dark mode + export parity

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 6 | Dark theme tokens + toggle (orchestrator) | `data-theme` switch with system default and localStorage persistence, no first-paint flash; toggle in top bar; both themes meet AA | `a3580ee` |
| 7 | Canvas palette follows theme (subagent A) | `draw.ts` reads CSS custom properties via `src/lib/palette.ts`; charts repaint on toggle; no hardcoded theme hexes left | `a3580ee` |
| 8 | Export composite mirrors the page (orchestrator) | Same header content (match, competition/date, outcome, phase, clock, wall clock, kickoff), venue stat blocks (mid/spread/liq + detail line), panel titles; theme-aware; 1080 wide, height from chart aspect | `a3580ee` |
| 9 | Verify both themes + export composite (subagent B + orchestrator) | Toggle persists across reload, 8 canvases repaint, composite canvas non-blank with expected labels and correct size in both themes, no runtime errors, build passes | `a3580ee` `d23e7e7` |

Verification results, Part 2 (2026-12-17):

- `npm run build` + `npx tsc --noEmit` pass.
- Theme: default light; Dark toggle sets `data-theme=dark`, persists to
  localStorage and survives reload (body `#12150e`, toggle stays Dark); all
  8 canvases repaint on toggle; `theme-color` meta follows; Light restores.
- Export composite rendered directly in the page at 1080×1000: dark ground
  `#12150e` with panel `#1a1e15`, light ground `#f1f2ed` with panel
  `#ffffff`; ~6k distinct colours, 72% non-background pixels.
- Audit subagent: `exportSize` and `drawComposite` panel maths agree, no
  header overlap at 1080, every `CompositeMeta` field consumed, export loop
  identical to spec 029. Its findings (unguarded localStorage, faint dark
  hairlines, undocumented `--shade`/`--ink-hover`) are fixed in `d23e7e7`.

## Touched files (verified against working tree)

| Path | Exists? | Change |
|---|---|---|
| `spec/030-book-depth-ui-refresh.md` | new | this spec |
| `adr/008-book-depth-ui-system.md` | new | visual-system decision record |
| `adr/009-book-depth-dark-mode.md` | new | dark palette + export parity record |
| `web/book-depth/package.json` | yes | font dependencies |
| `web/book-depth/package-lock.json` | yes | lockfile |
| `web/book-depth/index.html` | yes | title, theme-color, theme bootstrap |
| `web/book-depth/src/main.ts` | yes | font imports |
| `web/book-depth/src/style.css` | yes | full design system rewrite + dark tokens |
| `web/book-depth/src/App.vue` | yes | markup restructure, theme toggle, export meta |
| `web/book-depth/src/lib/palette.ts` | new | CSS-variable palette reader |
| `web/book-depth/src/lib/draw.ts` | yes | chart palette from theme |
| `web/book-depth/src/lib/export.ts` | yes | composite mirrors page, theme-aware |

## Key constants (design tokens)

| Token | Value | Use |
|---|---|---|
| `--paper` | `#f1f2ed` | page background |
| `--surface` | `#ffffff` | sheets, panels |
| `--ink` | `#16190f` | text, active controls |
| `--muted` | `#656c5f` | secondary text |
| `--line` | `#dadcd2` | hairlines |
| `--bid` | `#0b7a4b` | bid / buy series |
| `--ask` | `#c43d2b` | ask / sell series |
| `--spread` | `#8a6410` | spread series + delta text |
| slip $10/$100/$500/$1000 | `#3b6fd4` `#0b7a4b` `#8a6410` `#b03a8c` | slippage series |

## Verification (offline unless noted)

- `cd web/book-depth && npm run build`
- `cd web/book-depth && npx tsc --noEmit`
- Browser drive-through via agent-browser against `npm run dev` (local).
