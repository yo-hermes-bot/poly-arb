"""Offline micro-benchmark harness for the hot paths (spec 028, Task 1)."""

import argparse
import cProfile
import io
import json
import pstats
import sys
import timeit
from collections.abc import Callable, Sequence
from decimal import Decimal
from pathlib import Path
from typing import Final, NamedTuple

from loguru import logger

from script.arb.config import ResolvedLeg, ResolvedPair
from src.common.models import HYPERLIQUID, POLYMARKET, Book, BookLevel, Venue
from src.core.bus import EventBus
from src.execution.grid import quantize_buy, quantize_sell
from src.sinks.parquet.columns import compile_column_plan
from src.sinks.parquet.service import ParquetSink, _bucket_label
from src.strategies.arb.service import ArbDetectService
from src.venues.hyperliquid.book import OutcomeBookService
from src.venues.hyperliquid.feed import L2Feed
from src.venues.hyperliquid.models import (
    DeltaLevel,
    StampedL2Snapshot,
    StampedL2Update,
    WsLevel,
)
from src.venues.polymarket.book import ClobBookService
from src.venues.polymarket.feed import ClobMarketFeed
from src.venues.polymarket.models import (
    Level,
    PriceChange,
    StampedBookEvent,
    StampedPriceChangeEvent,
)

USAGE: Final = (
    "usage: uv run python -m script.perf [--section NAME] [--repeat N] [--json PATH] [--profile]"
)

DEPTH: Final = 8
"""Default book depth in levels per side, matching recorded production books."""
PARQUET_DEPTH: Final = 20
"""Book depth for the parquet append/frame sections, matching the spec baseline."""
FRAME_ROWS: Final = 100
"""Rows buffered before a timed ``RowBuffer.frame()`` call."""
SINK_PARTITIONS: Final = 200
"""Partitions prefilled before a timed ``ParquetSink._route`` call."""
PROFILE_ITERATIONS: Final = 100
"""Callables run per section inside the ``--profile`` mixed loop."""
CALIBRATION_TARGET_S: Final = 0.02
"""Batch wall time a calibration probe aims to reach before timing repeats."""
MAX_CALIBRATION_NUMBER: Final = 5_000_000
"""Largest calibration batch; caps the probe for sub-100ns sections."""

COIN: Final = "#426570"
"""Hyperliquid fixture coin, the captured compressed-delta coin."""
ASSET: Final = "12345678901234567890"
"""Polymarket fixture asset id."""
MARKET: Final = "0x0000000000000000000000000000000000000001"
"""Polymarket fixture market id."""
TIMESTAMP_MS: Final = 1_795_550_978_941
"""Fixture venue timestamp in epoch milliseconds."""
TIMESTAMP: Final = str(TIMESTAMP_MS)
"""Fixture venue timestamp as the string form Polymarket sends."""
GRID_VALUE: Final = Decimal("10.37")
"""Quantity fed to the grid quantize section."""
GRID_STEP: Final = Decimal("0.01")
"""Size step fed to the grid quantize section."""

_SECTION_NAMES: Final = (
    "hl_book_delta",
    "hl_book_snapshot",
    "hl_book_removal",
    "pm_book_snapshot",
    "pm_book_price_change_1",
    "pm_book_price_change_10",
    "hl_feed_compressed",
    "hl_feed_plain",
    "pm_feed_price_change",
    "pm_feed_array",
    "pm_feed_book",
    "bus_publish_3",
    "bus_publish_6",
    "arb_evaluate",
    "parquet_append",
    "parquet_frame",
    "sink_route",
    "bucket_label",
    "grid_quantize",
)
"""Benchmark section names in report order."""

_HL_COMPRESSED_L2: Final = (
    '{"channel":"l2","data":{"c":"Vc0xDsIwDAXQu3xWq7KTOE5ylcoTKwMCtip3xyBK1cn6erb/'
    'hisGLiVVNQbhhSHWVZW7tV6EcMNY1w33WOOFreUEwjOStMiYTn+VWrX9NH+R9kOxsoMsjHlA1xO4Ex6fykRCHM85ZiZ1n28="}}'
)
"""One compressed ``l2`` delta captured from production for ``#426570`` (spec 024)."""

_HL_PLAIN_L2: Final = (
    '{"channel":"l2","data":{"u":{"c":"#426570","t":1795550978941,'
    '"l":[[{"p":"0.44","s":"10"}],[{"p":"0.45","s":"5"}]],"r":[[],[]]}}}'
)
"""One plain (uncompressed) ``l2`` delta payload for the fixture coin."""

