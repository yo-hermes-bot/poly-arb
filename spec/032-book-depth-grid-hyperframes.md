# spec: 032 — Book-depth grid + HyperFrames export — what we doing

Base branch: `spec/031-halftime-liquidity-review` (tip `53bd88f` at branch-off)

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main. PR base =
`spec/031-halftime-liquidity-review`, never `main` (the app does not exist on main).

## Overall task

Two human asks (2026-12-17), done task by task in this order:

1. `web/book-depth/` layout: remove container padding, split buy/sell
   slippage, turn the one-column panel stack per venue into a 1-2-2 grid
   (row 1 liquidity depth, row 2 buy + sell slippage, row 3 spread + 5c
   liquidity).
2. Use HeyGen HyperFrames to export video (replace/augment the current
   in-browser MediaRecorder composite export).

## Adjacent tasks (out of scope)

- New metrics, new data, or behaviour changes beyond the named layout/export.
- HyperFrames cloud rendering (HeyGen API key, paid) unless the local CLI
  spike proves impossible; cloud stays a documented fallback only.
- Merging any PR to `main`.

## Decisions locked (orchestrator, 2026-12-17)

| # | Decision | Value |
|---|---|---|
| D1 | Container padding | `.app` side padding removed (desktop 24px, mobile 14px); sticky `.transport` loses its compensating `-24px/-14px` negative margins and inline padding. Venue/panel interior padding retained for legibility (assumption, see ADR 012) |
| D2 | Panel grid per venue | CSS grid, 2 columns: row 1 `depth` spans full width, row 2 `slip-buy` + `slip-sell`, row 3 `spread` + `liq`. Below 640px it collapses to one column (all full width) |
| D3 | Slippage split | `drawSlippage` gains a `side` filter (`buy`/`sell`); split panels plot only that side (solid, 4 sizes), y-domain and legend from that side only. Combined mode kept as the default |
| D4 | Panel keys | `PANEL_KEYS = depth, slip-buy, slip-sell, spread, liq`; canvas keys `${venue}-slip-buy` / `${venue}-slip-sell`; collapse-all covers all 5 |
| D5 | Export composite | Mirrors the 1-2-2 page grid: row heights from each source canvas aspect at its display width (full vs half column), max per row. MediaRecorder mechanics unchanged in Part 1 |
| D6 | HyperFrames | Local open-source CLI (`npx hyperframes`, Node ≥22.19) rendering an HTML composition to MP4; no HeyGen API key, no cloud billing. Gated on a spike (host has no system ffmpeg) — Part 2 spec'd after the spike |
| D7 | Transactions | None. Local build/render only |

Full rationale: `adr/012-book-depth-panel-grid.md` (Part 1); Part 2 ADR after spike.

## TODO

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 1 | Spec + ADR 012 + branch (orchestrator) | This spec + ADR committed; base branch named above | `a23ade7` |
| 2 | Split slippage renderer (subagent A) | `src/lib/draw.ts`: `side` filter plots one side only (solid lines, own y-domain, single-row legend); combined default unchanged; `tsc --noEmit` clean | `eb2f153` |
| 3 | Grid layout + no container padding (orchestrator) | `src/App.vue` + `src/style.css`: 1-2-2 grid per venue, 5 panels/venue (10 canvases), `.app`/`.transport` side padding gone, collapse works per new keys, kickoff + halftime modes intact | `eb2f153` |
| 4 | Export composite mirrors grid (subagent A) | `src/lib/export.ts`: rows `[depth] / [slip-buy, slip-sell] / [spread, liq]`; `exportSize` fits row aspects; `tsc --noEmit` clean | `eb2f153` |
| 5 | Verify Part 1: build + browser drive-through (subagent B + orchestrator) | `npm run build` + `tsc --noEmit` pass; agent-browser: 10 canvases painted, no h-overflow, grid rows correct at desktop width, buy/sell panels differ, 0 console errors; export composite non-blank with new labels | `eb2f153` |
| 6 | Part 2 spike: HyperFrames local render (orchestrator) | Minimal composition renders to a playable MP4 on this host via `npx hyperframes` (ffmpeg/Chromium provisioning documented); go/no-go recorded in spec + ADR | `aa1d22f` |
| 7 | Part 2: book-depth HyperFrames composition + export path (subagent A) | Composition under `web/book-depth/` renders the page composite deterministically from game JSON; documented render command produces MP4 >0 bytes offline (after one-time install) | `0481877` |
| 8 | Verify Part 2 + PR (orchestrator) | Rendered MP4 probed (duration/codec/size); human-verifiable stills/page; PR opened against `spec/031-halftime-liquidity-review`, not merged | PR blocked: branch pushed (`d30c2d4`), no gh auth/token on host — human opens PR from compare URL in Part 2 results |

