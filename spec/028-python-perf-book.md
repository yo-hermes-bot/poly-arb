# spec: 028 — Python performance pass (Rust Performance Book, adapted) — what we doing

Base branch: `main`

Overrides per `.opencode/commands/supreme_orchestrator.md` and
`.opencode/commands/perf_book.md`: branch/commit/PR by orchestrator, one task
per fresh subagent (`meta/muse-ember-1.1:free`), no merge to main.

## Overall task

Apply the Rust Performance Book (https://nnethercote.github.io/perf-book,
fetched in full) to this Python repo, chapter by chapter, measured.
Python has no `cargo`/binary/LTO, so each chapter maps to its Python
analogue below. Deliverable: a repeatable bench harness, bench-gated
micro-optimisations on the hot paths only, and `docs/PERF.md` with
baseline-vs-final numbers and honest skips.

Honest framing: per-event CPU here is microseconds against venue/network
latency of milliseconds. Expected wins are small (loop utilisation, tail
latency), not throughput miracles. Every change is adopted only if the
harness shows it; otherwise it is recorded as a measured no-change.

### Chapter map (Rust → Python)

| Book chapter | Python analogue | Section |
|---|---|---|
| Benchmarking | `timeit` harness, best-of-N, JSON output | Task 1 |
| Build Configuration | `uv`/interpreter flags (`-O`, hash seed), wheel build; no LTO/allocators in Python | Decisions in Task 8 |
| Linting | `ruff` `PERF` rules (= `clippy::perf`) | Task 7 |
| Profiling | stdlib `cProfile`; no new deps (py-spy skipped) | Task 1 `--profile` |
| Inlining | Call overhead: hoist repeated calls, lazy f-strings, avoid lambda keys | Tasks 2, 3, 6 |
| Hashing | `dict` keys: `Decimal` hash ≈232 ns vs `int` ≈14 ns (measured) | Task 2 note; int-key rewrite rejected unless Task 1 counts justify (Task 8 decision) |
| Heap Allocations | Per-event list/struct/`Decimal` churn in book publish, feed stamp, parquet append | Tasks 2, 3, 5 |
| Type Sizes | `msgspec.Struct` already slotted (48 B `BookLevel`); plain-class `__slots__` measured worse (64 B vs 48 B) — no change | Task 8 decision |
| Iterators | Generator/list-comp choices, sort keys, double passes over `price_changes` | Tasks 2, 3, 6 |
| Bounds Checks | Guard clauses (`book.asks[0]` already guarded); no Rust-style analogue | No task |
| I/O | Parquet sink routing on the event loop; feed decode re-parses | Tasks 3, 4 |
| Logging | `loguru` lazy-ish; disabled traces are comments; one unconditional f-string found | Task 3 |
| Machine Code | Already C-accelerated where it counts (`msgspec`, polars, pyarrow); no Cython/numba | No task |
| Parallelism | Single-loop asyncio; parquet frame/write already `asyncio.to_thread`. Moving book maintenance off-loop is an architecture change, out of scope | Task 8 decision |
| Compile Times | Import time: `script.arb_exec --validate` 0.53 s (`eth_account` cum. 194 ms), ingest `--help` 0.20 s (polars cum. 41 ms). Startup-only for long-running services; lazy imports recorded, not done | Task 8 decision |

## Baseline (measured 2026-12-11, this host, CPython 3.12.16, best-of-5 `timeit`)

Ad-hoc probes only (no repo files changed). Real recorded book depth:
mean ≈7 levels/side, max 10 in sampled `data/book/**` parts — harness
default depth is 8, stress 20.