_PM_PRICE_CHANGE: Final = (
    '{"event_type":"price_change","market":"0x0000000000000000000000000000000000000001",'
    '"timestamp":"1795550978941","price_changes":[{"asset_id":"12345678901234567890",'
    '"price":"0.44","side":"BUY","size":"10"}]}'
)
"""One Polymarket ``price_change`` payload with a single change."""

_PM_PRICE_CHANGE_ARRAY: Final = f"[{_PM_PRICE_CHANGE}]"
"""The single-change payload wrapped in a one-element JSON array."""


class _Section(NamedTuple):
    """One timed callable with its optional per-batch setup and op accounting."""

    name: str
    stmt: Callable[[], object]
    setup: Callable[[], None] | None = None
    ops_per_call: int = 1
    fixed_number: int | None = None
    repeat_scale: int = 1


class _Result(NamedTuple):
    """Best-of-repeats timing for one section, in nanoseconds per operation."""

    name: str
    ns_per_op: float
    number: int
    repeats_ns_per_op: tuple[float, ...]


def _hl_levels(depth: int) -> tuple[list[WsLevel], list[WsLevel]]:
    """Build depth-many descending bid and ascending ask wire levels."""
    step = Decimal("0.01")
    bids = [WsLevel(px=Decimal("0.50") - step * i, sz=Decimal(10 + i)) for i in range(depth)]
    asks = [WsLevel(px=Decimal("0.51") + step * i, sz=Decimal(10 + i)) for i in range(depth)]
    return bids, asks


def _pm_levels(depth: int) -> tuple[list[Level], list[Level]]:
    """Build depth-many descending bid and ascending ask Polymarket levels."""
    step = Decimal("0.01")
    bids = [Level(price=Decimal("0.50") - step * i, size=Decimal(10 + i)) for i in range(depth)]
    asks = [Level(price=Decimal("0.51") + step * i, size=Decimal(10 + i)) for i in range(depth)]
    return bids, asks


def _book(venue: Venue, asset_id: str, depth: int) -> Book:
    """Build a published-book fixture at the given depth per side."""
    step = Decimal("0.01")
    return Book(
        venue=venue,
        asset_id=asset_id,
        bids=[
            BookLevel(price=Decimal("0.50") - step * i, size=Decimal(10 + i)) for i in range(depth)
        ],
        asks=[
            BookLevel(price=Decimal("0.51") + step * i, size=Decimal(10 + i)) for i in range(depth)
        ],
        timestamp_ms=TIMESTAMP_MS,
        conn_id="perf",
        seq_id=0,
        received_ts_ms=TIMESTAMP_MS,
    )


def _hl_book() -> tuple[OutcomeBookService, StampedL2Snapshot, StampedL2Update, StampedL2Update]:
    """Build a primed Hyperliquid book service with its delta and removal fixtures."""
    service = OutcomeBookService([COIN], EventBus())
    bids, asks = _hl_levels(DEPTH)
    snapshot = StampedL2Snapshot(
        coin=COIN,
        time=TIMESTAMP_MS,
        bids=bids,
        asks=asks,
        conn_id="perf",
        seq_id=0,
        received_ts_ms=TIMESTAMP_MS,
    )
    service.handle_event(snapshot)
    delta = StampedL2Update(
        coin=COIN,
        time=TIMESTAMP_MS,
        upserts=(
            [DeltaLevel(p=bids[0].px, s=Decimal(99))],
            [DeltaLevel(p=asks[0].px, s=Decimal(88))],
        ),
        removals=([], []),
        conn_id="perf",
        seq_id=1,
        received_ts_ms=TIMESTAMP_MS,
    )
    removal = StampedL2Update(
        coin=COIN,
        time=TIMESTAMP_MS,
        upserts=([], []),
        removals=([0], [0]),
        conn_id="perf",
        seq_id=2,
        received_ts_ms=TIMESTAMP_MS,
    )
    return service, snapshot, delta, removal


def _pm_book() -> tuple[ClobBookService, StampedBookEvent, list[PriceChange]]:
    """Build a primed Polymarket book service with its snapshot and change fixtures."""
    service = ClobBookService([ASSET], EventBus())
    bids, asks = _pm_levels(DEPTH)
    snapshot = StampedBookEvent(
        asset_id=ASSET,
        timestamp=TIMESTAMP,
        bids=bids,
        asks=asks,
        market=MARKET,
        hash="perf-hash",
        conn_id="perf",
        seq_id=0,
        received_ts_ms=TIMESTAMP_MS,
    )
    service.handle_event(snapshot)
    changes = [
        PriceChange(asset_id=ASSET, price=level.price, side="BUY", size=Decimal(42))
        for level in bids
    ]
    changes += [
        PriceChange(asset_id=ASSET, price=level.price, side="SELL", size=Decimal(43))
        for level in asks
    ]
    return service, snapshot, changes


