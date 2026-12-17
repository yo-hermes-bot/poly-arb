"""Extract 5s book-depth frames around kickoff for the 11 kept games."""

import argparse
import bisect
import collections.abc
import csv
import statistics
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Final

import msgspec
import polars as pl
from loguru import logger

KEPT_SLUGS: Final[tuple[str, ...]] = (
    "unl-esp-eng-2026-11-15",
    "unl-den-nor-2026-11-17",
    "unl-pol-swe-2026-11-17",
    "sea-ata-int-2026-11-22",
    "lal-get-mad-2026-11-22",
    "unl-geo-hun-2026-11-14",
    "ucl-slp-vil-2026-11-25",
    "ucl-spo-mnu-2026-11-25",
    "ucl-psg-rom-2026-11-25",
    "uel-cel1-bou-2026-11-26",
    "uel-oly-mil1-2026-11-26",
)
"""Kept slugs: spec/029 checkpoint five, then Part 4 span-pass six appended."""

OUTCOMES: Final[tuple[str, ...]] = ("home_win", "draw", "away_win")
"""Outcome slots written to every game JSON, in order."""

SLOT_BY_LABEL: Final[dict[str, str]] = {
    "HOME WIN": "home_win",
    "DRAW": "draw",
    "AWAY WIN": "away_win",
}
"""Map a toml leg slot prefix to its outcome key."""

FRAME_STEP_S: Final[int] = 5
"""Frame step in seconds."""

T_MIN_S: Final[int] = -600
"""First frame offset in seconds relative to kickoff."""

T_MAX_S: Final[int] = 600
"""Last frame offset in seconds relative to kickoff."""

SLICE_BEFORE_MS: Final[int] = 3_600_000
"""Book rows are sliced from this many ms before kickoff."""

SLICE_AFTER_MS: Final[int] = 600_000
"""Book rows are sliced to this many ms after kickoff."""

SLIP_SIZES: Final[tuple[int, ...]] = (10, 100, 500, 1000)
"""USD sizes walked for buy and sell slippage."""

DEPTH_BAND: Final[float] = 0.05
"""Half-width in price units for the depth5 sums."""

EPS: Final[float] = 1e-9
"""Tolerance for fill and depth-band boundary comparisons."""

BUCKET_PRUNE_SLACK_MS: Final[int] = 3_600_000
"""Bucket files outside the slice plus this slack are skipped."""

SUMMARY_SCHEMA: dict[str, pl.DataType] = {
    "slug": pl.String(),
    "title": pl.String(),
    "venue": pl.String(),
    "outcome": pl.String(),
    "asset_id": pl.String(),
    "label": pl.String(),
    "window": pl.String(),
    "n_frames": pl.Int64(),
    "median_depth5_total": pl.Float64(),
    "median_buy_slip_500": pl.Float64(),
    "n_ok_buy_500": pl.Int64(),
    "n_empty_frames": pl.Int64(),
}
"""Summary CSV schema (one row per game/venue/outcome/window)."""

WINDOWS: Final[tuple[tuple[str, int, int, bool, bool], ...]] = (
    ("pre", -600, -60, True, False),
    ("around", -60, 60, True, True),
    ("post", 60, 600, False, True),
)
"""Summary windows as (name, lo_s, hi_s, lo_inclusive, hi_inclusive)."""


class _Leg(msgspec.Struct, forbid_unknown_fields=False):
    """One toml pair leg with its slot-labelled name."""

    venue: str
    asset: str
    name: str


class _Pair(msgspec.Struct, forbid_unknown_fields=False):
    """One toml arb pair."""

    legs: list[_Leg] = msgspec.field(default_factory=list)


class _TomlDoc(msgspec.Struct, forbid_unknown_fields=False):
    """Toml arb config holding labelled pairs."""

    pairs: list[_Pair] = msgspec.field(default_factory=list)


class _GammaMarket(msgspec.Struct, forbid_unknown_fields=False):
    """Gamma market fields used to cross-check Yes/No token order."""

    outcomes: str | None = None
    clob_token_ids: str | None = msgspec.field(name="clobTokenIds", default=None)


