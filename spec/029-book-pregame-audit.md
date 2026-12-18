# spec: 029 — Book pre-game coverage audit — what we doing

Base branch: `spec/028-python-perf-book` (tip `0a7e60d` at branch-off)

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main. PR base = 
`spec/028-python-perf-book`, never `main`.

Checkpoint rule (human, 2026-12-17): after Task 3, STOP for human review
of kept/dropped games before any downstream use of the filtered set.

## Overall task

- For every game whose Polymarket books were pulled into `data/`, find the
  game start (`gameStartTime`) from the Polymarket Gamma API.
- Keep games with at least 30 minutes of book data before game start.
- Deliverable this spec: reproducible audit script + per-token/per-game
  report + checkpoint review. No data is moved, deleted, or filtered
  in place.

## Adjacent tasks (out of scope here)

- Using kept games for replay/backtest/arbitrage analysis (post-checkpoint).
- Hyperliquid-side pre-game coverage (same rule, HL books).
- Repairing stale `tests/test_arb_exec.py` economics fixtures (known red).

## Decisions locked (human, 2026-12-17)

| # | Decision | Value |
|---|---|---|
| D1 | Book source | `data/book/venue=polymarket` (dense reconstructed book, `timestamp_ms`) |
| D2 | 30-min rule | Distinct pre-KO 5-min buckets with any book row `timestamp_ms < KO` >= 6 (30m); gaps allowed |
| D3 | Game rollup | Game kept if ANY of its 6 tokens passes (event = 3 markets x YES/NO) |
| D4 | KO source | Gamma `gameStartTime`; fallback `endDate` flagged in report |
| D5 | Gamma lookup | `GET /markets?clob_token_ids=<token>&closed=true` (closed=true required for historical games; verified `[]` without it) |
| D6 | Transactions | None. Read-only GETs only. |