def _bus_section(name: str, queue_count: int) -> _Section:
    """Build a bus-publish section with queue_count queues rebuilt per batch."""
    holder: list[EventBus] = []
    event = _book(POLYMARKET, ASSET, DEPTH)

    def setup() -> None:
        """Create a fresh bus with queue_count Book queues."""
        bus = EventBus()
        for _ in range(queue_count):
            bus.subscribe({Book})
        holder.clear()
        holder.append(bus)

    def stmt() -> None:
        """Publish the shared book fixture once."""
        holder[0].publish(event)

    return _Section(name, stmt, setup=setup)


def _sections() -> list[_Section]:
    """Build every benchmark section with its offline fixtures."""
    hl_service, hl_snapshot, hl_delta, hl_removal = _hl_book()
    pm_service, pm_snapshot, pm_changes = _pm_book()
    pm_change_1 = StampedPriceChangeEvent(
        market=MARKET,
        timestamp=TIMESTAMP,
        price_changes=pm_changes[:1],
        conn_id="perf",
        seq_id=1,
        received_ts_ms=TIMESTAMP_MS,
    )
    pm_change_10 = StampedPriceChangeEvent(
        market=MARKET,
        timestamp=TIMESTAMP,
        price_changes=pm_changes[:10],
        conn_id="perf",
        seq_id=2,
        received_ts_ms=TIMESTAMP_MS,
    )
    pm_bids, pm_asks = _pm_levels(DEPTH)
    pm_book_payload = json.dumps(
        {
            "event_type": "book",
            "asset_id": ASSET,
            "timestamp": TIMESTAMP,
            "bids": [{"price": str(level.price), "size": str(level.size)} for level in pm_bids],
            "asks": [{"price": str(level.price), "size": str(level.size)} for level in pm_asks],
            "market": MARKET,
            "hash": "perf-hash",
        }
    )
    hl_feed = L2Feed([COIN], EventBus())
    pm_feed = ClobMarketFeed([ASSET], EventBus())

    pair = ResolvedPair(
        id=1,
        condition="long",
        target=Decimal(1),
        min_size=Decimal(1),
        max_size=Decimal(100),
        edge=Decimal("0.01"),
        cooldown_ms=2000,
        fee_buffer=Decimal("0.02"),
        legs=(
            ResolvedLeg(venue=POLYMARKET, asset_id=ASSET, weight=Decimal(1)),
            ResolvedLeg(venue=HYPERLIQUID, asset_id=COIN, weight=Decimal(1)),
            ResolvedLeg(venue=POLYMARKET, asset_id="999", weight=Decimal(1)),
        ),
    )
    arb = ArbDetectService(EventBus(), [pair])
    for venue, asset_id in (
        (POLYMARKET, ASSET),
        (HYPERLIQUID, COIN),
        (POLYMARKET, "999"),
    ):
        arb._handle_book(
            Book(
                venue=venue,
                asset_id=asset_id,
                bids=[],
                asks=[BookLevel(price=Decimal("0.40"), size=Decimal(10))],
                timestamp_ms=TIMESTAMP_MS,
                conn_id="perf",
                seq_id=0,
                received_ts_ms=TIMESTAMP_MS,
            )
        )

    plan = compile_column_plan(Book)
    parquet_book = _book(POLYMARKET, ASSET, PARQUET_DEPTH)
    append_buffer = plan.new_buffer()
    frame_buffer = plan.new_buffer()
    for _ in range(FRAME_ROWS):
        frame_buffer.append(parquet_book)

    sink = ParquetSink(EventBus(), [Book])
    for index in range(SINK_PARTITIONS):
        sink._route(_book(POLYMARKET, f"asset-{index}", DEPTH))
    sink_event = _book(POLYMARKET, "asset-0", DEPTH)

    def prime_hl() -> None:
        """Re-prime the Hyperliquid book with the depth-8 snapshot."""
        hl_service.handle_event(hl_snapshot)

    return [
        _Section("hl_book_delta", lambda: hl_service.handle_event(hl_delta)),
        _Section("hl_book_snapshot", lambda: hl_service.handle_event(hl_snapshot)),
        # One removal per timed batch; the untimed setup re-primes the book.
        _Section(
            "hl_book_removal",
            lambda: hl_service.handle_event(hl_removal),
            setup=prime_hl,
            fixed_number=1,
            repeat_scale=50,
        ),
        _Section("pm_book_snapshot", lambda: pm_service.handle_event(pm_snapshot)),
        _Section("pm_book_price_change_1", lambda: pm_service.handle_event(pm_change_1)),
        _Section("pm_book_price_change_10", lambda: pm_service.handle_event(pm_change_10)),
        _Section("hl_feed_compressed", lambda: hl_feed._handle(_HL_COMPRESSED_L2, TIMESTAMP_MS)),
        _Section("hl_feed_plain", lambda: hl_feed._handle(_HL_PLAIN_L2, TIMESTAMP_MS)),
        _Section("pm_feed_price_change", lambda: pm_feed._handle(_PM_PRICE_CHANGE, TIMESTAMP_MS)),
        _Section("pm_feed_array", lambda: pm_feed._handle(_PM_PRICE_CHANGE_ARRAY, TIMESTAMP_MS)),
        _Section("pm_feed_book", lambda: pm_feed._handle(pm_book_payload, TIMESTAMP_MS)),
        _bus_section("bus_publish_3", 3),
        _bus_section("bus_publish_6", 6),
        _Section("arb_evaluate", lambda: arb._evaluate(0)),
        _Section("parquet_append", lambda: append_buffer.append(parquet_book)),
        _Section("parquet_frame", lambda: frame_buffer.frame()),
        _Section("sink_route", lambda: sink._route(sink_event)),
        _Section("bucket_label", lambda: _bucket_label(TIMESTAMP_MS, 300)),
        _Section(
            "grid_quantize",
            lambda: (quantize_buy(GRID_VALUE, GRID_STEP), quantize_sell(GRID_VALUE, GRID_STEP)),
        ),
    ]