class _Game(msgspec.Struct, frozen=True):
    """One kept game with kickoff from the games audit CSV."""

    slug: str
    title: str
    ko_utc: str
    ko_ms: int


class _OutcomeAssets(msgspec.Struct, frozen=True):
    """YES/NO assets for one outcome on both venues from toml labels."""

    label_yes: str
    label_no: str
    polymarket_yes: str
    polymarket_no: str
    hyperliquid_yes: str
    hyperliquid_no: str


class _BookRow(msgspec.Struct, frozen=True):
    """One sorted book snapshot row inside the slice."""

    ts_ms: int
    bids: tuple[tuple[float, float], ...]
    asks: tuple[tuple[float, float], ...]


class _SlipEntry(msgspec.Struct):
    """Slippage result for one USD size on one side."""

    avg: float | None
    slip: float | None
    filled: float
    ok: bool


class _Slip(msgspec.Struct):
    """Buy and sell slippage for every configured size."""

    buy: dict[str, _SlipEntry]
    sell: dict[str, _SlipEntry]


class _Frame(msgspec.Struct):
    """One 5s frame of held-last book state."""

    t: int
    ts_ms: int | None
    mid: float | None
    best_bid: float | None
    best_ask: float | None
    depth5_bid: float
    depth5_ask: float
    bids: list[list[float]]
    asks: list[list[float]]
    slip: _Slip


class _AssetFrames(msgspec.Struct):
    """Frames for one venue asset."""

    asset_id: str
    label: str
    frames: list[_Frame]


class _VenueFrames(msgspec.Struct):
    """Frames by outcome for one venue."""

    assets: dict[str, _AssetFrames]


class _GameDoc(msgspec.Struct):
    """JSON document written per game."""

    slug: str
    title: str
    ko_utc: str
    ko_ms: int
    frame_step_s: int
    t_min_s: int
    t_max_s: int
    outcomes: list[str]
    venues: dict[str, _VenueFrames]


class _Computed(msgspec.Struct, frozen=True):
    """Per-book-row aggregates reused across held-last frames."""

    mid: float | None
    best_bid: float | None
    best_ask: float | None
    depth5_bid: float
    depth5_ask: float
    bids: list[list[float]]
    asks: list[list[float]]
    slip: _Slip


def _r6(value: float) -> float:
    """Round to 6 decimal places, normalising negative zero."""
    rounded = round(value, 6)
    return 0.0 if rounded == 0 else rounded


def _ko_ms(ko_utc: str) -> int:
    """Convert an ISO UTC kickoff string to epoch milliseconds."""
    parsed = datetime.fromisoformat(ko_utc.replace("Z", "+00:00"))
    return int(parsed.timestamp() * 1000)


def _load_games(path: Path) -> dict[str, _Game]:
    """Load kept games (slug, title, kickoff) from the games audit CSV."""
    games: dict[str, _Game] = {}
    with path.open(newline="") as handle:
        for row in csv.DictReader(handle):
            slug = row["event_slug"]
            if slug not in KEPT_SLUGS:
                continue
            games[slug] = _Game(
                slug=slug,
                title=row["event_title"],
                ko_utc=row["game_start_time_utc"],
                ko_ms=_ko_ms(row["game_start_time_utc"]),
            )
    missing = [slug for slug in KEPT_SLUGS if slug not in games]
    if missing:
        raise ValueError(f"kept games missing from {path}: {missing}")
    return games


def _load_audit_assets(path: Path) -> dict[str, set[str]]:
    """Load per-slug Polymarket asset ids from the per-token audit CSV."""
    assets: dict[str, set[str]] = {slug: set() for slug in KEPT_SLUGS}
    with path.open(newline="") as handle:
        for row in csv.DictReader(handle):
            slug = row["event_slug"]
            if slug in assets:
                assets[slug].add(row["asset_id"])
    return assets


