# PERF — Python performance pass (spec 028)

- Date: 2026-12-11, this host, CPython 3.12.16.
- Method: Rust Performance Book adapted to Python, chapter by chapter, measured.
- Framing: per-event CPU here is microseconds against venue/network latency of
  milliseconds. Wins are loop utilisation / tail latency, not throughput miracles.
- Harness: `uv run python -m script.perf` (stdlib `timeit`, best-of-5 repeats,
  `--json PATH`, `--repeat N`, `--section NAME`, `--profile`).
- Baseline below: Task 1 harness at commit `55392a0` run against pre-Task-2 code
  (archive extracted to `/tmp`, repo untouched), median of 3 runs.
- Final below: HEAD at Task 8, median of 3 runs. Depth 8 levels/side
  (recorded production mean ≈7, max 10 sampled); parquet depth 20, sink 200 partitions.

## Baseline vs final (ns/op, median of 3 harness runs)

| Section | Baseline | Final | Δ | Task |
|---|---:|---:|---:|---|
| `hl_book_delta` | 3,093.1 | 2,367.6 | −23.5% | 2 |
| `hl_book_snapshot` | 4,011.7 | 3,287.9 | −18.0% | 2 |
| `hl_book_removal` | 4,000.0 | 2,792.0 | −30.2% | 2 |
| `pm_book_snapshot` | 3,518.2 | 2,725.2 | −22.5% | 2 |
| `pm_book_price_change_1` | 3,406.6 | 2,593.7 | −23.9% | 2 |
| `pm_book_price_change_10` | 6,110.7 | 4,401.4 | −28.0% | 2 |
| `hl_feed_compressed` | 5,995.5 | 6,025.4 | +0.5% | — (no change by design) |
| `hl_feed_plain` | 3,425.8 | 3,392.3 | −1.0% | — |
| `pm_feed_price_change` | 3,269.4 | 3,016.0 | −7.8% | 3 (stamp only, see deviations) |
| `pm_feed_array` | 3,570.3 | 3,337.6 | −6.5% | 3 |
| `pm_feed_book` | 7,321.3 | 7,081.0 | −3.3% | 3 |
| `bus_publish_3` | 539.3 | 543.1 | +0.7% | 6b skipped |
| `bus_publish_6` | 989.9 | 995.3 | +0.5% | 6b skipped |
| `arb_evaluate` | 1,162.9 | 785.5 | −32.5% | 6a |
| `parquet_append` | 31,971.8 | 32,335.5 | +1.1% | 5 skipped (zero diff) |
| `parquet_frame` | 166,531.0 | 174,073.3 | +4.5% | — (noise; see caveat) |
| `sink_route` | 21,709.3 | 14,172.5 | −34.7% | 4 (gate ≥30% met) |
| `bucket_label` | 1,422.2 | 114.7 | −91.9% | 4 (~12×) |
| `grid_quantize` | 545.1 | 537.3 | −1.4% | — (cold path, untouched) |

- Adopted wins: book publish −18…−30% (Task 2 sort-once + PM timestamp hoist),
  `arb_evaluate` −32.5% (Task 6 two-pass, no-fire path), `sink_route` −34.7%
  (Task 4 stale-partition index), `bucket_label` −91.9% (Task 4 memoised label).
- Flat by measurement or design: HL feed, bus, parquet append/frame, grid.
- `parquet_frame` caveat: the spec's ad-hoc pre-Task-1 probe reported
  3,386,000 ns/op @100 rows; the harness (both baseline and final, ≈167–174k ns/op)
  repeatedly assembles the same 100-row buffer, so the probe definitions differ
  and are not comparable. No code in this path changed (Task 5 reverted), so
  treat the delta as ≈0 / host noise, not a claimed regression or win.

## Final harness table (single run, verbatim)

