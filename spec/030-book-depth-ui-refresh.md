# spec: 030 — Book depth dashboard UI refresh — what we doing

Base branch: `spec/029-book-pregame-audit` (tip `6feb268` at branch-off)

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main. PR base =
`spec/029-book-pregame-audit`, never `main` (the app does not exist on main).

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
| 1 | Design tokens + global CSS (orchestrator) | `src/style.css` defines the token block from ADR 008; page renders on paper background with no dark-theme leftovers | — |
| 2 | Restructure `App.vue` markup (orchestrator) | Top bar, scoreboard hero, sticky transport, two venue sheets, summary; every existing control/readout still present; `npm run build` passes | — |
| 3 | Bundle fonts (orchestrator) | `@fontsource-variable/archivo` + `@fontsource/ibm-plex-mono` in `package.json`, imported from `main.ts`; build emits woff2 assets | — |
| 4 | Re-theme canvas renderers (subagent A) | `src/lib/draw.ts` + `src/lib/export.ts` use ADR 008 chart palette; no behaviour edits; build passes | — |
| 5 | Verify build + browser drive-through (subagent B + orchestrator) | `npm run build` passes; agent-browser screenshots at KO−1m/KO/KO+5m, 0 console errors, 8 canvases painted, readout spot-check vs JSON | — |

## Touched files (verified against working tree)

| Path | Exists? | Change |
|---|---|---|
| `spec/030-book-depth-ui-refresh.md` | new | this spec |
| `adr/008-book-depth-ui-system.md` | new | visual-system decision record |
| `web/book-depth/package.json` | yes | font dependencies |
| `web/book-depth/package-lock.json` | yes | lockfile |
| `web/book-depth/index.html` | yes | title, theme-color |
| `web/book-depth/src/main.ts` | yes | font imports |
| `web/book-depth/src/style.css` | yes | full design system rewrite |
| `web/book-depth/src/App.vue` | yes | markup restructure, same script behaviour |
| `web/book-depth/src/lib/draw.ts` | yes | chart palette only |
| `web/book-depth/src/lib/export.ts` | yes | composite palette/font only |

## Key constants (design tokens)

| Token | Value | Use |
|---|---|---|
| `--paper` | `#f1f2ed` | page background |
| `--surface` | `#ffffff` | sheets, panels |
| `--ink` | `#16190f` | text, active controls |
| `--muted` | `#6d7466` | secondary text |
| `--line` | `#dadcd2` | hairlines |
| `--bid` | `#0b7a4b` | bid / buy series |
| `--ask` | `#c43d2b` | ask / sell series |
| `--spread` | `#a87b14` | spread series |
| slip $10/$100/$500/$1000 | `#3b6fd4` `#0b7a4b` `#a87b14` `#b03a8c` | slippage series |

## Verification (offline unless noted)

- `cd web/book-depth && npm run build`
- `cd web/book-depth && npx tsc --noEmit`
- Browser drive-through via agent-browser against `npm run dev` (local).
