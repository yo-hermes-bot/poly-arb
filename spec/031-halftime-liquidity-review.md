# spec: 031 — Halftime liquidity review — what we doing

Base branch: `spec/030-book-depth-ui-refresh` (tip `a8bcae9` at branch-off)

Overrides per `.opencode/commands/supreme_orchestrator.md`: orchestrator
branch/commit/PR, subagents per task, no merge to main. PR base =
`spec/030-book-depth-ui-refresh`, never `main`.

## Overall task

- Claim under review (human, 2026-12-17): liquidity returns during the end
  of the first half / half-time and disappears after the second half starts.
- No exact half-time timestamp exists in our data, so the review window is
  `KO+40m .. KO+80m` (KO = Gamma `gameStartTime`), intended to cover the
  last ~5 min of the first half, first-half stoppage, the ~15 min break,
  and the second-half restart.
- Deliverable: reproducible offline analysis over `data/book/` + written
  verdict (supported / partial / not supported) per venue, with the pooled
  5-min liquidity profile and per-game breakdown as evidence. No data is
  moved, deleted, or filtered in place.

## Adjacent tasks (out of scope here)

- Extending the `web/book-depth/` animation window beyond KO±10m — moved
  into Part 2 below (human go, 2026-12-17).
- Joining goal/score events or exact HT kickoff timestamps (not in `data/`).
- Any trading or execution change based on the verdict.

## Decisions locked (human, 2026-12-17)

| # | Decision | Value |
|---|---|---|
| D1 | Review window | `KO+40m .. KO+80m` as the half-time proxy (no exact HT timestamp available) |
| D2 | Games/assets | The 11 kept games of spec 029 (`frames.py KEPT_SLUGS`), YES assets per outcome x venue (66 assets). Headline verdict uses the 9 games fully covering 40..80m on both venues; `sea-ata-int-2026-11-22` (data ends KO+74.7m) and `lal-get-mad-2026-11-22` (ends KO+59.7m) appear in the profile flagged `covered=false` only |
| D3 | Liquidity metric | `depth5_total = depth5_bid + depth5_ask` (shares within 5c of mid, same definition as `frames.py`/`web/book-depth`), median over 5s held-last frames; spread¢ median as secondary metric |
| D4 | Baselines | Pre: `KO+5m..KO+35m` (first-half in-play, skipping KO chaos); Post: `KO+85m..` up to coverage limit (second-half in-play, well after restart) |
| D5 | Verdict rule (pre-registered) | Per venue, pooled: SUPPORTED if median depth5 in `W_ht` (40..80) > both `W_pre` and `W_post`; PARTIAL if > exactly one baseline; NOT SUPPORTED if > neither. Per-game direction reported alongside; pooled medians are medians of per-asset bin medians (equal weight per asset) |
| D6 | Coverage gate | Asset enters the pooled profile only for bins it actually covers (first book <= bin start after hold-last seeding, last book >= bin end); per-asset coverage of the 40..80 window is reported, exclusions listed, never silently interpolated across gaps > 5 min |
| D7 | Transactions | None. Read-only parquet scans only. |

## TODO