```text
section                      ns/op
hl_book_delta                2,367.6
hl_book_snapshot             3,264.3
hl_book_removal              2,792.0
pm_book_snapshot             2,669.5
pm_book_price_change_1       2,574.6
pm_book_price_change_10      4,379.3
hl_feed_compressed           5,983.1
hl_feed_plain                3,331.1
pm_feed_price_change         2,986.8
pm_feed_array                3,337.6
pm_feed_book                 6,900.5
bus_publish_3                538.1
bus_publish_6                978.8
arb_evaluate                 812.7
parquet_append               32,335.5
parquet_frame                178,366.3
sink_route                   14,161.5
bucket_label                 114.7
grid_quantize                537.3
```

## Wheel + import walls (re-measured, Task 8)

| Measure | Pre-Task-1 (spec probe) | Task 1 baseline | Final |
|---|---:|---:|---:|
| Wheel bytes | 221,841 | 227,026 | 227,167 |
| `uv build --wheel` wall | 0.46 s | 0.21 s (warm) | 0.20–0.22 s (3 warm builds) |
| `script.arb_exec … --validate` wall (median 3) | 0.53 s | 0.498 s | 0.494 s |
| `script.ingest --help` wall (median 3) | 0.20 s | 0.195 s | 0.198 s |

- Wheel +5,185 B at Task 1 is `script/perf/__main__.py` now shipped in the wheel
  (88 files, both sides); final vs Task 1 baseline is +141 B from Tasks 2–7 edits.
- Import walls unchanged: `--validate` dominated by `eth_account`
  (cum. ≈194 ms at baseline probe), `ingest --help` by polars (cum. ≈41 ms).
  Lazy imports recorded, not done — startup-only for long-running services.

## Chapter-by-chapter decisions

| Book chapter | Decision | Evidence |
|---|---|---|
| Benchmarking | Adopt harness `script/perf` (Task 1): best-of-N `timeit`, JSON output, medians of 3 runs for gates | Tables above; regression gate >10% median on any section |
| Build Configuration | No `-O`, no `PYTHONHASHSEED` pinning, no wheel/startup changes; allocator stays CPython pymalloc (no in-process alternative adopted) | Wheel/build walls flat (above); `-O` strips asserts for no measured need on long-running services |
| Linting | Enable ruff `PERF` (= `clippy::perf`), fix 3 cold PERF401 sites (Task 7) | `pyproject.toml:57` `"PERF"`; `ruff check . --select PERF` clean |
| Profiling | stdlib `cProfile` via harness `--profile`; py-spy skipped (new dependency) | Baseline profile: parquet `columns.append`/`_scale` dominate, then HL publish/sort; feed decode is msgspec-C-bound |
| Inlining (call overhead) | Hoist PM timestamp parse to once per event (`book.py:147,169`, threaded into `_publish`); lazy log stamp (Task 3); drop lambda sort keys | `pm_book_*` −22…−28%; `sorted(d.items(), key=lambda)` L20 probe 877 → 655 ns no-key |
| Hashing | Keep `Decimal` dict keys; int-key rewrite deferred | `dict[Decimal]` get/set 244/331 ns vs `dict[int]` 16/45 ns; `Decimal` hash ≈232 ns vs `int` ≈14 ns. But only O(depth) hashes/event at recorded rates (mean ≈7 levels/side, deltas touch 1–2 levels), so ≤≈218 ns/hash × few hashes — not worth ordering/rounding-semantics risk now; revisit if event-rate counts justify |
| Heap Allocations | Sort once per publish (crossed check from sorted heads, no second sort/scan); ArbDetect pass 1 builds no `legs`/`sizes` lists or `SignalLeg` on no-fire; bucket-label cache avoids per-event `datetime`/`strftime` objects | Tasks 2, 4, 6; book/arb/sink deltas above |
| Type Sizes | No change: `msgspec.Struct` already slotted (48 B `BookLevel` probed); plain-class `__slots__` measured worse (64 B) | Spec probe, Task 8 decision recorded |
| Iterators | `sorted(levels.items(), reverse=…)` (unique keys ⇒ size never compared); stale lookup O(stale) not O(partitions); two-pass evaluate | `book.py:26,33` (HL), `book.py:50` (PM); `service.py:295` (sink index) |
| Bounds Checks | No Rust-style analogue; existing guards kept (`asks[0]` only after empty check) | No task |
| I/O | Memoised `_bucket_label` by `(bucket_start_ms, bucket_s)` (cache clears >16 entries); `_bucket_index` maintained at buffer create/pop/clear/flush/shutdown; frame/write already `asyncio.to_thread`, unchanged | `sink_route` −34.7%, `bucket_label` −91.9%; no schema/file-layout change |
| Logging | Lazy `loguru` args kept; unconditional `stamp` f-string moved inside `TickSizeChangeEvent` branch (common path builds none) | `feed.py:298`; HL `_log_event` empty-call-per-event kept intentionally (spec 024 hook) |
| Machine Code | No Cython/numba/LTO analogue: hot decode/frame paths already C-accelerated (`msgspec`, polars, pyarrow) | No new dependencies adopted anywhere in spec 028 |
| Parallelism | Single-loop asyncio kept; moving book maintenance off-loop is an architecture change, out of scope, not measured | Parquet frame/write already off-loop via `asyncio.to_thread` |
| Compile Times | Import walls re-measured flat (above); lazy imports recorded, not done | Startup-only cost for long-running services; 0.5 s `--validate` wall unchanged |