def _toml_maps(
    toml_dir: Path,
) -> tuple[dict[tuple[str, str], str], dict[str, str], dict[str, str]]:
    """Build label, cross-venue partner and same-venue partner maps from toml pairs."""
    labels: dict[tuple[str, str], str] = {}
    cross: dict[str, str] = {}
    same: dict[str, str] = {}
    for path in sorted(toml_dir.glob("*.toml")):
        doc = msgspec.toml.decode(path.read_bytes(), type=_TomlDoc)
        for pair in doc.pairs:
            if len(pair.legs) != 2:
                continue
            first, second = pair.legs
            for leg in (first, second):
                key = (leg.venue, leg.asset)
                if key in labels and labels[key] != leg.name:
                    raise ValueError(
                        f"conflicting toml labels for {key}: {labels[key]} vs {leg.name}"
                    )
                labels[key] = leg.name
            partners = cross if first.venue != second.venue else same
            for src, dst in ((first.asset, second.asset), (second.asset, first.asset)):
                if src in partners and partners[src] != dst:
                    raise ValueError(f"conflicting pair partners for {src} in {path}")
                partners[src] = dst
    return labels, cross, same


def _gamma_outcome(cache_dir: Path, asset_id: str) -> str | None:
    """Return the Gamma outcome label for a token, or None when the cache is unusable."""
    path = cache_dir / f"{asset_id}.json"
    if not path.is_file():
        logger.warning(
            "gamma cache missing for token {} ({}); skipping Yes/No check", asset_id, path
        )
        return None
    try:
        markets = msgspec.json.decode(path.read_bytes(), type=list[_GammaMarket])
    except (OSError, msgspec.DecodeError, msgspec.ValidationError) as exc:
        logger.warning("unreadable gamma cache for token {}: {}", asset_id, exc)
        return None
    for market in markets:
        if not market.outcomes or not market.clob_token_ids:
            continue
        try:
            outcomes = msgspec.json.decode(market.outcomes, type=list[str])
            token_ids = msgspec.json.decode(market.clob_token_ids, type=list[str])
        except (msgspec.DecodeError, msgspec.ValidationError) as exc:
            logger.warning("undecodable gamma outcomes/clobTokenIds for {}: {}", asset_id, exc)
            return None
        if asset_id in token_ids:
            return outcomes[token_ids.index(asset_id)]
    logger.warning("gamma cache has no market containing token {}", asset_id)
    return None


def _check_gamma(cache_dir: Path, asset_id: str, expected: str, slug: str, outcome: str) -> None:
    """Raise when a cached Gamma market places the token on the wrong side."""
    actual = _gamma_outcome(cache_dir, asset_id)
    if actual is not None and actual != expected:
        raise ValueError(
            f"gamma Yes/No mismatch for {slug} {outcome} token {asset_id}: "
            f"expected {expected}, got {actual}"
        )