| # | Task | Reviewer criterion | Commit |
|---|---|---|---|
| 1 | Coverage probe for KO+40..+80m, 11 games x PM/HL YES (subagent) | Per game/venue min/max rel. KO + bin row counts; exceptions list; decides usable subset | `0edc112` |
| 2 | `script/book_audit/halftime.py`: 5s held-last frames KO+0..KO+105m (as far as coverage allows), per-asset 5-min bin medians -> `analytics/halftime-liquidity.csv` (subagent) | Script runs offline exit 0; CSV rows per asset/bin; spot-check one asset/bin vs direct parquet query | `f75bf87` |
| 3 | Verdict tables + spec/ADR write-up (orchestrator) | Pooled 5-min profile per venue, W_pre/W_ht/W_post medians, per-game directions, verdict per D5 stated plainly | `f75bf87` |
| 4 | Verify: ruff/ty checklist + independent spot-check (orchestrator) | Checklist clean; one bin median reproduced by an independent one-off query | `f75bf87` |
| 5 | HT frame extraction `script/book_audit/htframes.py` -> `ht-<slug>.json` x9 (subagent A) | 201 frames/asset (30s step, t=0..6000s), coverage gate pass 9/9 games, kickoff JSONs byte-identical | `e8a58f4` |
| 6 | App halftime mode: toggle, HT shading, mode-aware summary/phase (subagent B) | `src/App.vue` + `src/lib/draw.ts`; `tsc --noEmit` + build clean; kickoff mode unchanged | `e8a58f4` |
| 7 | Verify: build + agent-browser drive-through (orchestrator) | HT mode loads, scrub +40/+55/+80m readouts match JSON, band visible, kickoff mode intact, 0 console errors | `e8a58f4` |
| 8 | Export in HT mode (orchestrator) | MP4 blob >0, filename has `-ht-`, button restored | `e8a58f4` |

## Touched files (verified against working tree)

| Path | Exists? | Change |
|---|---|---|
| `spec/031-halftime-liquidity-review.md` | new | this spec |
| `adr/010-halftime-liquidity-review.md` | new | decision record (D1-D7) |
| `script/book_audit/halftime.py` | new | offline halftime liquidity analysis (reuses `frames.py` mapping/book-loading helpers) |
| `analytics/halftime-liquidity.csv` | new | generated per-asset/per-bin medians + coverage flags |
| `script/book_audit/frames.py` | yes | read-only reuse (no edit planned); only if a helper must be exported |
| `data/book/venue=*/**/*.parquet` | yes | read-only, never modified |
| `script/book_audit/htframes.py` | new | Part 2: HT frame extraction (30s step, KO..+100m, 9 games) |
| `web/book-depth/public/data/ht-<slug>.json` x9 | new | Part 2: generated HT frames (same `GameData` contract) |
| `web/book-depth/src/App.vue` | yes | Part 2: kickoff/halftime mode toggle, mode-aware summary + phase |
| `web/book-depth/src/lib/draw.ts` | yes | Part 2: optional HT band shading + wide-span x ticks |

## Key constants

- `HT_LO_MIN = 40`, `HT_HI_MIN = 80` (review window, rel. KO minutes)
- `BIN_MINUTES = 5`, `FRAME_STEP_S = 5` (held-last, same as spec 029 frames)
- `PRE_WINDOW = (5, 35)`, `POST_WINDOW = (85, 105)` minutes rel. KO (post truncated at coverage)
- `DEPTH_BAND = 0.05` (inherited from `frames.py`)

## Zero code

- No live trading, signing, or order calls anywhere in this spec.
- No new tests (`AGENTS.md`); verify via script run + `ruff`/`ty` checklist.

## Coverage probe (Task 1, 2026-12-17, subagent)

- 132 assets checked (11 games x 2 venues x 3 outcomes x YES/NO), timestamps
  scanned KO-60m..KO+120m. HL asset dirs are literal `asset_id=#323400`.
- Full KO+40..+80m coverage, both venues, all outcomes: **9/11 games** —
  `unl-esp-eng-2026-11-15`, `unl-den-nor-2026-11-17`, `unl-pol-swe-2026-11-17`,
  `unl-geo-hun-2026-11-14`, `ucl-slp-vil-2026-11-25`, `ucl-spo-mnu-2026-11-25`,
  `ucl-psg-rom-2026-11-25`, `uel-cel1-bou-2026-11-26`, `uel-oly-mil1-2026-11-26`.
- Exceptions (both venues, all outcomes, YES and NO alike):
  - `sea-ata-int-2026-11-22`: last row KO+74.7m (bins >=80m empty).
  - `lal-get-mad-2026-11-22`: last row KO+59.7m (bins >=60m empty).
  - Both end at the same wall-clock ~2026-11-22T20:59:44-52Z despite KOs
    15 min apart — looks like a recorder cutoff at 21:00Z that night.
