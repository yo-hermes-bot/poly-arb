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
| `script/book_audit/frames.py` | new | frame extraction (Part 2 Task 6) |
| `web/book-depth/package.json` (+vite/vue/ts configs) | new | Vue app scaffold |
| `web/book-depth/src/**` | new | synced depth/slippage/delta panels |
| `web/book-depth/public/data/<slug>.json` x5 | new | generated frames (`.gitignore` exception needed: root `*.json`) |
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

## Verification commands (offline-equivalent after Gamma cache)

```bash
uv run python -m script.book_audit --help
uv run python -m script.book_audit --offline --cache-dir /tmp/opencode/book_start_audit/gamma_raw
uv run ruff check script/book_audit spec
uv run ty check
git diff --check
```