| Section | ns/op | Notes |
|---|---|---|
| HL book delta+publish (upsert-only) | L5 2,401 · L20 5,161 · L100 19,940 | `OutcomeBookService.handle_event` |
| HL book snapshot+publish | L5 3,076 · L20 7,185 · L100 29,505 | incl. `_side_drift` diff when primed |
| HL book delta-with-removals | ≈1,100/delta est. over snapshot | batch-of-10 incl. re-prime; harness must measure cleanly |
| PM book price_change+publish | L7 1-change 3,324 · 10-change 5,874 · L20 1-change 5,945 | timestamp re-parsed per change + per publish |
| HL feed `_handle` compressed | 5,882 | captured production blob (spec 024) |
| HL feed `_handle` plain delta | 3,407 | |
| PM feed `_handle` | single 3,184 · array 3,475 · book 3,415 | double decode per item (`_EventTag` then full) |
| `EventBus.publish(Book)` → 3 queues | 532 | linear scan `type(event) in types` per queue |
| `ArbDetectService._evaluate` 3-leg no-fire | 1,135 | builds `legs`+`sizes` lists every evaluation |
| Parquet `RowBuffer.append(Book)` | L20 31,484 | on event loop in `ParquetSink._drain`; `_scale` ≈220 ns × 80 decimals/book |
| Parquet `RowBuffer.frame()` @100 rows | 3,386,000 | runs in `asyncio.to_thread` at runtime — not loop-blocking |
| `ParquetSink._route` (200 partitions) | 19,947 | incl. append; stale-bucket scan is O(partitions) per event |
| `_bucket_label` | 1,440 (cached variant 82) | `datetime.fromtimestamp`+`strftime` per event |
| `_stamp_ms` | 70 | fine |
| `grid.quantize_buy/sell` | 453 / 316 | cold (per order, network-bound) — no task |
| `sorted(d.items(), key=lambda)` L20 | 877 vs no-key 655 | −25% sort cost; dict keys unique ⇒ tuple compare never reaches size |
| `dict[Decimal]` get/set | 244/331 vs `dict[int]` 16/45 | Decimal hash 232 ns vs int 14 ns |

- Build analog: wheel 221,841 bytes, `uv build --wheel` 0.46 s; import
  walls above. `.venv` 607.7 MB is dependencies, not shipped.
- Lint analog: `uv run ruff check . --select PERF` → 3 hits, all cold
  (`script/arb_config/render.py:176`, `script/info/status/__main__.py:76`,
  `src/strategies/arb_exec/service.py:704`). Default `ruff check .`: pass.
- `uv run ty check`: pass.
- Tests baseline (must not worsen; known-stale reds per AGENTS.md):
  - `uv run python -m unittest tests.test_arb_exec.L2FeedTests tests.test_arb_exec.OutcomeBookTests`
    → 5 run, OK.
  - `uv run python -m unittest tests.test_arb_config tests.test_polymarket_execution tests.test_hyperliquid_execution`
    → 115 run, 2 errors (pre-existing `ParseSpotPositionsTests` HYPE).
  - `uv run python -m unittest tests.test_arb_exec`
    → 114 run, 8 failures + 79 errors (pre-existing `pair 3 target must be exactly 1` fixture).
- cProfile over the probe workload: parquet `columns.append` dominates
  (`_DecimalBuffer.append`→`_scale`→`quantize`/`scaleb`), then HL book
  `_publish`/`_snapshot` (`sorted`). Feed decode is msgspec-C-bound.

## Audit findings → task

| # | Finding | Chapter | File |
|---|---|---|---|
| F1 | No bench harness exists | Benchmarking/Profiling | new `script/perf/__main__.py` |
| F2 | `_snapshot` sorts with `key=lambda item: item[0]` (lambda per item); crossed-check `max/min` scan then publish re-sorts | Iterators/Heap | `src/venues/hyperliquid/book.py`, `src/venues/polymarket/book.py` |
| F3 | PM `_apply_price_change` re-parses `event.timestamp` per change; `_publish` parses again | Inlining/Iterators | `src/venues/polymarket/book.py:184,279` |
| F4 | PM feed decodes each item twice (`_EventTag`, then full `WireEvent`) | Heap/I/O | `src/venues/polymarket/feed.py:261-276` |
| F5 | PM `_log_event` builds `stamp` f-string per event; used only on rare tick-size warning | Logging | `src/venues/polymarket/feed.py:280` |
| F6 | Sink `_bucket_label` does `fromtimestamp`+`strftime` per event (1,440 ns) | I/O | `src/sinks/parquet/service.py:92` |
| F7 | Sink `_route` scans all buffers for stale buckets per event, O(partitions) | I/O/Iterators | `src/sinks/parquet/service.py:277` |
| F8 | `_scale` = `quantize`+`scaleb`+`int` per decimal (220 ns); truncating fast path is NOT rounding-equivalent | Heap/Type Sizes | `src/sinks/parquet/columns.py:53` |
| F9 | `ArbDetect._evaluate` allocates `legs`+`sizes` lists and divides per leg even when pair cannot fire | Iterators/Heap | `src/strategies/arb/service.py:61` |
| F10 | `EventBus.publish` linear-scans every queue's type-set per event | Hashing | `src/core/bus.py:27` |
| F11 | Ruff `PERF` not enabled; 3 cold PERF401 hits | Linting | `pyproject.toml` + 3 files |

