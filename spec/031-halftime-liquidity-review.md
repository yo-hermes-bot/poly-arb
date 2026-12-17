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

- Extending the `web/book-depth/` animation window beyond KO±10m (separate
  part if this review warrants it).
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
| 1 | Coverage probe for KO+40..+80m, 11 games x PM/HL YES (subagent) | Per game/venue min/max rel. KO + bin row counts; exceptions list; decides usable subset | — |
| 2 | `script/book_audit/halftime.py`: 5s held-last frames KO+0..KO+105m (as far as coverage allows), per-asset 5-min bin medians -> `analytics/halftime-liquidity.csv` (subagent) | Script runs offline exit 0; CSV rows per asset/bin; spot-check one asset/bin vs direct parquet query | — |
| 3 | Verdict tables + spec/ADR write-up (orchestrator) | Pooled 5-min profile per venue, W_pre/W_ht/W_post medians, per-game directions, verdict per D5 stated plainly | — |
| 4 | Verify: ruff/ty checklist + independent spot-check (orchestrator) | Checklist clean; one bin median reproduced by an independent one-off query | — |

## Touched files (verified against working tree)

| Path | Exists? | Change |
|---|---|---|
| `spec/031-halftime-liquidity-review.md` | new | this spec |
| `adr/010-halftime-liquidity-review.md` | new | decision record (D1-D7) |
| `script/book_audit/halftime.py` | new | offline halftime liquidity analysis (reuses `frames.py` mapping/book-loading helpers) |
| `analytics/halftime-liquidity.csv` | new | generated per-asset/per-bin medians + coverage flags |
| `script/book_audit/frames.py` | yes | read-only reuse (no edit planned); only if a helper must be exported |
| `data/book/venue=*/**/*.parquet` | yes | read-only, never modified |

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

## Results (filled at Task 3)

TBD.

## Verification commands (offline)

```bash
uv run python -m script.book_audit.halftime --help
uv run python -m script.book_audit.halftime
uv run ruff check script/book_audit spec
uv run ty check
git diff --check
```