def _calibrate(timer: timeit.Timer) -> int:
    """Grow the batch size until one batch reaches the calibration target time."""
    number = 1
    while number < MAX_CALIBRATION_NUMBER:
        if timer.timeit(number=number) >= CALIBRATION_TARGET_S:
            return number
        number *= 5
    return number


def _bench(section: _Section, repeat: int) -> _Result:
    """Time one section best-of-repeats and convert the best batch to ns per op."""
    timer = (
        timeit.Timer(section.stmt, setup=section.setup)
        if section.setup is not None
        else timeit.Timer(section.stmt)
    )
    number = section.fixed_number if section.fixed_number is not None else _calibrate(timer)
    times = timer.repeat(repeat=repeat * section.repeat_scale, number=number)
    ops = number * section.ops_per_call
    repeats = tuple(seconds / ops * 1e9 for seconds in times)
    return _Result(section.name, min(repeats), number, repeats)


def _profile(sections: Sequence[_Section]) -> None:
    """Run a mixed loop over the sections under cProfile and print the top 30."""
    profiler = cProfile.Profile()
    profiler.enable()
    for section in sections:
        for _ in range(PROFILE_ITERATIONS):
            if section.setup is not None:
                section.setup()
            section.stmt()
    profiler.disable()
    stream = io.StringIO()
    pstats.Stats(profiler, stream=stream).sort_stats("cumulative").print_stats(30)
    sys.stdout.write(stream.getvalue())


def main(argv: list[str]) -> int:
    """Run the selected sections, print the table and optionally write JSON results."""
    logger.remove()
    parser = argparse.ArgumentParser(usage=USAGE)
    parser.add_argument(
        "--section",
        choices=_SECTION_NAMES,
        default=None,
        help="Run only this section (default: all sections)",
    )
    parser.add_argument(
        "--repeat",
        type=int,
        default=5,
        help="Best-of repeats per section (default 5)",
    )
    parser.add_argument(
        "--json",
        type=Path,
        default=None,
        help="Write results as JSON to this path",
    )
    parser.add_argument(
        "--profile",
        action="store_true",
        help="Print the cProfile top 30 over a mixed loop before benchmarking",
    )
    args = parser.parse_args(argv)
    if args.repeat < 1:
        parser.error("--repeat must be at least 1")
    sections = _sections()
    if args.section is not None:
        sections = [section for section in sections if section.name == args.section]
    if args.profile:
        _profile(sections)
    results = [_bench(section, args.repeat) for section in sections]
    lines = [f"{'section':<28} ns/op"]
    lines.extend(f"{result.name:<28} {result.ns_per_op:,.1f}" for result in results)
    sys.stdout.write("\n".join(lines) + "\n")
    if args.json is not None:
        payload = {
            "depth": DEPTH,
            "parquet_depth": PARQUET_DEPTH,
            "repeat": args.repeat,
            "sections": {
                result.name: {
                    "ns_per_op": result.ns_per_op,
                    "number": result.number,
                    "repeats_ns_per_op": list(result.repeats_ns_per_op),
                }
                for result in results
            },
        }
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(payload, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