## TODO

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 1 | Per-token bucket timeline from `data/book/venue=polymarket` (subagent) | `book_assets.csv` (132 rows) + `book_buckets.csv`; bucket==5-min floor validation reported | `aa6ddba` |
| 2 | Gamma `gameStartTime` per token (subagent) | `gamma_tokens.csv` 132 rows, raw JSON cached, found/missing + fallback counts, toml-kickoff cross-check | `aa6ddba` |
| 3 | Join, apply D2+D3, write report + script | Per-token + per-game CSVs; checkpoint tables presented to human; STOP | `aa6ddba` |
| 4 | Post-checkpoint downstream use of kept games | = Part 2 visualization (human selected 5 kept games, 2026-12-17) | — |
| 5 | HL coin mapping + [KO-10m,KO+10m] coverage gate for 5 kept games (subagent) | Per-game 12-asset (6 PM + 6 HL) mapping from toml pairs metadata; coverage pass/fail per asset | `16248af` |
| 6 | Frame extraction to JSON (subagent) | `script/book_audit/frames.py`; 241 frames/game/asset (5s step), buy+sell slippage $10/$100/$500/$1000, insufficient-depth flagged | `16248af` |
| 7 | Vue depth-animation app (subagent) | `web/book-depth/` Vite+Vue3+TS; synced PM\|HL panels, scrubber+play, build passes | `16248af` |
| 8 | Verify: build + agent-browser drive-through + spot-check frames (orchestrator) | Screenshots at KO-1m/KO/KO+5m, 0 console errors, 3-frame parquet spot-checks match | `8975a82` |
| 9 | Part 2 checkpoint: human reviews animation before any liquidity conclusion | STOP after PR update | — |
| 10 | Spread + liquidity≤5¢ panels (PM\|HL, −600…+600s) | `web/book-depth/src/lib/draw.ts` + `src/App.vue`; split bid/ask liquidity lines, log toggle, cursor readout | `96c5235` |
| 11 | Verify: build + agent-browser drive-through (orchestrator) | Screenshots KO−1m/KO/KO+5m linear+log, 10 canvases painted, readout spot-check vs JSON | `96c5235` |
| 12 | Frame extraction for 6 span-pass games (`frames.py` KEPT_SLUGS 5→11) | 6 new JSONs × 241 frames, toml mapping chains pass, 72/72 coverage gate, summary 198 rows | `d5e0fbb` |
| 13 | App: +6 game selector entries, +20×/50× speeds | `web/book-depth/src/App.vue` GAMES/SPEEDS; build passes | `d5e0fbb` |
| 14 | Verify: build + agent-browser (orchestrator) | New-game switch + 20×/50× advance measured, screenshots, readout vs JSON | `d5e0fbb` |
| 15 | Composite canvas lib `src/lib/export.ts` (subagent A) | `drawComposite`/`pickVideoMimeType`/`videoExtension` per contract below; `tsc --noEmit` clean | `519a00e` |
| 16 | App export wiring: button, recorder loop, download (subagent B) | `Export video`→progress/Cancel, ~24s fixed pace, position restored, inline error if unsupported; `npm run build` passes | `519a00e` |
| 17 | Verify: build + agent-browser export run (orchestrator) | Blob >0 bytes with expected MIME, button state restored, screenshot; checklist clean | `519a00e` |
| 18 | Composite lib 1080p + drop depth-change panel, export only (subagent A) | `src/lib/export.ts`: `EXPORT_WIDTH=1080`, `EXPORT_HEIGHT=1920`, `PANELS` without `change` (depth/slip/spread/liq), layout+fonts ×1.5 per Part 6 contract; `tsc --noEmit` clean | `020e6df` |
| 19 | App export wiring: bitrate bump (subagent B) | `src/App.vue`: `videoBitsPerSecond` 5_000_000→12_000_000 only; page depth-change panel/draw untouched; `npm run build` passes (orchestrator runs) | `020e6df` |
| 20 | Verify: build + agent-browser 1080p export run (orchestrator) | Blob >0 bytes, probed video 1080×1920 + expected MIME, 8 panels / no `Depth change since KO` label in composite, page still 10 canvases, button restored, screenshot; checklist clean | `020e6df` |
| 21 | `draw.ts`: walk semantics + delete depth-change code (subagent A) | `drawTimeSeries` draws 0…cursor only, y-domain from walked values, cursor line/dots removed; `drawSpread` cap-excluded count walked-only; `drawDepthChange`/`aggregateBins`/`formatSigned` deleted; `tsc --noEmit` clean | `a3f6a09` |
| 22 | App: remove depth-change panel (subagent B) | `src/App.vue`: figure, `drawDepthChange`/`formatSigned` imports, `PANEL_KEYS` entry, `baselineIndex`/`baselineFrameAt`/`depthDeltaLabel`, `drawAll` change block gone; spread/liq titles say walk-to-cursor; `src/style.css`: `canvas.chart.change` gone. No other panel touched | `a3f6a09` |
| 23 | Verify: build + agent-browser (orchestrator) | Page 8 canvases, no depth-change text/aria; at KO−1m spread+liq lines end at cursor with future blank, full at end; export run 1080×1920 walks; screenshots; checklist clean | `a3f6a09` |
| 24 | Export size from chart aspect (orchestrator) | `src/lib/export.ts`: `EXPORT_HEIGHT` gone; `exportSize(source)` → `{width:1080, height}` with chart areas exactly source-aspect (even height); `drawComposite` uses caller canvas w/h, no constant resize. `src/App.vue`: sizes composite via `exportSize(canvasEls['polymarket-depth'])` before `captureStream` | `a0fb956` |
| 25 | Verify: build + agent-browser export (orchestrator) | Source chart w×h probed; exported video width=1080, height=formula (even), charts fill panel width (no letterbox bands); screenshot; checklist clean | `a0fb956` |

## Touched files (verified against working tree)