def _build_mapping(
    toml_dir: Path,
    audit_path: Path,
    gamma_cache_dir: Path,
) -> dict[str, dict[str, _OutcomeAssets]]:
    """Map each kept game outcome to labelled PM/HL YES and NO assets."""
    labels, cross, same = _toml_maps(toml_dir)
    audit_assets = _load_audit_assets(audit_path)
    mapping: dict[str, dict[str, _OutcomeAssets]] = {}
    used_hl: dict[str, str] = {}
    for slug in KEPT_SLUGS:
        pm_yes_by_outcome: dict[str, str] = {}
        for (venue, asset), name in labels.items():
            if (
                venue != "polymarket"
                or asset not in audit_assets[slug]
                or not name.endswith(" YES")
            ):
                continue
            slot = name[: -len(" YES")]
            if slot not in SLOT_BY_LABEL:
                continue
            outcome = SLOT_BY_LABEL[slot]
            if outcome in pm_yes_by_outcome:
                raise ValueError(f"duplicate PM YES for {slug} {outcome}: {asset}")
            pm_yes_by_outcome[outcome] = asset
        outcomes: dict[str, _OutcomeAssets] = {}
        for outcome in OUTCOMES:
            pm_yes = pm_yes_by_outcome.get(outcome)
            if pm_yes is None:
                raise ValueError(f"no labelled PM YES asset for {slug} {outcome} in toml pairs")
            pm_no = same.get(pm_yes)
            hl_no = cross.get(pm_yes)
            hl_yes = same.get(hl_no) if hl_no is not None else None
            if pm_no is None or hl_no is None or hl_yes is None:
                raise ValueError(f"incomplete toml pair chain for {slug} {outcome} PM YES {pm_yes}")
            slot = next(key for key, value in SLOT_BY_LABEL.items() if value == outcome)
            expected = {
                ("polymarket", pm_yes): f"{slot} YES",
                ("polymarket", pm_no): f"{slot} NO",
                ("hyperliquid", hl_yes): f"{slot} YES",
                ("hyperliquid", hl_no): f"{slot} NO",
            }
            for key, want in expected.items():
                if labels.get(key) != want:
                    raise ValueError(
                        f"label mismatch for {slug} {outcome} {key}: {labels.get(key)} != {want}"
                    )
            for hl_asset in (hl_yes, hl_no):
                if hl_asset in used_hl:
                    raise ValueError(
                        f"HL asset {hl_asset} reused for {slug} {outcome} (was {used_hl[hl_asset]})"
                    )
                used_hl[hl_asset] = f"{slug} {outcome}"
            _check_gamma(gamma_cache_dir, pm_yes, "Yes", slug, outcome)
            _check_gamma(gamma_cache_dir, pm_no, "No", slug, outcome)
            outcomes[outcome] = _OutcomeAssets(
                label_yes=f"{slot} YES",
                label_no=f"{slot} NO",
                polymarket_yes=pm_yes,
                polymarket_no=pm_no,
                hyperliquid_yes=hl_yes,
                hyperliquid_no=hl_no,
            )
        mapping[slug] = outcomes
        logger.info(
            "mapping {}: {}",
            slug,
            "; ".join(
                f"{outcome} PM_YES={mapping[slug][outcome].polymarket_yes} "
                f"HL_YES={mapping[slug][outcome].hyperliquid_yes}"
                for outcome in OUTCOMES
            ),
        )
    return mapping


def _asset_files(venue_dir: Path, asset_id: str, lo_ms: int, hi_ms: int) -> list[str]:
    """List an asset's parquet files in buckets overlapping the slice (plus slack)."""
    files: list[str] = []
    for path in sorted(venue_dir.glob(f"bucket=*/asset_id={asset_id}/*.parquet")):
        bucket = next(
            (part.removeprefix("bucket=") for part in path.parts if part.startswith("bucket=")), ""
        )
        try:
            bucket_start = datetime.strptime(bucket, "%Y-%m-%dT%H-%M").replace(tzinfo=UTC)
        except ValueError:
            files.append(str(path))
            continue
        bucket_ms = int(bucket_start.timestamp() * 1000)
        if lo_ms - BUCKET_PRUNE_SLACK_MS <= bucket_ms <= hi_ms + BUCKET_PRUNE_SLACK_MS:
            files.append(str(path))
    return files


def _float_or_none(value: object) -> float | None:
    """Convert a Decimal/int/float/str level field to float, else None."""
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (int, float, str)):
        return float(value)
    return None


def _levels(
    raw: collections.abc.Iterable[object] | None, *, descending: bool
) -> tuple[tuple[float, float], ...]:
    """Convert raw polars level structs to sorted (price, size) tuples."""
    if raw is None:
        return ()
    levels: list[tuple[float, float]] = []
    for level in raw:
        if not isinstance(level, dict):
            continue
        price = _float_or_none(level.get("price"))
        size = _float_or_none(level.get("size"))
        if price is not None and size is not None:
            levels.append((price, size))
    levels.sort(key=lambda item: item[0], reverse=descending)
    return tuple(levels)