- No start/gap problems: every asset's first in-window row <= KO+40.2m; max
  consecutive-row gap inside 40..80m <= 63s everywhere data exists.
- Density context (rows/min/asset, 40-80m vs 0-10m): PM comparable or higher
  in-window in the 9 games (1008-2002 vs 1088-1719); HL 13.7-32.4 vs
  11.2-29.2. Row counts dip sharply in the KO+50..60m bin in several games
  (e.g. `ucl-slp-vil` PM 5101 rows/10m pooled vs 66990 in 40-45m) — consistent
  with the break itself; depth medians remain the liquidity metric.
- NO assets mirror YES timestamps almost exactly (HL identical 66/66 pairs);
  no extra coverage there.

## Results (2026-12-17, orchestrator)

PR: https://github.com/yo-hermes-bot/poly-arb/pull/20 (base `spec/030-book-depth-ui-refresh`, not merged)

Headline set: 9 full-coverage games x 3 outcomes = 27 YES assets/venue.
`analytics/halftime-liquidity.csv`: 1386 rows (66 assets x 21 bins);
`covered=false` only for the ata-int/get-mad tails and bin 100-105 of
`ucl-psg-rom`/`ucl-spo-mnu` (last rows KO+102.3m).

Pooled window medians of `depth5_total` (per-asset window median, then
pooled median across assets; D5):

| Venue | W_pre 5-35m | W_ht 40-80m | W_post 85-105m | HT vs pre | HT vs post | Verdict |
|---|---|---|---|---|---|---|
| Polymarket | 90,400 | 144,646 | 74,521 | +60% | +94% | **SUPPORTED** |
| Hyperliquid | 773 | 1,570 | 757 | +103% | +107% | **SUPPORTED** |

Sensitivity W_post = 85-100m (drops the censored bin 100-105): PM 76,834,
HL 674 — verdict unchanged. HL spread corroborates: 3.24c pre / 2.55c HT /
3.23c post (narrows at HT); PM spread pinned at the 1.00c tick floor in
all windows.

Pooled 5-min profile (median `depth5_total` across the 27 assets/venue):

| Bin (KO+min) | PM | HL | | Bin | PM | HL |
|---|---|---|---|---|---|---|
| 0 | 80,439 | 1,768 | | 55 | 158,631 | 1,801 |
| 5 | 103,705 | 774 | | 60 | 145,712 | 2,156 |
| 10 | 97,337 | 726 | | 65 | 98,570 | 829 |
| 15 | 85,134 | 984 | | 70 | 121,646 | 872 |
| 20 | 87,171 | 789 | | 75 | 97,680 | 750 |
| 25 | 78,836 | 679 | | 80 | 95,615 | 1,226 |
| 30 | 95,416 | 760 | | 85 | 76,834 | 644 |
| 35 | 109,376 | 1,181 | | 90 | 81,398 | 894 |
| 40 | 113,796 | 1,260 | | 95 | 71,865 | 421 |
| 45 | 100,371 | 1,329 | | 100 | 72,209 | 0 |
| 50 | 154,319 | 1,781 | | | | |

- Peak sits in bins 50-60 on both venues (the break), with elevation
  already visible at 35-45 (late first half) and a sharp drop at bin 65
  (PM 145.7k→98.6k; HL 2,156→829) — i.e. liquidity is gone once the
  second half is under way. PM bin 70 rebounds (121.6k) while HL stays
  low; pooled-median quirk, does not affect the window verdict.
- Per-game depth5 direction: PM ht>pre and ht>post in 8/9 games
  (exception `ucl-slp-vil-2026-11-25`); HL ht>post in 9/9, ht>pre in 6/9
  (exceptions `ucl-slp-vil`, `uel-oly-mil1`, `unl-geo-hun` — high W_pre).
- HL bin 100-105 pooled depth5 = 0 (spread 26.8c): HL books effectively
  dead late in several games; only 21/27 assets covered there.