| Path | Exists? | Change |
|---|---|---|
| `spec/029-book-pregame-audit.md` | new | this spec |
| `adr/002-book-pregame-audit.md` | new | decision record (D1-D6) |
| `script/book_audit/__main__.py` | new | reproducible audit (fetch-cache + offline join) |
| `analytics/book-pregame-audit.csv` | new | generated per-token report |
| `analytics/book-pregame-audit-games.csv` | new | generated per-game report |
| `data/book/venue=polymarket/**/*.parquet` | yes | read-only, never modified |
| `script/arb_exec/*.toml` | yes | read-only cross-check of slug/kickoff |
| `script/arb_config/gamma.py` | yes | reference only (`_kickoff`, `gameStartTime` parsing); not modified |
| `adr/003-book-depth-animation.md` | new | Part 2 decisions D7-D12 |
| `adr/004-video-export.md` | new | Part 5 decisions D20-D22 |
| `adr/005-video-export-1080p.md` | new | Part 6 decisions D23-D25 (supersedes D20 size/panels, D22 bitrate) |
| `web/book-depth/src/lib/export.ts` | new | Part 5 composite canvas + MIME helpers (no Vue import); Part 6: 1080×1920, 4 panels/venue |
| `web/book-depth/src/App.vue` | yes | Part 6: export bitrate only (page panels unchanged); Part 7: depth-change panel removed, walk titles |
| `adr/006-depth-change-removal-walk.md` | new | Part 7 decisions D27-D29 |
| `web/book-depth/src/lib/draw.ts` | yes | Part 7: drawTimeSeries walk; drawDepthChange/aggregateBins/formatSigned deleted |
| `web/book-depth/src/style.css` | yes | Part 7: `canvas.chart.change` rule removed |
| `adr/007-export-chart-aspect-size.md` | new | Part 8 decisions D30-D31 (supersedes D23 height) |
| `script/book_audit/frames.py` | new | frame extraction (Part 2 Task 6) |
| `web/book-depth/package.json` (+vite/vue/ts configs) | new | Vue app scaffold |
| `web/book-depth/src/**` | new | synced depth/slippage/delta panels + Part 3 spread/liquidity panels |
| `web/book-depth/public/data/<slug>.json` x11 | new | generated frames (`.gitignore` exception needed: root `*.json`); x5 Part 2 + x6 Part 4 |
| `analytics/book-depth-summary.csv` | new | generated frame summary (90 rows Part 2 → 198 rows Part 4) |
| `data/book/venue=hyperliquid/**/*.parquet` | yes | read-only |

## Key constants

- `GAMMA_BASE_URL = https://gamma-api.polymarket.com`
- `BUCKET_MINUTES = 5`, `MIN_PRE_KO_BUCKETS = 6` (= 30m)
- Expected inventory: 132 tokens, 66 markets, ~22 games

## Zero code

- No live trading, signing, or order calls anywhere in this spec.
- No new tests (`AGENTS.md`); verify via script run + `ruff`/`ty` checklist.

## Results (2026-12-17, checkpoint)

- Tokens/games: 132/132 found on Gamma, 22 games, all KO source=`gameStartTime`.
- Passing tokens: 30/132 (pre-KO buckets 10-29; failing max 5 — no borderline 6-9).
- Kept games (5): `unl-esp-eng-2026-11-15` (29), `unl-den-nor-2026-11-17` (10),
  `unl-pol-swe-2026-11-17` (10), `sea-ata-int-2026-11-22` (12),
  `lal-get-mad-2026-11-22` (15). All 6/6 tokens pass in each kept game.
- Dropped: 17 games (see `analytics/book-pregame-audit-games.csv`).
- Anomalies: none (0 toml kickoff mismatches, 0 token-in-clobTokenIds mismatches).
- STOPPED at checkpoint pending human review (Task 4 blocked).

## Part 2 — Depth animation (added 2026-12-17, human go)

Claim under test: "liquidity dries up once the match starts."

Locked decisions:

| # | Decision | Value |
|---|---|---|
| D7 | Venues compared | Polymarket vs Hyperliquid outcome, same game+slot, one synced scrubber |
| D8 | Games | 5 kept games from checkpoint above |
| D9 | Slippage | Buy $X walking asks AND sell $X walking bids, X in {10,100,500,1000} USDC; insufficient depth flagged with max fillable, never extrapolated |
| D10 | Frames | 5s step, t in [-600s, +600s] rel. KO (241 frames); frame book = last row at/before frame time, never interpolated |
| D11 | Stack | Vue 3 + Vite + TS + Canvas in `web/book-depth/` (Framer Motion is React-only; Vue Transition + single rAF clock); served as static build |
| D12 | Verify | `npm run build` + agent-browser drive-through (selectors, play, scrub KO-1m/KO/KO+5m, screenshots, 0 console errors) |

