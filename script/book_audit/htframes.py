"""Extract 30s halftime book frames KO..KO+100m for the 9 full-coverage games."""

import argparse
import bisect
from pathlib import Path
from typing import Final

import msgspec
import polars as pl
from loguru import logger

from script.book_audit.frames import (
    OUTCOMES,
    _asset_files,
    _AssetFrames,
    _BookRow,
    _build_mapping,
    _compute,
    _Computed,
    _Frame,
    _Game,
    _GameDoc,
    _levels,
    _load_games,
    _VenueFrames,
)

HT_SLUGS: Final[tuple[str, ...]] = (
    "unl-esp-eng-2026-11-15",
    "unl-den-nor-2026-11-17",
    "unl-pol-swe-2026-11-17",
    "unl-geo-hun-2026-11-14",
    "ucl-slp-vil-2026-11-25",
    "ucl-spo-mnu-2026-11-25",
    "ucl-psg-rom-2026-11-25",
    "uel-cel1-bou-2026-11-26",
    "uel-oly-mil1-2026-11-26",
)
"""Halftime games with full KO..KO+100m coverage on both venues."""

VENUES: Final[tuple[str, ...]] = ("polymarket", "hyperliquid")
"""Venue directory names holding YES books, in output order."""

T_MIN_S: Final[int] = 0
"""First frame offset in seconds relative to kickoff."""

T_MAX_S: Final[int] = 6000
"""Last frame offset in seconds relative to kickoff."""

FRAME_STEP_S: Final[int] = 30
"""Frame step in seconds, giving 201 frames per asset."""

SEED_BEFORE_MS: Final[int] = 600_000
"""Book rows are loaded from this many ms before kickoff for held-last seeding."""

EXTRA_AFTER_MS: Final[int] = 60_000
"""Book rows are loaded this many ms past the last frame time."""

COVER_TAIL_MS: Final[int] = 60_000
"""Coverage gate: last book row must be within this many ms of the last frame time."""


def _passes_gate(stamps: list[int], ko_ms: int) -> bool:
    """Return whether stamps cover kickoff through the last frame within the tail tolerance."""
    if not stamps:
        return False
    return stamps[0] <= ko_ms and stamps[-1] >= ko_ms + T_MAX_S * 1000 - COVER_TAIL_MS


def _ht_frames(
    venue_dir: Path,
    asset_id: str,
    lo_ms: int,
    hi_ms: int,
    ko_ms: int,
) -> tuple[list[_Frame], list[int]]:
    """Build held-last frames at t=0..6000 step 30s, loading only frames' rows."""
    files = _asset_files(venue_dir, asset_id, lo_ms, hi_ms)
    frame_times = list(range(T_MIN_S, T_MAX_S + 1, FRAME_STEP_S))
    empty = _compute(None)
    if not files:
        logger.warning("no book files for asset {} under {}", asset_id, venue_dir)
        return [
            _Frame(
                t=t_s,
                ts_ms=None,
                mid=None,
                best_bid=None,
                best_ask=None,
                depth5_bid=0.0,
                depth5_ask=0.0,
                bids=[],
                asks=[],
                slip=empty.slip,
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
    frames: list[_Frame] = []
    for t_s, index in zip(frame_times, indices, strict=True):
        computed = by_ts[stamps[index]] if index >= 0 else empty
        frames.append(
            _Frame(
                t=t_s,
                ts_ms=stamps[index] if index >= 0 else None,
                mid=computed.mid,
                best_bid=computed.best_bid,
                best_ask=computed.best_ask,
                depth5_bid=computed.depth5_bid,
                depth5_ask=computed.depth5_ask,
                bids=[list(level) for level in computed.bids],
                asks=[list(level) for level in computed.asks],
                slip=computed.slip,
            )
        )
    return frames, stamps


def main(argv: list[str] | None = None) -> None:
    """Write per-game halftime frame JSON files for the 9 full-coverage games."""
    parser = argparse.ArgumentParser(
        description="Extract 30s halftime book frames KO..KO+100m for the 9 full-coverage games."
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("web/book-depth/public/data"),
        help="Directory for per-game JSON files (default: %(default)s)",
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
    args = parser.parse_args(argv)
    games: dict[str, _Game] = _load_games(args.games_csv)
    mapping = _build_mapping(args.toml_dir, args.audit_csv, args.gamma_cache_dir)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    for slug in HT_SLUGS:
        game = games[slug]
        lo_ms = game.ko_ms - SEED_BEFORE_MS
        hi_ms = game.ko_ms + T_MAX_S * 1000 + EXTRA_AFTER_MS
        failures: list[str] = []
        venues: dict[str, _VenueFrames] = {}
        frames_per_asset = 0
        for venue in VENUES:
            venue_dir = args.data_dir / f"venue={venue}"
            assets: dict[str, _AssetFrames] = {}
            for outcome in OUTCOMES:
                entry = mapping[slug][outcome]
                asset_id = entry.polymarket_yes if venue == "polymarket" else entry.hyperliquid_yes
                frames, stamps = _ht_frames(venue_dir, asset_id, lo_ms, hi_ms, game.ko_ms)
                frames_per_asset = len(frames)
                if not _passes_gate(stamps, game.ko_ms):
                    failure = (
                        f"{venue} {outcome} asset={asset_id} rows={len(stamps)} "
                        f"first_ms={stamps[0] if stamps else None} "
                        f"last_ms={stamps[-1] if stamps else None}"
                    )
                    failures.append(failure)
                    logger.warning("ht coverage gate failed {}: {}", slug, failure)
                assets[outcome] = _AssetFrames(
                    asset_id=asset_id, label=entry.label_yes, frames=frames
                )
            venues[venue] = _VenueFrames(assets=assets)
        if failures:
            logger.warning(
                "skipping ht game {} gate=fail frames_per_asset={} failures={}",
                slug,
                frames_per_asset,
                "; ".join(failures),
            )
            continue
        doc = _GameDoc(
            slug=game.slug,
            title=game.title,
            ko_utc=game.ko_utc,
            ko_ms=game.ko_ms,
            frame_step_s=FRAME_STEP_S,
            t_min_s=T_MIN_S,
            t_max_s=T_MAX_S,
            outcomes=list(OUTCOMES),
            venues=venues,
        )
        out_path = args.out_dir / f"ht-{slug}.json"
        out_path.write_bytes(msgspec.json.encode(doc))
        logger.info(
            "ht game {} gate=pass frames_per_asset={} wrote {} ({} bytes)",
            slug,
            frames_per_asset,
            out_path,
            out_path.stat().st_size,
        )


if __name__ == "__main__":
    main()