Part 2 decisions (orchestrator, 2026-12-17; spike Task 6 GO):

| # | Decision | Value |
|---|---|---|
| D6 | Renderer | Local `hyperframes@0.10.46` CLI (devDependency), no HeyGen API key / cloud |
| D7 | FFmpeg | npm static `@ffmpeg-installer/ffmpeg` + `@ffprobe-installer/ffprobe` via `HYPERFRAMES_FFMPEG_PATH`/`HYPERFRAMES_FFPROBE_PATH` (host: Alpine, no root, no system ffmpeg) |
| D8 | Browser export | MediaRecorder button kept; HyperFrames is the deterministic CLI path (`npm run video:hyperframes`) |
| D9 | Composition | 1080x816, light-theme DOM mirror of the composite (header, venue stats, 1-2-2 panels, 10 canvases); charts ported from `draw.ts`; GSAP seek redraws at frame tIndex; pacing 0.1s/data-frame at `--fps 10` |
| D10 | Data/assets | `hyperframes/build.mjs` generates `generated/data.js` (game/outcome/mode/duration) + local fonts/GSAP from `node_modules`; `generated/` gitignored; render fully offline |

Spike evidence: blank `init` composition (10s, 1920x1080) rendered via
local CLI to h264 MP4 (300 frames @30fps, 28,340 B) in 18.5s;
`ffprobe` confirms codec/duration. `npx hyperframes` stalled on this
host — use the project-local install. `/dev/shm` 64MB warning and
screenshot-capture fallback are non-fatal; system Chromium used.

Full rationale: `adr/013-hyperframes-video-export.md`.

Part 1 results (2026-12-17, orchestrator):

- Subagent A: `drawSlippage` side filter (split = solid, own y-domain,
  single-row legend, plot y0 19; combined unchanged) + `export.ts`
  `PANEL_ROWS` 1-2-2 with shared per-row height maths for `exportSize` /
  `drawComposite`; `tsc --noEmit` + `vite build` clean.
- Subagent B browser verify (1280px viewport): 10/10 canvases painted;
  geometry row1 depth full width, row2 slip-buy/slip-sell same row
  (~0.47x depth width each), row3 spread+liq same row; `.app` padding
  L/R `0px`, `.transport` margin `0px`; buy≠sell pixel hashes differ;
  scrub/play/log10/collapse/outcome-switch/halftime all pass, 0 console
  errors, no h-overflow; PM mid at KO `0.455` matches JSON frame t=0.
- Full export path: MP4 downloaded (2,004,169 B), button restored.
  Screenshots `/tmp/opencode/grid032.png`, `/tmp/opencode/grid032-ht.png`.
- Orchestrator: `npm run build` + `npx tsc --noEmit` + `git diff --check`
  clean; `uv run ruff check .` + `uv run ty check` clean (no py changes).

Part 2 results (2026-12-17, orchestrator + subagent A):

- Subagent A: `hyperframes/index.html` (1080x816 template), `composition.js`
  (faithful plain-JS port, GSAP seek-redraw, frozen light palette),
  `build.mjs` (data.js + fonts/GSAP + duration-substituted index copy),
  `render.mjs` (installer ffmpeg env + chmod fix), devDeps
  `hyperframes@0.10.46`/`gsap`/`@ffmpeg-installer/*`, scripts
  `hyperframes:build` / `video:hyperframes`; `generated/`+`renders/`
  gitignored (root `*.html` ignore trap countered with anchored `!/index.html`).