Depth-change ref = KO frame (t=0). Depth ±5c = sum of level sizes within 5c of frame mid.
`logs/polymarket_exec/` checked: Sept exec-error logs, no depth data — out of scope.

JSON contract per game (`web/book-depth/public/data/<slug>.json`):
`{slug,title,ko_utc,ko_ms,frame_step_s:5,t_min_s:-600,t_max_s:600,outcomes:[home_win,draw,away_win],venues:{polymarket:{assets:{<outcome>:{asset_id,label,frames:[Frame]}}},hyperliquid:{...}}}`

Frame: `{t,ts_ms,mid,best_bid,best_ask,depth5_bid,depth5_ask,bids:[[p,s]..],asks:[[p,s]..],slip:{buy:{"10":{avg,slip,filled,ok}..},sell:{...}}}` — numbers or null; empty book = empty levels, `ok:false`, `filled:0`.

Part 2 results (2026-12-17):

- Coverage gate: 60/60 assets (YES+NO × PM/HL × 5 games) span the window, 0 empty frames.
- HL mapping from toml `[pairs].legs[]` venue+name labels (PM YES ↔ HL YES via cross pairs).
- Pooled median depth5 pre→post and $500 buy slip: PM depth drops 75–93% per game yet
  median $500 slip stays 0.0c; HL depth drops 72–100% and median $500 slip jumps
  0.1c→16–57c. Per-outcome detail: `analytics/book-depth-summary.csv`.
- Slippage panel deviation accepted: panel draws history-to-current-frame series
  (cursor-synced), not only the current frame.
- Verified: `npm run build` OK; agent-browser drive-through (selectors, play toggle,
  scrub KO-1m/KO/KO+5m, game switch) with screenshots, 6 canvases painted;
  `ruff check .` + `ty check` clean.
- STOPPED at Part 2 checkpoint (Task 9): no liquidity conclusion until human review.

## Part 3 — Spread + liquidity≤5¢ over time (added 2026-12-17, human go)

Human request: plot (1) ask−bid spread −600…+600s and (2) liquidity within 5¢ of mid
−600…+600s. Task 9 checkpoint remains open; Part 3 does not draw a liquidity conclusion.

Locked decisions (human choices, 2026-12-17):

| # | Decision | Value |
|---|---|---|
| D13 | Metrics, client-side from existing frame JSON (no `frames.py`/JSON regen) | Spread¢ = `(best_ask − best_bid)·100`; liq≤5¢ bid = Σ bid sizes `price ≥ mid−0.05`, ask = Σ ask sizes `price ≤ mid+0.05` (shares, same units as `depth5_*`) |
| D14 | Layout | Per-venue panels after existing panels: Spread PM\|HL row, Liquidity≤5¢ PM\|HL row (10 canvases total); existing game/outcome selectors + synced scrubber/play; full −600…+600s series drawn with KO line + cursor at current frame (unlike slippage history-to-cursor) |
| D15 | Liquidity lines | Split bid (green) / ask (red) lines per venue, matching depth-map colours; bid+ask+total also in venue readout; `mid=null` → gap (not 0), empty side → 0 |
| D16 | Scale | Spread linear ¢; liquidity linear default + one global log10 toggle (liquidity row only); y-domain = full-series max per venue+outcome, stable during play, max labelled |

Range check (2026-12-17, all 5 games pooled outcomes, from frame JSON): spread PM
max 2–4¢ vs HL max 14–90¢; liquidity/side median PM 100–315k vs HL 1.3–6.4k —
justifies per-venue y-axes and the log toggle (D14/D16).

Part 3 results (2026-12-17):

- Implemented: `spreadCents`/`liquidityWithin5c`/`drawSpread`/`drawLiquidity` in
  `web/book-depth/src/lib/draw.ts`; Spread + Liquidity≤5¢ panels, `liqLog` toggle and
  liq≤5c bid/ask/total readouts in `src/App.vue`. No `frames.py`/JSON change.
