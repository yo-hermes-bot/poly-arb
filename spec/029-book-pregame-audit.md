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
| 4 | Post-checkpoint downstream use of kept games | Blocked on human review of Task 3 | — |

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

## Verification commands (offline-equivalent after Gamma cache)

```bash
uv run python -m script.book_audit --help
uv run python -m script.book_audit --offline --cache-dir /tmp/opencode/book_start_audit/gamma_raw
uv run ruff check script/book_audit spec
uv run ty check
git diff --check
```