- Spot-check (Task 4): `unl-esp-eng` PM home bin 40-45 median depth5 —
  CSV 136457.085 vs independent recompute via `frames._load_books` path
  136457.09. Match.
- Run note: first implementation materializing all `_BookRow`s per asset
  was SIGKILLed (exit 137, OOM on ~164k PM rows/asset); `halftime.py`
  now loads timestamps first and fetches only the <=1261 held-last rows
  per asset (`is_in` filter). Same frames semantics, ~50s total run.

## Part 2 — Halftime mode in web/book-depth (added 2026-12-17, human go)

Human request: add the halftime window to `web/book-depth/` the same way as
the kickoff window — scrub/play through the match half-time spell with the
same panels, HT band (KO+40..80m) highlighted.

| # | Decision | Value |
|---|---|---|
| D8 | Dataset | Separate `ht-<slug>.json` per game, same `GameData` contract; 30s step, t = 0..6000s (KO..+100m), 201 frames/asset, YES assets only. Kickoff JSONs untouched (byte-identical) |
| D9 | Games in HT mode | The 9 full-coverage games (Part 1 headline set); `sea-ata-int` (ends +74.7m) and `lal-get-mad` (ends +59.7m) excluded from HT mode selector |
| D10 | Extraction | New `script/book_audit/htframes.py` reusing `frames.py` mapping/`_compute` + `halftime.py` two-pass loading (timestamps first, held-last rows only). Coverage gate per YES asset: first row <= KO, last row >= KO+6000s-60s; game skipped + warned if any asset fails |
| D11 | App mode | Toggle Kickoff/Halftime; Halftime loads `ht-<slug>.json`, default index 80 (t=+40m), HT band 2400-4800s shaded on slippage/spread/liquidity time panels, wide-span x ticks (quartiles, ±MM:SS), mode-aware summary windows (pre 300-2100s, post 5100-6000s) and phase label (1st half / Half-time window / 2nd half). Kickoff mode behavior unchanged |
| D12 | Export | Unchanged mechanics; HT-mode filename gains `-ht-` segment |

Part 2 results (2026-12-17, orchestrator):

- Subagent A: `script/book_audit/htframes.py` extracted 9 `ht-<slug>.json`
  (201 frames/asset, t=0..6000 step 30s, 0 null-ts frames, ~1.5MB each);
  coverage gate 9/9 pass; kickoff JSONs md5-identical to pre-task baseline.
  Orchestrator spot-check: esp-eng PM home frame t=3300 JSON vs independent
  `frames._load_books` recompute — MATCH (ts 1794775199599, depth5 176,673.86).
- Subagent B: `App.vue` mode toggle + mode-aware summary/phase/export-name;
  `draw.ts` optional HT band shade + wide-span quartile ticks; kickoff
  rendering unchanged by construction (span<=1800 path identical).
  `tsc --noEmit` + `npm run build` clean.
- Verified agent-browser on 4173: HT mode loads `ht-unl-esp-eng-2026-11-15.json`,
  selector drops ata-int/get-mad (9 games), slider 0..6000 step 30 default
  +40:00; scrub +55:00 readout PM mid 0.175 / liq≤5c 176.7k (82.4k+94.3k)
  matches JSON frame; 8/8 canvases painted, HT band pixels present;
  screenshot `/tmp/opencode/ht031-mode.png` (band 40-80 labelled HT on
  slip/spread/liq, phase 'Half-time window').
- Kickoff regression: back-toggle restores slider -600..600 at KO+00:00,
  11 games, pre/post headings, summary values unchanged.
- HT export: MP4 downloaded `book-depth-unl-esp-eng-2026-11-15-ht-home_win.mp4`
  (4,222,204 bytes), button restored, scrub position restored to +40:00.
- `ruff format`/`check` on htframes.py + `ty check` + `git diff --check` clean.

## Verification commands (offline)
```bash
uv run python -m script.book_audit.halftime --help
uv run python -m script.book_audit.halftime
uv run ruff check script/book_audit spec
uv run ty check
git diff --check
```