Inspected, deliberately no change (recorded in Task 8): HL feed
`_log_event` empty-call-per-event (intentional hook, spec 024 lineage);
PM `handle_event` pre-scan set (cheap, semantics anchor); HL removal
`set(indices)` (dedup required for index semantics); execution-path
quantize (network-bound); `-O`/`PYTHONHASHSEED`/slots/free-threaded
build flags; lazy imports; off-loop book maintenance.

## Adjacent tasks (out of scope)

- Any behaviour, wire, config, parquet-schema or API change.
- New dependencies (no py-spy, sortedcontainers, Cython, orjson).
- New test files (AGENTS.md). Harness is `script/perf/`, not a test.
- Editing `AGENTS.md`.
- Fixing pre-existing red tests (`pair 3` fixture, `ParseSpotPositions`).

## Touched files

| Path | State | Task |
|---|---|---|
| `script/perf/__main__.py` | new | 1 |
| `src/venues/hyperliquid/book.py` | exists | 2 |
| `src/venues/polymarket/book.py` | exists | 2 |
| `src/venues/polymarket/feed.py` | exists | 3 |
| `src/sinks/parquet/service.py` | exists | 4 |
| `src/sinks/parquet/columns.py` | exists | 5 |
| `src/strategies/arb/service.py` | exists | 6 |
| `src/core/bus.py` | exists | 6 |
| `pyproject.toml` | exists | 7 |
| `script/arb_config/render.py` | exists | 7 |
| `script/info/status/__main__.py` | exists | 7 |
| `src/strategies/arb_exec/service.py` | exists | 7 (PERF401 line only) |
| `docs/PERF.md` | new | 8 |
| `spec/028-python-perf-book.md` | new (this file) | all (hash back-fill) |

## Zero code

No production code in this spec. Pseudo-code in each task is shape only;
the subagent writes the real code and the orchestrator reviews the diff.

## Key constants

| Name | Value | Where |
|---|---|---|
| Harness default book depth | 8 levels/side (real mean ≈7) | Task 1 |
| Harness stress depth | 20 levels/side | Task 1 |
| Regression gate | >10% median-of-3-runs on any section → stop/revert that piece | all tasks |
| Adoption gates | Task 3 ≥15%, Task 4 ≥30% `_route`, Task 5 ≥20% append, Task 6 ≥15%/≥20% | Tasks 3–6 |
| Health log interval | 60,000 ms (unchanged) | existing |
| Decimal storage | `Decimal(18, 6)`, scale 1,000,000 (unchanged) | `columns.py:17` |

Global rules for every task: offline only (no network/secrets/venue);
`uv run ruff format <touched>`, `uv run ruff check <touched>`,
`uv run ty check`, `git diff --check` clean (repo-wide checklist once at
Task 8); test-count parity with baseline above; no new test files.

## TODO