- Verified: `npm run build` OK; agent-browser on 4173 — 10/10 canvases painted,
  scrub KO−1m/KO/KO+5m readouts match independent Python from frame JSON
  (e.g. esp-eng home PM −60s liq tot 915.7k; HL +300s spread 17.68c, liq 0/0),
  log toggle checks + redraws (`log10` figcaption). Screenshots:
  `/tmp/opencode/book029-part3-{preKOminus1m,KO,postKOplus5m,postKOlog}.png`.
- `uv run ruff format .` + `ruff check .` + `ty check` + `git diff --check` clean.
- Follow-up (2026-12-17): all panel rows collapsible — per-panel figcaption toggle
  (▾/▸, `aria-expanded`, per venue) plus a Collapse all/Expand all control; expanding
  redraws via the existing `drawAll` watch. No data/JSON change.
- Follow-up (2026-12-17): chart y-axes show 5 tick values (0/25/50/75/100% of domain;
  depth-change ±max, ±max/2, 0) instead of 3; log10 liquidity keeps power-of-10 ticks.
- Follow-up (2026-12-17): span−600…+600s scan (PM only, any-token rollup, per-token
  min/max `timestamp_ms` rel. cached KO; `analytics/book-prepost10m.csv`, 132 rows):
  11/22 games pass, all 6/6 tokens — current 5 plus 6 others: `unl-geo-hun-2026-11-14`
  (first −626s), `ucl-slp-vil-2026-11-25` (−1416s), `ucl-spo-mnu-2026-11-25` (−750s),
  `ucl-psg-rom-2026-11-25` (−749s), `uel-oly-mil1-2026-11-26` (−749s),
  `uel-cel1-bou-2026-11-26` (−746s). Post side never binds (last ≥ +3591s in all 11);
  HL mapping/coverage for the 6 is a separate gate before animation use.
- Task 9 (Part 2 liquidity conclusion) still open — Part 3 draws no conclusion.

## Part 4 — Add all span-pass games + 20×/50× speeds (added 2026-12-17, human go)

Human request: add all 6 other span-pass games (Part 3 scan) to the app; add 20× and
50× playback speeds.

Locked decisions:

| # | Decision | Value |
|---|---|---|
| D17 | Games in app | 5 → 11, appending `unl-geo-hun-2026-11-14`, `ucl-slp-vil-2026-11-25`, `ucl-spo-mnu-2026-11-25`, `ucl-psg-rom-2026-11-25`, `uel-cel1-bou-2026-11-26`, `uel-oly-mil1-2026-11-26` (existing order/default unchanged). HL mapping via existing toml pairs in `script/arb_exec/` (all 36 PM tokens present); pre-check 2026-12-17: 72/72 assets pass coverage gate (PM first −613…−1416s, HL first −615…−1572s) |
| D18 | Pipeline | `KEPT_SLUGS` in `script/book_audit/frames.py` 5→11; regenerate all JSONs (existing 5 must stay byte-identical) + summary CSV (90→198 rows). No contract/schema change |
| D19 | Speeds | `SPEEDS = [0.5, 1, 2, 4, 10, 20, 50]`; tick logic unchanged (reads `speed.value` live each 100ms; 50× = 1 frame/tick) |

Part 4 results (2026-12-17):

- `frames.py` run exit 0: 132/132 assets pass coverage (12/game × 11), 6 new JSONs
  241 frames/asset, 0 empty home frames; existing 5 JSONs byte-identical (md5);
  summary CSV 198 rows.
- Verified: `npm run build` OK (dist data = 11 files); agent-browser — selector lists
  11 games / speeds `[0.5,1,2,4,10,20,50]`; PSG-Roma KO readouts match independent
  Python (PM mid 0.655 spread 1.00c liq tot 1027.7k; HL 0.655 / 0.86c / 8.2k);
  50× from −600 advanced to −485 in 2.3s, 20× to −560 in 2.1s; screenshot
  `/tmp/opencode/book029-part4-psg-rom-KO.png`.
- `ruff format .` + `ruff check .` + `ty check` + `git diff --check` clean.

## Part 5 — Video export button (added 2026-12-17, human go)

