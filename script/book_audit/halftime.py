"""Measure book liquidity in 5-minute bins from kickoff for the 11 kept games."""

import argparse
import bisect
import statistics
from pathlib import Path
from typing import Final

import msgspec
import polars as pl
from loguru import logger

from script.book_audit.frames import (
    FRAME_STEP_S,
    KEPT_SLUGS,
    OUTCOMES,
    _asset_files,
    _BookRow,
    _build_mapping,
    _compute,
    _Computed,
    _Game,
    _levels,
    _load_games,
    _r6,
)

VENUES: Final[tuple[str, ...]] = ("polymarket", "hyperliquid")
"""Venue directory names holding YES books, in processing order."""

BIN_MINUTES: Final[int] = 5
"""Width in minutes of one liquidity bin relative to kickoff."""

SEED_BEFORE_MS: Final[int] = 600_000
"""Book rows are loaded from this many ms before kickoff for held-last seeding."""

EXTRA_AFTER_MS: Final[int] = 60_000
"""Book rows are loaded this many ms past the last frame time."""

COVER_TAIL_MS: Final[int] = 60_000
"""A bin is covered when the last book row is within this many ms of bin end."""

HALFTIME_SCHEMA: dict[str, pl.DataType] = {
    "slug": pl.String(),
    "title": pl.String(),
    "venue": pl.String(),
    "outcome": pl.String(),
    "asset_id": pl.String(),
    "label": pl.String(),
    "bin_lo_min": pl.Int64(),
    "bin_hi_min": pl.Int64(),
    "n_frames": pl.Int64(),
    "n_empty_frames": pl.Int64(),
    "median_depth5_bid": pl.Float64(),
    "median_depth5_ask": pl.Float64(),
    "median_depth5_total": pl.Float64(),
    "median_spread_cents": pl.Float64(),
    "median_mid": pl.Float64(),
    "n_book_rows": pl.Int64(),
    "covered": pl.Boolean(),
}
"""Halftime liquidity CSV schema (one row per asset and 5-minute bin)."""


class _HeldFrame(msgspec.Struct, frozen=True):
    """One held-last frame value at a 5s grid offset from kickoff."""

    t_s: int
    ts_ms: int | None
    mid: float | None
    best_bid: float | None
    best_ask: float | None
    depth5_bid: float
    depth5_ask: float


def _median_or_none(values: list[float]) -> float | None:
    """Return the rounded median of values, or None when empty."""
    return _r6(statistics.median(values)) if values else None


def _held_frames(
    venue_dir: Path,
    asset_id: str,
    lo_ms: int,
    hi_ms: int,
    ko_ms: int,
    t_max_min: int,
) -> tuple[list[_HeldFrame], list[int]]:
    """Build held-last frames at t=0..t_max_min step 5s, loading only frames' rows."""
    files = _asset_files(venue_dir, asset_id, lo_ms, hi_ms)
    frame_times = list(range(0, t_max_min * 60 + 1, FRAME_STEP_S))
    empty = _compute(None)
    if not files:
        logger.warning("no book files for asset {} under {}", asset_id, venue_dir)
        return [
            _HeldFrame(
                t_s=t_s,
                ts_ms=None,
                mid=None,
                best_bid=None,
                best_ask=None,
                depth5_bid=0.0,
                depth5_ask=0.0,
            )
            for t_s in frame_times
        ], []
    in_slice = (pl.col("timestamp_ms") >= lo_ms) & (pl.col("timestamp_ms") <= hi_ms)
    order = ["timestamp_ms", "received_ts_ms", "seq_id"]
    stamps = (
        pl.scan_parquet(files)
        .select(order)
        .filter(in_slice)
        .sort(order)
        .collect()["timestamp_ms"]
        .to_list()
    )
    stamps = [int(value) for value in stamps]
    indices = [bisect.bisect_right(stamps, ko_ms + t_s * 1000) - 1 for t_s in frame_times]
    needed_ts = {stamps[index] for index in indices if index >= 0}
    by_ts: dict[int, _Computed] = {}
    if needed_ts:
        needed = (
            pl.scan_parquet(files)
            .select([*order, "bids", "asks"])
            .filter(in_slice & pl.col("timestamp_ms").is_in(list(needed_ts)))
        )
        for row in needed.sort(order).collect().iter_rows(named=True):
            ts_ms = int(row["timestamp_ms"])
            by_ts[ts_ms] = _compute(
                _BookRow(
                    ts_ms=ts_ms,
                    bids=_levels(row["bids"], descending=True),
                    asks=_levels(row["asks"], descending=False),
                )
            )
    frames: list[_HeldFrame] = []
    for t_s, index in zip(frame_times, indices, strict=True):
        computed = by_ts[stamps[index]] if index >= 0 else empty
        frames.append(
            _HeldFrame(
                t_s=t_s,
                ts_ms=stamps[index] if index >= 0 else None,
                mid=computed.mid,
                best_bid=computed.best_bid,
                best_ask=computed.best_ask,
                depth5_bid=computed.depth5_bid,
                depth5_ask=computed.depth5_ask,
            )
        )
    return frames, stamps