| # | Task | Human reviewer criterion | Commit |
|---|---|---|---|
| 1 | **Bench harness.** New `script/perf/__main__.py`: stdlib `timeit` best-of-5 sections `hl_book_delta`, `hl_book_snapshot`, `hl_book_removal`, `pm_book_snapshot`, `pm_book_price_change_1`, `pm_book_price_change_10`, `hl_feed_compressed`, `hl_feed_plain`, `pm_feed_price_change`, `pm_feed_array`, `pm_feed_book`, `bus_publish_3`, `bus_publish_6`, `arb_evaluate`, `parquet_append`, `parquet_frame`, `sink_route`, `bucket_label`, `grid_quantize`. Depth-8 default fixtures; idempotent upserts (never drain a book inside a timed loop — rebuild per batch); captured HL compressed blob embedded as literal. Table to stdout, `--json PATH`, `--repeat N`, `--section NAME`, `--profile` (cProfile top-30 over a mixed loop). Pseudo: `for section: best=min(timeit.repeat(stmt, number=calibrated, repeat=5))`. Record its baseline output in the task report (numbers feed Task 8). | Offline: `uv run python -m script.perf` (<60 s, exit 0, all sections >0 ns/op); `uv run python -m script.perf --json /tmp/opencode/perf42.json --section bus_publish_3` writes JSON; `--profile` prints top-30. Baseline numbers within 2× of the spec baseline table (same host) or discrepancy explained. Ruff/ty clean on the new file. | 55392a0 |
| 2 | **Book publish: sort once, no lambda key, parse timestamp once.** HL+PM `book.py`: (a) `_snapshot` uses `sorted(levels.items(), reverse=…)` (keys unique ⇒ size never compared); (b) build sorted side lists once in the finish/publish path and derive the crossed check from their heads — no separate `max/min` scan, no second sort (pseudo: `bids=_snapshot(...); asks=_snapshot(...); if bids and asks and bids[0].price>asks[0].price: crossed-clear else publish(bids,asks)`); (c) PM: parse `event.timestamp`→ms once per event, thread it through `_apply_price_change`/`_publish` instead of per-change + per-publish parses. Output `Book` values byte-identical. | Offline: `tests.test_arb_exec.L2FeedTests`+`OutcomeBookTests` OK (5); full `tests.test_arb_exec` counts unchanged (114, 8F+79E); harness `hl_book_*`/`pm_book_*` sections: no section regresses >10% median-of-3 vs Task 1 baseline. Diff touches only the two book files. | e42cac4 |
| 3 | **PM feed decode trial + lazy log stamp.** In `pm_feed_*` harness terms try single-decode-first: decode `WireEvent` union directly; on `DecodeError` fall back to tag decode for error/ignore classification, preserving `FeedProtocolError` semantics/messages. Adopt only if `pm_feed_*` median improves ≥15%; else revert and record measured skip. Independently: move `_log_event`'s `stamp` f-string inside the `TickSizeChangeEvent` branch (zero-risk, always keep). HL feed: no change (see audit note). | Offline: harness `pm_feed_*` gated as above; `--validate` smoke passes (`uv run python -m script.arb_exec script/arb_exec/ars_mnc_ucl.toml --validate` exit 0); test-count parity (115-run/2E suite + 114-run suite). Diff only `src/venues/polymarket/feed.py`. | 8f1ff25 |
| 4 | **Parquet sink routing.** (a) `_bucket_label`: memoise by `(bucket_start_ms, bucket_s)` in a small module dict (clear when >16 entries) — same labels, no `strftime` per event. (b) `_route` stale scan: maintain an index `dict[(model, venue, asset), set[bucket]]` (or equivalent) updated at buffer create/pop (`_compact_buffer`, `_flush`, `shutdown` clear) so stale lookup is O(stale), not O(partitions). Pseudo: `stale = index.get((model,venue,asset),())` filtered `< bucket`. Adopt (b) only if `sink_route` median @200 partitions improves ≥30%; (a) keep if `bucket_label` improves (expected ~10×). | Offline: harness `sink_route`/`bucket_label` sections pass gates; `tests.test_arb_exec.ArbExecAttemptSinkTests` count parity (5 run, 1 pre-existing error); ingest smoke `uv run python -m script.ingest --help` exit 0. No schema/file-layout change (grep diff: no `part-`/`bucket=` format edits). | 0cd3455 |
| 5 | **Parquet `_scale` fast-path trial.** Try: if the `Decimal` needs no rounding at 6dp (e.g. exponent check via `as_tuple()`), use `int(value.scaleb(6))`; else current `quantize` path. Rounding-visible inputs must produce byte-identical scaled ints. Adopt only if `parquet_append` median improves ≥20% with identical `frame()` output on probe values (incl. >6dp and negative cases exercised via harness `--section parquet_append` self-check or existing sink tests); else revert, record skip with numbers. | Offline: parity of `tests.test_arb_config`+execution suites (115/2E) and `test_arb_exec` counts (114, 8F+79E); harness `parquet_append`/`parquet_frame` gated; diff only `src/sinks/parquet/columns.py`. | skipped (gate: trial +39.5% append) |
| 6 | **ArbDetect two-pass + Bus type index.** (a) `ArbDetect._evaluate`: pass 1 computes cost/size/head validity with running min (no `legs`/`sizes` lists, no `SignalLeg` construction); pass 2 builds legs only when firing. Missing-book/empty-ask early returns identical. Division fast path only if measured (weight==1). (b) `EventBus`: index queues by type (`dict[type, list[Queue]]` + catch-all list); `publish` delivers to catch-all + exact-type bucket; dead-letter + `stats()` semantics unchanged. Adopt each only if its section beats gate: `arb_evaluate` ≥15%, `bus_publish_6` ≥20%. | Offline: harness `arb_evaluate`/`bus_publish_*` gates; test-count parity on both suites; `--validate` smoke exit 0. Diff only `service.py` (arb) + `bus.py`. | a2cdea4 (arb only; bus skipped: trial −8.8% < 20% gate) |
| 7 | **Enable ruff `PERF`.** Add `"PERF"` to `[tool.ruff.lint] select` in `pyproject.toml`; fix the 3 PERF401 sites (`render.py:176`, `status/__main__.py:76`, `arb_exec/service.py:704`) behaviour-identically. | Offline: `uv run ruff check . --select PERF` clean; `uv run ruff check .` clean; `uv run ty check` clean; diff in `service.py` touches only the PERF401 hunk. | 1840cd0 |
| 8 | **Finish: `docs/PERF.md` + full verification.** Baseline-vs-final table (harness medians of 3 runs, wheel bytes + build wall re-measured, import walls), chapter-by-chapter decisions (allocator: pymalloc, no change; hasher: Decimal keys kept — 232 ns/hash but few ops/event at recorded rates, int-key rewrite deferred with numbers; LTO analogue: none, C-accelerated deps already; `-O`/hashseed/slots/lazy-imports/off-loop: measured skips), honest deviations (any gate-rejected task). Then repo-wide checklist. | Offline: all five checklist steps pass (`ruff format .`, `ruff check . --fix`, `ruff check .`, `ty check`, `git diff --check`); both test suites at baseline parity; `uv run python -m script.perf` final table pasted in PERF.md; `--validate` smoke exit 0. | 07216aa |

## Risks / stop rules

- Bench noise on a shared host: medians of 3 harness runs; >10% section
  regression at any task → stop that piece, keep/revert by measurement.
- `_route` index (Task 4b) is the only stateful change: buffer
  create/pop/clear paths must all update it, else stale partitions leak.
- Task 5 rounding: any output difference on >6dp inputs = automatic revert.
- Task 3 decode trial must not swallow `FeedProtocolError` resync paths.

## Amendment log

- 2026-12-11 — spec created from perf-book read + ad-hoc baseline probes
  (numbers above); no production code changed.
- 2026-12-11 — Task 3 decode trial gate-rejected (11–14% < 15%), reverted;
  stamp-only kept. Task 5 `_scale` trial gate-rejected (+39.5% append),
  reverted, zero diff. Details in `docs/PERF.md` (Task 8).
- 2026-12-11 — Task 6b bus type-index gate-rejected (−8.8% < 20%), reverted.
  Tasks 1–8 complete; `docs/PERF.md` is the record (baseline medians from
  Task 1 commit `55392a0` archive vs final HEAD).