Human request: a button that extracts the animation as a shareable video.
Orchestration: supreme orchestrator (spec/ADR, integration, verify, commit/PR);
subagent A = composite lib, subagent B = App wiring (disjoint files, contract below).

| # | Decision | Value |
|---|---|---|
| D20 | Format/scope | Portrait 720×1280 offscreen composite; all 10 panels via `drawImage` of live canvases, letterboxed (aspect preserved); title + KO clock + compact venue readouts on-canvas; summary/footer omitted |
| D21 | Pace | Fixed: all 241 frames stepped at 10fps (~24s realtime encode), independent of speed selector. Live playback paused, prior `tIndex` restored after; Cancel discards |
| D22 | Recorder | `captureStream(10)` + `MediaRecorder`, first supported MIME MP4→WebM (~5Mbps), auto-download `book-depth-<slug>-<outcome>.<ext>`; unsupported → inline error. No deps/server/ffmpeg/getDisplayMedia |

`src/lib/export.ts` contract (subagents must match exactly):

```ts
export const EXPORT_WIDTH = 720;
export const EXPORT_HEIGHT = 1280;
export interface VenueMeta { key: VenueKey; short: string; label: string; lines: [string, string]; }
export interface CompositeMeta {
  title: string; subtitle: string; clock: string; wallClock: string;
  outcomeLabel: string; venues: VenueMeta[];
}
// sources keyed `${venue.key}-depth|slip|change|spread|liq`, panel order as listed
export function drawComposite(canvas: HTMLCanvasElement, sources: Record<string, HTMLCanvasElement | null>, meta: CompositeMeta): void;
export function pickVideoMimeType(): string | null; // first supported: mp4(avc1), mp4, webm(vp9), webm
export function videoExtension(mime: string): string; // 'mp4' | 'webm'
```

Part 5 results (2026-12-17, orchestrator integration):

- Subagents A/B landed per contract; orchestrator fix: export force-expands
  collapsed panels (hidden canvases would draw stale bitmaps), restores after.
- Verified: `npm run build` + `tsc --noEmit` OK; agent-browser on 4173 —
  Cancel path: no blob/download, scrub + collapsed state restored;
  full run: MP4 blob 1,542,629 bytes (`video/mp4;codecs=avc1`), download
  `book-depth-unl-esp-eng-2026-11-15-home_win.mp4`, button re-enabled, no errors.
  Screenshot `/tmp/opencode/book029-part5-exporting.png`.
- `ruff format .` + `ruff check .` + `ty check` + `git diff --check` clean.
- Follow-up (2026-12-17): 1-line calc subtitle under each chart title (spread =
  held-book snapshot ×100¢, not a 5s average; slippage/depth/liquidity definitions)
  plus a global frame note: 5s frame = last book at/before t (hold-last).
- Follow-up (2026-12-17): spread-chart `Hide spread >10c` toggle (default off;
  >10c values excluded as gaps — not clamped — y rescales to new max ≤10c, dotted
  `>10c excluded` strip marks the cut-off region when values were excluded,
  subtitle switches live; readout unchanged. E.g. `ucl-spo-mnu` HL home spike
  47.2c @+540s removed, axis max 47.3c→6.1c).

## Part 6 — Video export 1080p, drop depth-change panel (added 2026-12-17, human go)

Human request: change video extraction in `web/` to remove depth change and
export at 1080p. Scope is the **export composite only** — the web page depth-change
panel, `drawDepthChange`, and all frame JSON stay as-is.

Orchestration: supreme orchestrator (spec/ADR, integration, verify, commit/PR,
never merge); subagent A = `export.ts`, subagent B = `App.vue` bitrate line
(disjoint files, contract below).

| # | Decision | Value |
|---|---|---|
| D23 | Resolution | Portrait `1080×1920` (1.5× D20 `720×1280`, same 9:16 share format; "1080p" = short side 1080). All layout constants/fonts ×1.5 below. Landscape rejected: would break D20 portrait layout for no stated need |
| D24 | Panels in export | `change` removed: 4 panels/venue (depth, slip, spread, liq), 8 total. Page keeps all 10 canvases (D14 unchanged). Freed height redistributes equally via existing `panelHeight` calc |
| D25 | Bitrate | `videoBitsPerSecond` 5_000_000 → 12_000_000 (≈2.25× pixels at same bits/pixel). MIME order, 10fps pace, filename, cancel/restore (D21/D22) unchanged |