- Orchestrator verify: `npm run build` + `npx tsc --noEmit` clean;
  ffprobe both renders — kickoff h264 1080x816@10fps, 241 frames,
  24.100000s, 1,052,081 B; halftime h264, 201 frames, 20.100000s,
  1,669,630 B. Stills `/tmp/opencode/hf032-kickoff-mid.png` (KO+00:00,
  readouts match page) and `/tmp/opencode/hf032-ht-mid.png` (KO+50:00,
  Half-time window, HT band) visually checked.
- Polish (orchestrator, in `0481877`): narrow-plot labels in `draw.ts` +
  composition port — slip legend 11px when canvas <270px (`$1000` no
  longer clips), wide-span x ticks short-form (`+25`/`+50`...) when plot
  <260px. Last HT tick (`+100`) still kisses the right edge; inherited
  centre-on-tick behaviour, accepted.
- PR (Task 8): branch `spec/032-book-depth-grid-hyperframes` pushed to
  origin (tip `d30c2d4` at push). PR creation blocked on this host —
  `gh` has no auth and no GitHub token in env (git push itself works).
  Human: open PR base `spec/031-halftime-liquidity-review` ← head
  `spec/032-book-depth-grid-hyperframes`:
  https://github.com/yo-hermes-bot/poly-arb/compare/spec/031-halftime-liquidity-review...spec/032-book-depth-grid-hyperframes

## Touched files (verified against working tree)

| Path | Exists? | Change |
|---|---|---|
| `spec/032-book-depth-grid-hyperframes.md` | new | this spec |
| `adr/012-book-depth-panel-grid.md` | new | Part 1 grid/padding decisions |
| `web/book-depth/src/App.vue` | yes | panel grid markup, split slip panels, new panel keys, drawAll wiring |
| `web/book-depth/src/style.css` | yes | remove `.app`/`.transport` side padding; `.venue-panels` 1-2-2 grid + mobile collapse |
| `web/book-depth/src/lib/draw.ts` | yes | `drawSlippage` side filter |
| `web/book-depth/src/lib/export.ts` | yes | composite rows mirror 1-2-2 grid; `exportSize` per-row aspects |
| `adr/013-hyperframes-video-export.md` | new | Part 2 spike + HyperFrames decisions |
| `web/book-depth/hyperframes/index.html` | new (Part 2) | composition template (1080x816 DOM composite) |
| `web/book-depth/hyperframes/composition.js` | new (Part 2) | chart port + GSAP seek-redraw timeline |
| `web/book-depth/hyperframes/build.mjs` | new (Part 2) | generate `generated/data.js` + fonts/GSAP copies from game JSON |
| `web/book-depth/hyperframes/render.mjs` | new (Part 2) | build + spawn CLI with ffmpeg env; `video:hyperframes` entry |
| `web/book-depth/hyperframes/generated/` | new (Part 2, gitignored) | generated data/fonts/vendor |
| `web/book-depth/package.json` + lock | yes | `hyperframes`, `gsap`, `@ffmpeg-installer/*` devDeps + scripts |

## Key constants

- Panel keys: `depth`, `slip-buy`, `slip-sell`, `spread`, `liq` (5/venue, 10 canvases).
- Grid: `grid-template-columns: repeat(2, minmax(0, 1fr))`; depth `grid-column: 1 / -1`; one column below 640px.
- Canvas height stays 170px in all rows (existing `.chart` rule, unchanged).
- Export width stays 1080 (ADR 005/007); height derives from grid row aspects (ADR 012).

## Zero code

- No live trading, signing, or order calls anywhere in this spec.
- No new tests (`AGENTS.md`); verify via build + browser drive-through + render probe.

## Verification commands (offline unless noted)

```bash
cd web/book-depth && npm run build
cd web/book-depth && npx tsc --noEmit
git diff --check
```

Browser drive-through via agent-browser against `npm run dev` (local).