def _load_books(venue_dir: Path, asset_id: str, lo_ms: int, hi_ms: int) -> list[_BookRow]:
    """Load sorted book rows for one asset with timestamps in [lo_ms, hi_ms]."""
    files = _asset_files(venue_dir, asset_id, lo_ms, hi_ms)
    if not files:
        logger.warning("no book files for asset {} under {}", asset_id, venue_dir)
        return []
    frame = (
        pl.scan_parquet(files)
        .select(["timestamp_ms", "received_ts_ms", "seq_id", "bids", "asks"])
        .filter((pl.col("timestamp_ms") >= lo_ms) & (pl.col("timestamp_ms") <= hi_ms))
        .sort(["timestamp_ms", "received_ts_ms", "seq_id"])
        .collect()
    )
    return [
        _BookRow(
            ts_ms=int(row["timestamp_ms"]),
            bids=_levels(row["bids"], descending=True),
            asks=_levels(row["asks"], descending=False),
        )
        for row in frame.iter_rows(named=True)
    ]


def _load_timestamps(venue_dir: Path, asset_id: str, lo_ms: int, hi_ms: int) -> list[int]:
    """Load sorted timestamps only for one asset in [lo_ms, hi_ms]."""
    files = _asset_files(venue_dir, asset_id, lo_ms, hi_ms)
    if not files:
        return []
    stamps = (
        pl.scan_parquet(files)
        .select("timestamp_ms")
        .filter((pl.col("timestamp_ms") >= lo_ms) & (pl.col("timestamp_ms") <= hi_ms))
        .collect()["timestamp_ms"]
        .to_list()
    )
    return sorted(int(value) for value in stamps)


def _rel_s(ts_ms: int | None, ko_ms: int) -> str:
    """Render a timestamp offset from kickoff in seconds for logging."""
    return "none" if ts_ms is None else f"{(ts_ms - ko_ms) / 1000:.1f}s"


def _coverage_gate(
    slug: str,
    venue: str,
    outcome: str,
    label: str,
    asset_id: str,
    stamps: list[int],
    ko_ms: int,
) -> bool:
    """Log first/last slice timestamps and the pre/post coverage gate for one asset."""
    first = stamps[0] if stamps else None
    last = stamps[-1] if stamps else None
    has_pre = first is not None and first <= ko_ms + T_MIN_S * 1000
    has_post = last is not None and last >= ko_ms + T_MAX_S * 1000 - 300_000
    passed = has_pre and has_post
    message = (
        f"coverage {slug} {venue} {outcome} {label} asset={asset_id} rows={len(stamps)} "
        f"first={_rel_s(first, ko_ms)} last={_rel_s(last, ko_ms)} pass={passed}"
    )
    if passed:
        logger.info(message)
    else:
        logger.warning(
            "{} (has_book<=-600s={} last>='+300s={} first_ms={} last_ms={})",
            message,
            has_pre,
            has_post,
            first,
            last,
        )
    return passed


def _buy_slip(
    asks: tuple[tuple[float, float], ...],
    target: float,
    best_ask: float | None,
) -> _SlipEntry:
    """Walk asks spending target USD and return average price and slippage."""
    spent = 0.0
    shares = 0.0
    for price, size in asks:
        if price <= 0 or size <= 0 or spent >= target:
            continue
        take = min(target - spent, price * size)
        spent += take
        shares += take / price
    if shares <= 0 or best_ask is None:
        return _SlipEntry(avg=None, slip=None, filled=_r6(spent) if spent else 0.0, ok=False)
    avg = spent / shares
    return _SlipEntry(
        avg=_r6(avg),
        slip=_r6(avg - best_ask),
        filled=_r6(spent),
        ok=spent >= target - EPS,
    )


def _sell_slip(
    bids: tuple[tuple[float, float], ...],
    target: float,
    best_bid: float | None,
) -> _SlipEntry:
    """Walk bids receiving target USD of proceeds and return average price and slippage."""
    proceeds = 0.0
    shares = 0.0
    for price, size in bids:
        if price <= 0 or size <= 0 or proceeds >= target:
            continue
        take = min(target - proceeds, price * size)
        proceeds += take
        shares += take / price
    if shares <= 0 or best_bid is None:
        return _SlipEntry(avg=None, slip=None, filled=_r6(proceeds) if proceeds else 0.0, ok=False)
    avg = proceeds / shares
    return _SlipEntry(
        avg=_r6(avg),
        slip=_r6(best_bid - avg),
        filled=_r6(proceeds),
        ok=proceeds >= target - EPS,
    )