def _bin_rows(
    game: _Game,
    venue: str,
    outcome: str,
    label: str,
    asset_id: str,
    stamps: list[int],
    frames: list[_HeldFrame],
    t_max_min: int,
) -> list[dict[str, object]]:
    """Build one liquidity row per 5-minute bin for one asset."""
    first_ts = stamps[0] if stamps else None
    last_ts = stamps[-1] if stamps else None
    out: list[dict[str, object]] = []
    uncovered: list[int] = []
    for bin_lo_min in range(0, t_max_min, BIN_MINUTES):
        bin_hi_min = bin_lo_min + BIN_MINUTES
        bin_start_ms = game.ko_ms + bin_lo_min * 60_000
        bin_end_ms = game.ko_ms + bin_hi_min * 60_000
        selected = [f for f in frames if bin_lo_min * 60 <= f.t_s < bin_hi_min * 60]
        covered = (
            first_ts is not None
            and last_ts is not None
            and first_ts <= bin_start_ms
            and last_ts >= bin_end_ms - COVER_TAIL_MS
        )
        if not covered:
            uncovered.append(bin_lo_min)
        spreads: list[float] = []
        mids: list[float] = []
        for frame in selected:
            if frame.mid is not None:
                mids.append(frame.mid)
            best_bid = frame.best_bid
            best_ask = frame.best_ask
            if best_bid is not None and best_ask is not None:
                spreads.append((best_ask - best_bid) * 100.0)
        out.append(
            {
                "slug": game.slug,
                "title": game.title,
                "venue": venue,
                "outcome": outcome,
                "asset_id": asset_id,
                "label": label,
                "bin_lo_min": bin_lo_min,
                "bin_hi_min": bin_hi_min,
                "n_frames": len(selected),
                "n_empty_frames": sum(1 for f in selected if f.ts_ms is None),
                "median_depth5_bid": _median_or_none([f.depth5_bid for f in selected]),
                "median_depth5_ask": _median_or_none([f.depth5_ask for f in selected]),
                "median_depth5_total": _median_or_none(
                    [f.depth5_bid + f.depth5_ask for f in selected]
                ),
                "median_spread_cents": _median_or_none(spreads),
                "median_mid": _median_or_none(mids),
                "n_book_rows": bisect.bisect_left(stamps, bin_end_ms)
                - bisect.bisect_left(stamps, bin_start_ms),
                "covered": covered,
            }
        )
    if uncovered:
        logger.warning(
            "halftime coverage excluded {} {} {} {} asset={} uncovered_bins={} "
            "first_ms={} last_ms={}",
            game.slug,
            venue,
            outcome,
            label,
            asset_id,
            uncovered,
            first_ts,
            last_ts,
        )
    return out


def main(argv: list[str] | None = None) -> None:
    """Write per-asset 5-minute halftime liquidity medians to a CSV."""
    parser = argparse.ArgumentParser(
        description="Measure 5-minute book liquidity bins KO..KO+105m for the 11 kept games."
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("analytics/halftime-liquidity.csv"),
        help="Output CSV path (default: %(default)s)",
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path("data/book"),
        help="Book hive root holding venue= directories (default: %(default)s)",
    )
    parser.add_argument(
        "--toml-dir",
        type=Path,
        default=Path("script/arb_exec"),
        help="Directory of arb toml configs with labelled pairs (default: %(default)s)",
    )
    parser.add_argument(
        "--games-csv",
        type=Path,
        default=Path("analytics/book-pregame-audit-games.csv"),
        help="Games audit CSV with titles/kickoffs (default: %(default)s)",
    )
    parser.add_argument(
        "--audit-csv",
        type=Path,
        default=Path("analytics/book-pregame-audit.csv"),
        help="Per-token audit CSV for PM asset cross-check (default: %(default)s)",
    )
    parser.add_argument(
        "--gamma-cache-dir",
        type=Path,
        default=Path("/tmp/opencode/book_start_audit/gamma_raw"),
        help="Gamma cache dir for Yes/No cross-check (default: %(default)s)",
    )
    parser.add_argument(
        "--t-max-min",
        type=int,
        default=105,
        help="Last frame time in minutes relative to kickoff (default: %(default)s)",
    )
    args = parser.parse_args(argv)
    games = _load_games(args.games_csv)
    mapping = _build_mapping(args.toml_dir, args.audit_csv, args.gamma_cache_dir)
    rows_out: list[dict[str, object]] = []
    for slug in KEPT_SLUGS:
        game = games[slug]
        lo_ms = game.ko_ms - SEED_BEFORE_MS
        hi_ms = game.ko_ms + args.t_max_min * 60_000 + EXTRA_AFTER_MS
        before = len(rows_out)
        for venue in VENUES:
            venue_dir = args.data_dir / f"venue={venue}"
            for outcome in OUTCOMES:
                entry = mapping[slug][outcome]
                asset_id = entry.polymarket_yes if venue == "polymarket" else entry.hyperliquid_yes
                frames, stamps = _held_frames(
                    venue_dir, asset_id, lo_ms, hi_ms, game.ko_ms, args.t_max_min
                )
                rows_out.extend(
                    _bin_rows(
                        game,
                        venue,
                        outcome,
                        entry.label_yes,
                        asset_id,
                        stamps,
                        frames,
                        args.t_max_min,
                    )
                )
        logger.info("halftime game done {} ({} rows)", slug, len(rows_out) - before)
    frame = pl.DataFrame(rows_out, schema=HALFTIME_SCHEMA).sort(
        ["slug", "title", "venue", "outcome", "bin_lo_min"]
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    frame.write_csv(args.out)
    logger.info("wrote halftime liquidity {} ({} rows)", args.out, frame.height)


if __name__ == "__main__":
    main()