`src/lib/export.ts` contract (subagents must match exactly):

```ts
export const EXPORT_WIDTH = 1080;
export const EXPORT_HEIGHT = 1920;
// PANELS (order preserved, 'change' deleted):
// depth 'Depth map', slip 'Slippage (cents)', spread 'Spread (cents)', liq 'Liquidity ≤5c of mid'
// Layout (×1.5 of Part 5): MARGIN=18, COLUMN_GAP=18, COLUMN_WIDTH=513
//   (18+513+18+513+18=1080), HEADER_HEIGHT=96, VENUE_HEADER_HEIGHT=78,
//   PANEL_GAP=12, TITLE_MAX_WIDTH=705
// Fonts/offsets (×1.5, rounded): title bold 30, subtitle 18 @+39, clock bold 27,
//   wallClock 18 @+36, venue head bold 20, venue lines 17 @+27/+51,
//   panel label 17 @y+9, 'no book' 17; panel inner pad 9, label band 33, availW-18, availH-42
// drawComposite signature, letterbox drawImage, pickVideoMimeType, videoExtension unchanged
```

Known limitation carried over (unchanged by Part 6): composite upscales the live
page canvases via `drawImage` (D20), so export sharpness tracks page DPR/size;
true 1080p-native re-render would be a separate part. File size grows ~2.25×
at D25 bitrate for the same ~24s clip.

Part 6 results (2026-12-17, orchestrator integration):

- Subagent A landed per contract (+ panel-label x 8→12, ×1.5); B one-line
  bitrate diff verified. `tsc --noEmit` + `npm run build` OK.
- Verified: agent-browser on 4173 — page still 10/10 canvases incl. depth-change;
  full export run: mid-run `Exporting… 29%` + Cancel, then MP4 blob 2,446,636
  bytes (`video/mp4;codecs=avc1`), button restored, no errors. Probed via
  `<video>` metadata: 1080×1920, duration 27.9s. Frame screenshot
  `/tmp/opencode/book029-part6-export-frame.png`: 4 panels/venue
  (Depth map/Slippage/Spread/Liquidity), no Depth change label, ×1.5 text.
- `ruff format .` + `ruff check .` + `ty check` + `git diff --check` clean.
- Follow-up (2026-12-17): `100×` playback speed added (`SPEEDS` in `src/App.vue`
  50→100 max; tick loop already advances 2 frames/tick at 100×, no logic change).
  Verified: build OK; agent-browser — selector lists 100×, 2.1s play at 100×
  advanced KO→KO+03:30 (210 game-s).

## Part 7 — Remove depth-change chart; spread/liq walk (added 2026-12-17, human go)

Human request: (1) remove depthchange chart, (2) make spread and liquidity
animate similar to slippage, aka a walk.

Orchestration: supreme orchestrator (spec/ADR, integration, verify, commit/PR,
never merge); subagent A = `draw.ts`, subagent B = `App.vue`+`style.css`
(disjoint files, contracts D27-D29).

| # | Decision | Value |
|---|---|---|
| D27 | Depth-change removal | Whole chart deleted from page (Part 6 already removed it from export): figure, canvas, `drawDepthChange`, `aggregateBins`, `formatSigned`, `baselineIndex`/`baselineFrameAt`/`depthDeltaLabel`, `canvas.chart.change` CSS. Page goes 10→8 canvases. Summary table depth5 medians stay (not the chart) |
| D28 | Walk semantics (supersedes D14 full-series draw + D16 full-series y-domain) | `drawTimeSeries` (spread+liq only) draws indices `0…cursor` only, like slippage history-to-cursor. X domain stays fixed −600…+600 (axes/KO grid unchanged, future x-space blank); y-domain from walked values only; cursor dashed line + dots removed (line endpoint is at cursor). Spread `>10c` strip counts walked exclusions only |
| D29 | Unchanged | Signatures `drawSpread(canvas,frames,upto,cap)` / `drawLiquidity(canvas,frames,upto,log)`, readouts (current frame), `>10c` toggle, log toggle, export 1080p composite (inherits walk for free) |