def _empty_slip() -> _Slip:
    """Return all-unfilled slippage entries for an empty book."""
    empty_buy = _SlipEntry(avg=None, slip=None, filled=0.0, ok=False)
    return _Slip(
        buy={str(size): empty_buy for size in SLIP_SIZES},
        sell={str(size): empty_buy for size in SLIP_SIZES},
    )


def _compute(row: _BookRow | None) -> _Computed:
    """Compute mid, depth5 and slippage for one book row (or an empty book)."""
    if row is None:
        return _Computed(
            mid=None,
            best_bid=None,
            best_ask=None,
            depth5_bid=0.0,
            depth5_ask=0.0,
            bids=[],
            asks=[],
            slip=_empty_slip(),
        )
    best_bid = row.bids[0][0] if row.bids else None
    best_ask = row.asks[0][0] if row.asks else None
    if best_bid is not None and best_ask is not None:
        mid: float | None = (best_bid + best_ask) / 2
    else:
        mid = best_bid if best_bid is not None else best_ask
    if mid is None:
        depth5_bid = 0.0
        depth5_ask = 0.0
    else:
        depth5_bid = sum(size for price, size in row.bids if price >= mid - DEPTH_BAND - EPS)
        depth5_ask = sum(size for price, size in row.asks if price <= mid + DEPTH_BAND + EPS)
    return _Computed(
        mid=_r6(mid) if mid is not None else None,
        best_bid=_r6(best_bid) if best_bid is not None else None,
        best_ask=_r6(best_ask) if best_ask is not None else None,
        depth5_bid=_r6(depth5_bid),
        depth5_ask=_r6(depth5_ask),
        bids=[[_r6(price), _r6(size)] for price, size in row.bids],
        asks=[[_r6(price), _r6(size)] for price, size in row.asks],
        slip=_Slip(
            buy={str(size): _buy_slip(row.asks, float(size), best_ask) for size in SLIP_SIZES},
            sell={str(size): _sell_slip(row.bids, float(size), best_bid) for size in SLIP_SIZES},
        ),
    )


def _frames_for(rows: list[_BookRow], ko_ms: int) -> list[_Frame]:
    """Build held-last frames at t=-600..600 step 5s via bisect on row timestamps."""
    stamps = [row.ts_ms for row in rows]
    cache: dict[int, _Computed] = {-1: _compute(None)}
    frames: list[_Frame] = []
    for t in range(T_MIN_S, T_MAX_S + 1, FRAME_STEP_S):
        index = bisect.bisect_right(stamps, ko_ms + t * 1000) - 1
        computed = cache.get(index)
        if computed is None:
            computed = _compute(rows[index])
            cache[index] = computed
        frames.append(
            _Frame(
                t=t,
                ts_ms=rows[index].ts_ms if index >= 0 else None,
                mid=computed.mid,
                best_bid=computed.best_bid,
                best_ask=computed.best_ask,
                depth5_bid=computed.depth5_bid,
                depth5_ask=computed.depth5_ask,
                bids=computed.bids,
                asks=computed.asks,
                slip=computed.slip,
            )
        )
    return frames


def _in_window(t: int, lo: int, hi: int, lo_inclusive: bool, hi_inclusive: bool) -> bool:
    """Return whether frame offset t falls in one summary window."""
    above_lo = t >= lo if lo_inclusive else t > lo
    below_hi = t <= hi if hi_inclusive else t < hi
    return above_lo and below_hi