## Gate-rejected / honest deviations

- Task 3 PM single-decode trial: improved `pm_feed_*` only 11–14% < 15% adoption
  gate → reverted. Kept only the lazy log stamp (`8f1ff25`). Final `pm_feed_*`
  −3.3…−7.8% vs baseline is stamp/noise, not a decode win.
- Task 5 parquet `_scale` fast-path trial (`as_tuple()` exponent check →
  `int(scaleb)`): `parquet_append` +39.5% (slower) vs ≥20% improvement gate →
  reverted, zero diff in `columns.py` (`9d03987` spec-only). Current path stays
  `quantize` + `scaleb` + `int` (`columns.py:53`), rounding behaviour unchanged.
- Task 6b `EventBus` type-index trial: −8.8% on `bus_publish_6` < 20% gate →
  skipped, `bus.py` unchanged (`a2cdea4` is Task 6a only). Final bus sections ±0.7% confirm flat.
- `parquet_frame` spec-probe vs harness number mismatch: see caveat under results.
- Tasks 1–7 commits: `55392a0` (harness), `e42cac4` (book publish),
  `8f1ff25` (lazy stamp), `0cd3455` (sink routing), Task 5 skipped (`9d03987`),
  `a2cdea4` (arb two-pass; bus skipped), `1840cd0` (ruff PERF). Task 8 is this file.

## Verification (Task 8, offline, this run)

- `uv run ruff format .` — 150 files left unchanged.
- `uv run ruff check . --fix` — All checks passed.
- `uv run ruff check .` — All checks passed (includes `PERF` select).
- `uv run ty check` — All checks passed.
- `git diff --check` — clean (exit 0).
- `uv run python -m unittest tests.test_arb_exec.L2FeedTests tests.test_arb_exec.OutcomeBookTests`
  → 5 run, OK (baseline parity).
- `uv run python -m unittest tests.test_arb_config tests.test_polymarket_execution tests.test_hyperliquid_execution`
  → 115 run, FAILED (errors=2) — pre-existing `ParseSpotPositionsTests` HYPE, baseline parity.
- `uv run python -m unittest tests.test_arb_exec`
  → 114 run, FAILED (failures=8, errors=79) — pre-existing `pair 3 target must be exactly 1`
  fixture, baseline parity. Not worsened by spec 028.
- `uv run python -m script.arb_exec script/arb_exec/ars_mnc_ucl.toml --validate`
  → exit 0 (also exercised 3× in the import-wall timing above).
- `uv run python -m script.perf` → exit 0, all 19 sections > 0 ns/op (table above).