Part 7 results (2026-12-17, orchestrator integration):

- Subagents A/B landed per contract; diffs reviewed. `tsc --noEmit` + build OK.
- Verified: agent-browser on 4173 — page 8/8 canvases, no depth-change
  text/aria; pixel probe at KO−1m: PM spread/liq colored pixels right of
  cursor = 0 (left 233/635/820), at KO+10:00 right side populated
  (1989/668/1081). Screenshots `/tmp/opencode/book029-part7-{spread-walk-ko1m,export-frame}.png`
  (export frame KO−08:35: spread/liq/slippage all short walks from left).
- Export run: MP4 blob 2,055,683 bytes (`video/mp4;codecs=avc1`), probed
  1080×1920, button restored, no errors.
- `ruff format .` + `ruff check .` + `ty check` + `git diff --check` clean.

## Part 8 — Export matches chart width/height (added 2026-12-17, human go)

Human request: make the export match exact width/height of charts, overriding
the 1080×1920 sizing. All page charts share one aspect (`width:100%` ×
`height:180px`, equal 2-column grid), so the composite height is derivable
exactly; fixed 1920 letterboxed them into tall empty bands.

| # | Decision | Value |
|---|---|---|
| D30 | Export size | Width stays `1080` (`EXPORT_WIDTH`, D23); `EXPORT_HEIGHT` deleted. New `exportSize(source: HTMLCanvasElement \| null): {width,height}` in `export.ts`: chart area per panel = `COLUMN_WIDTH−12` wide × `ceil(w × source.height/source.width)` tall (exact source aspect, fallback 180/600 if source empty); height = panelsTop + 4×(chartH+34 label band) + gaps + margin, rounded up to even (h264). `drawComposite` no longer resizes the canvas — caller sizes it; layout uses `canvas.width/height` |
| D31 | Wiring | `App.vue` export: `size = exportSize(canvasEls['polymarket-depth'] ?? null)`, set composite w/h before `captureStream`. Panels, pace, bitrate (12Mbps D25), filename unchanged. Fewer pixels (~1080×~1010 typical) → smaller files, same recorder settings |
| D32 | Padding + readability (human follow-up) | Composite chrome tightened: `MARGIN 18→12`, `COLUMN_GAP 18→12` (`COLUMN_WIDTH 513→522`), `HEADER_HEIGHT 96→84`, `VENUE_HEADER_HEIGHT 78→72`, `PANEL_GAP 12→8`, panel side pad `9→6`/label `x+12→x+8, y+9→y+6`, label band `33→28` + bottom pad `6` (34 total). Chart numbers: `draw.ts` `FONT 11→13px`, `FONT_SMALL 10→12px`; y-gutter `x0` depth/time-series `52→60`, slippage `46→54` so bigger tick labels don't clip. Fonts in composite header unchanged |

Part 8 results (2026-12-17, orchestrator):

- Implemented D30-D32 in `export.ts`/`App.vue`/`draw.ts`. `tsc --noEmit` + build OK.
- Verified: agent-browser on 4173 — all 8 charts `590×180` (aspect 0.3051),
  page axis numbers larger, no clipping (screenshots
  `/tmp/opencode/book029-part8-{depth,spread}-fonts.png`). Export run: MP4
  blob 2,134,159 bytes (`video/mp4;codecs=avc1`), probed **1080×964** =
  formula height, button restored, no errors. Frame screenshot
  `/tmp/opencode/book029-part8-export-frame.png`: charts fill panel width/
  height, no letterbox bands, tight chrome.
- `ruff format .` + `ruff check .` + `ty check` + `git diff --check` clean.

## Verification commands (offline-equivalent after Gamma cache)

```bash
uv run python -m script.book_audit --help
uv run python -m script.book_audit --offline --cache-dir /tmp/opencode/book_start_audit/gamma_raw
uv run ruff check script/book_audit spec
uv run ty check
git diff --check
```