def _summary_rows(
    game: _Game,
    venue: str,
    outcome: str,
    label: str,
    asset_id: str,
    frames: list[_Frame],
) -> list[dict[str, object]]:
    """Build the three window summary rows for one asset's frames."""
    rows: list[dict[str, object]] = []
    for name, lo, hi, lo_inclusive, hi_inclusive in WINDOWS:
        selected = [f for f in frames if _in_window(f.t, lo, hi, lo_inclusive, hi_inclusive)]
        slips = [
            entry.slip
            for f in selected
            if (entry := f.slip.buy["500"]).ok and entry.slip is not None
        ]
        rows.append(
            {
                "slug": game.slug,
                "title": game.title,
                "venue": venue,
                "outcome": outcome,
                "asset_id": asset_id,
                "label": label,
                "window": name,
                "n_frames": len(selected),
                "median_depth5_total": (
                    _r6(statistics.median([f.depth5_bid + f.depth5_ask for f in selected]))
                    if selected
                    else None
                ),
                "median_buy_slip_500": _r6(statistics.median(slips)) if slips else None,
                "n_ok_buy_500": len(slips),
                "n_empty_frames": sum(1 for f in selected if f.ts_ms is None),
            }
        )
    return rows


def _venue_frames(
    game: _Game,
    venue: str,
    venue_dir: Path,
    outcome_assets: dict[str, _OutcomeAssets],
    summary: list[dict[str, object]],
) -> _VenueFrames:
    """Build frames and summary rows for the YES assets of one venue and game."""
    lo_ms = game.ko_ms - SLICE_BEFORE_MS
    hi_ms = game.ko_ms + SLICE_AFTER_MS
    assets: dict[str, _AssetFrames] = {}
    for outcome in OUTCOMES:
        entry = outcome_assets[outcome]
        asset_id = entry.polymarket_yes if venue == "polymarket" else entry.hyperliquid_yes
        rows = _load_books(venue_dir, asset_id, lo_ms, hi_ms)
        _coverage_gate(
            game.slug,
            venue,
            outcome,
            entry.label_yes,
            asset_id,
            [r.ts_ms for r in rows],
            game.ko_ms,
        )
        no_asset = entry.polymarket_no if venue == "polymarket" else entry.hyperliquid_no
        _coverage_gate(
            game.slug,
            venue,
            outcome,
            entry.label_no,
            no_asset,
            _load_timestamps(venue_dir, no_asset, lo_ms, hi_ms),
            game.ko_ms,
        )
        frames = _frames_for(rows, game.ko_ms)
        assets[outcome] = _AssetFrames(asset_id=asset_id, label=entry.label_yes, frames=frames)
        summary.extend(_summary_rows(game, venue, outcome, entry.label_yes, asset_id, frames))
    return _VenueFrames(assets=assets)


def main(argv: list[str] | None = None) -> None:
    """Write per-game frame JSON files and the depth/slippage summary CSV."""
    parser = argparse.ArgumentParser(
        description="Extract 5s book frames around kickoff for the 11 kept games (PM vs HL YES)."
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("web/book-depth/public/data"),
        help="Directory for per-game JSON files (default: %(default)s)",
    )
    parser.add_argument(
        "--summary",
        type=Path,
        default=Path("analytics/book-depth-summary.csv"),
        help="Summary CSV path (default: %(default)s)",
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
    games = _load_games(args.games_csv)
    mapping = _build_mapping(args.toml_dir, args.audit_csv, args.gamma_cache_dir)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    summary: list[dict[str, object]] = []
    for slug in KEPT_SLUGS:
        game = games[slug]
        doc = _GameDoc(
            slug=game.slug,
            title=game.title,
            ko_utc=game.ko_utc,
            ko_ms=game.ko_ms,
            frame_step_s=FRAME_STEP_S,
            t_min_s=T_MIN_S,
            t_max_s=T_MAX_S,
            outcomes=list(OUTCOMES),
            venues={
                venue: _venue_frames(
                    game,
                    venue,
                    args.data_dir / f"venue={venue}",
                    mapping[slug],
                    summary,
                )
                for venue in ("polymarket", "hyperliquid")
            },
        )
        out_path = args.out_dir / f"{slug}.json"
        out_path.write_bytes(msgspec.json.encode(doc))
        logger.info("wrote {} ({} bytes)", out_path, out_path.stat().st_size)
    summary_df = pl.DataFrame(summary, schema=SUMMARY_SCHEMA)
    args.summary.parent.mkdir(parents=True, exist_ok=True)
    summary_df.write_csv(args.summary)
    logger.info("wrote {} ({} rows)", args.summary, summary_df.height)


if __name__ == "__main__":
    main()
