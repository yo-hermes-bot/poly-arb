"""Audit Polymarket book coverage in the 30 minutes before Gamma kickoff."""

import argparse
import re
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Final

import httpx
import msgspec
import polars as pl
from loguru import logger

GAMMA_BASE_URL: Final[str] = "https://gamma-api.polymarket.com"
"""Gamma API base URL for market discovery."""

GAMMA_MARKETS_PATH: Final[str] = "/markets"
"""Gamma endpoint returning closed markets for a clob token id."""

BUCKET_MS: Final[int] = 300_000
"""Width in milliseconds of one pre-kickoff coverage bucket (5 minutes)."""

MIN_PRE_KO_BUCKETS: Final[int] = 6
"""Distinct pre-kickoff 5-minute buckets required to pass (30 minutes)."""

TIMEOUT_S: Final[float] = 20.0
"""Per-request Gamma HTTP timeout in seconds."""

MAX_ATTEMPTS: Final[int] = 3
"""Gamma fetch attempts per token (at most two retries)."""

META_SCHEMA: dict[str, pl.DataType] = {
    "asset_id": pl.String(),
    "event_slug": pl.String(),
    "event_title": pl.String(),
    "market_question": pl.String(),
    "group_item_title": pl.String(),
    "condition_id": pl.String(),
    "ko_ms": pl.Int64(),
    "game_start_time_utc": pl.String(),
    "ko_source": pl.String(),
    "found": pl.Boolean(),
}
"""Per-token Gamma metadata frame schema."""

TOKEN_SCHEMA: dict[str, pl.DataType] = {
    "asset_id": pl.String(),
    "event_slug": pl.String(),
    "event_title": pl.String(),
    "market_question": pl.String(),
    "group_item_title": pl.String(),
    "condition_id": pl.String(),
    "game_start_time_utc": pl.String(),
    "ko_source": pl.String(),
    "first_book_ts_utc": pl.String(),
    "last_pre_ko_ts_utc": pl.String(),
    "pre_ko_rows": pl.Int64(),
    "n_buckets_pre": pl.Int64(),
    "pass_30m": pl.Boolean(),
    "found": pl.Boolean(),
}
"""Per-token audit report schema."""

GAME_SCHEMA: dict[str, pl.DataType] = {
    "event_slug": pl.String(),
    "event_title": pl.String(),
    "game_start_time_utc": pl.String(),
    "n_tokens": pl.Int64(),
    "n_passing_tokens": pl.Int64(),
    "max_n_buckets_pre": pl.Int64(),
    "kept_any_pass": pl.Boolean(),
}
"""Per-game audit report schema."""


class GammaEvent(msgspec.Struct, forbid_unknown_fields=False):
    """Gamma event fields embedded in a market."""

    slug: str | None = None
    title: str | None = None
    end_date: str | None = msgspec.field(name="endDate", default=None)


class GammaMarket(msgspec.Struct, forbid_unknown_fields=False):
    """Gamma market fields needed for the pre-game audit."""

    question: str | None = None
    group_item_title: str | None = msgspec.field(name="groupItemTitle", default=None)
    condition_id: str | None = msgspec.field(name="conditionId", default=None)
    clob_token_ids: str | None = msgspec.field(name="clobTokenIds", default=None)
    game_start_time: str | None = msgspec.field(name="gameStartTime", default=None)
    end_date: str | None = msgspec.field(name="endDate", default=None)
    events: list[GammaEvent] = msgspec.field(default_factory=list)


class TokenMeta(msgspec.Struct, frozen=True):
    """Gamma kickoff metadata resolved for one token."""

    asset_id: str
    event_slug: str
    event_title: str
    market_question: str
    group_item_title: str
    condition_id: str
    ko_ms: int | None
    ko_utc: str
    ko_source: str
    found: bool
    clob_match: bool
    cache_missing: bool


def _parse_utc(raw: str) -> datetime | None:
    """Parse one Gamma timestamp into an aware UTC datetime."""
    text = raw.strip()
    if not text:
        return None
    candidates = [text]
    if text.endswith("Z"):
        candidates.append(text[:-1] + "+00:00")
    parsed: datetime | None = None
    for candidate in candidates:
        for variant in (candidate, re.sub(r"([+-]\d{2})$", r"\1:00", candidate)):
            try:
                parsed = datetime.fromisoformat(variant)
            except ValueError:
                continue
            break
        if parsed is not None:
            break
    if parsed is None:
        try:
            parsed = datetime.strptime(text, "%Y-%m-%d %H:%M:%S%z")
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _iso_z(value: datetime) -> str:
    """Render an aware datetime as an ISO 8601 UTC string with a Z suffix."""
    aware = value.astimezone(UTC)
    timespec = "milliseconds" if aware.microsecond else "seconds"
    return aware.isoformat(timespec=timespec).replace("+00:00", "Z")


def _iso_z_ms(value: int | None) -> str | None:
    """Render epoch milliseconds as an ISO 8601 UTC string, or None."""
    if value is None:
        return None
    seconds, remainder = divmod(value, 1000)
    moment = datetime.fromtimestamp(seconds, tz=UTC).replace(microsecond=remainder * 1000)
    return _iso_z(moment)


def _int_or_none(value: int | str | None) -> int | None:
    """Return value as an int, or None when it is missing."""
    return int(value) if value is not None else None


def _str_or_none(value: object) -> str | None:
    """Return value as a non-empty string, or None when it is missing or empty."""
    if value is None:
        return None
    text = str(value)
    return text or None


def _token_ids(raw: str | None) -> list[str]:
    """Decode a clobTokenIds field that carries a JSON array as a string."""
    if not raw:
        return []
    try:
        return msgspec.json.decode(raw, type=list[str])
    except (msgspec.DecodeError, msgspec.ValidationError) as exc:
        logger.warning("clobTokenIds is not a JSON string array: {}", exc)
        return []


def _select_market(markets: list[GammaMarket], asset_id: str) -> GammaMarket | None:
    """Return the first market whose clobTokenIds contain the token."""
    for market in markets:
        if asset_id in _token_ids(market.clob_token_ids):
            return market
    return None


def _not_found(asset_id: str, cache_missing: bool) -> TokenMeta:
    """Return empty Gamma metadata for a token with no matching market."""
    return TokenMeta(
        asset_id=asset_id,
        event_slug="",
        event_title="",
        market_question="",
        group_item_title="",
        condition_id="",
        ko_ms=None,
        ko_utc="",
        ko_source="",
        found=False,
        clob_match=False,
        cache_missing=cache_missing,
    )


def _meta_for_market(asset_id: str, market: GammaMarket) -> TokenMeta:
    """Resolve slug, question and kickoff for the market containing a token."""
    event = market.events[0] if market.events else None
    ko_raw = ""
    ko_source = ""
    if market.game_start_time:
        ko_raw = market.game_start_time
        ko_source = "gameStartTime"
    elif market.end_date:
        ko_raw = market.end_date
        ko_source = "endDate"
    elif event is not None and event.end_date:
        ko_raw = event.end_date
        ko_source = "endDate"
    kickoff = _parse_utc(ko_raw) if ko_raw else None
    if ko_raw and kickoff is None:
        logger.warning("unparseable kickoff for token {}: {!r}", asset_id, ko_raw)
    return TokenMeta(
        asset_id=asset_id,
        event_slug=event.slug if event is not None and event.slug else "",
        event_title=event.title if event is not None and event.title else "",
        market_question=market.question or "",
        group_item_title=market.group_item_title or "",
        condition_id=market.condition_id or "",
        ko_ms=round(kickoff.timestamp() * 1000) if kickoff is not None else None,
        ko_utc=_iso_z(kickoff) if kickoff is not None else "",
        ko_source=ko_source,
        found=True,
        clob_match=True,
        cache_missing=False,
    )


def _load_token_metas(asset_ids: list[str], cache_dir: Path) -> list[TokenMeta]:
    """Load per-token Gamma metadata from the cache, never failing the whole run."""
    metas: list[TokenMeta] = []
    for asset_id in asset_ids:
        cache_path = cache_dir / f"{asset_id}.json"
        if not cache_path.is_file():
            metas.append(_not_found(asset_id, cache_missing=True))
            continue
        try:
            markets = msgspec.json.decode(cache_path.read_bytes(), type=list[GammaMarket])
        except (OSError, msgspec.DecodeError, msgspec.ValidationError) as exc:
            logger.warning("unreadable Gamma cache for token {}: {}", asset_id, exc)
            metas.append(_not_found(asset_id, cache_missing=True))
            continue
        market = _select_market(markets, asset_id)
        if market is None:
            logger.warning(
                "no Gamma market containing token {} in cache (token_in_clob mismatch)",
                asset_id,
            )
            metas.append(_not_found(asset_id, cache_missing=False))
            continue
        metas.append(_meta_for_market(asset_id, market))
    return metas


def _fetch_cached(client: httpx.Client, asset_id: str, cache_path: Path) -> bool:
    """Fetch one closed Gamma market into the cache unless already cached."""
    if cache_path.is_file() and cache_path.stat().st_size > 0:
        return True
    last_error = ""
    for attempt in range(MAX_ATTEMPTS):
        try:
            response = client.get(
                f"{GAMMA_BASE_URL}{GAMMA_MARKETS_PATH}",
                params={"clob_token_ids": asset_id, "closed": "true"},
                timeout=TIMEOUT_S,
            )
        except httpx.HTTPError as exc:
            last_error = f"{type(exc).__name__}: {exc}"
        else:
            if response.status_code == 200:
                cache_path.write_bytes(response.content)
                return True
            last_error = f"HTTP {response.status_code}"
            if response.status_code not in {408, 425, 429} and response.status_code < 500:
                break
        if attempt < MAX_ATTEMPTS - 1:
            time.sleep(2.0**attempt)
    logger.warning("Gamma fetch failed for token {}: {}", asset_id, last_error)
    return False


def _ensure_cache(asset_ids: list[str], cache_dir: Path, offline: bool) -> None:
    """Populate the Gamma cache online, or only report gaps when offline."""
    if offline:
        for asset_id in asset_ids:
            if not (cache_dir / f"{asset_id}.json").is_file():
                logger.warning("offline: missing Gamma cache for token {}", asset_id)
        return
    cache_dir.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=TIMEOUT_S) as client:
        for asset_id in asset_ids:
            _fetch_cached(client, asset_id, cache_dir / f"{asset_id}.json")


def _token_meta_frame(metas: list[TokenMeta]) -> pl.DataFrame:
    """Build the per-token Gamma metadata frame."""
    return pl.DataFrame(
        {
            "asset_id": [meta.asset_id for meta in metas],
            "event_slug": [meta.event_slug or None for meta in metas],
            "event_title": [meta.event_title or None for meta in metas],
            "market_question": [meta.market_question or None for meta in metas],
            "group_item_title": [meta.group_item_title or None for meta in metas],
            "condition_id": [meta.condition_id or None for meta in metas],
            "ko_ms": [meta.ko_ms for meta in metas],
            "game_start_time_utc": [meta.ko_utc or None for meta in metas],
            "ko_source": [meta.ko_source or None for meta in metas],
            "found": [meta.found for meta in metas],
        },
        schema=META_SCHEMA,
    )


def _audit_tokens(metas: list[TokenMeta], book_lf: pl.LazyFrame) -> pl.DataFrame:
    """Join book timestamps to token kickoffs and apply the 30-minute rule."""
    overall_lf = book_lf.group_by("asset_id").agg(
        pl.col("timestamp_ms").min().alias("first_ts_ms"),
        pl.col("timestamp_ms").max().alias("_overall_max_ts_ms"),
        pl.len().cast(pl.Int64).alias("_overall_rows"),
    )
    meta_df = _token_meta_frame(metas)
    token_lf = meta_df.lazy().select(["asset_id", "ko_ms"])
    pre_lf = (
        book_lf.join(token_lf, on="asset_id", how="inner")
        .filter(pl.col("ko_ms").is_not_null() & (pl.col("timestamp_ms") < pl.col("ko_ms")))
        .with_columns((pl.col("timestamp_ms") // BUCKET_MS).alias("bucket_epoch"))
        .group_by("asset_id")
        .agg(
            pl.col("timestamp_ms").max().alias("last_pre_ts_ms"),
            pl.len().cast(pl.Int64).alias("pre_ko_rows"),
            pl.col("bucket_epoch").n_unique().cast(pl.Int64).alias("n_buckets_pre"),
        )
    )
    joined = (
        meta_df.lazy()
        .join(overall_lf, on="asset_id", how="left")
        .join(pre_lf, on="asset_id", how="left")
        .with_columns(
            pl.col("pre_ko_rows").fill_null(0).cast(pl.Int64),
            pl.col("n_buckets_pre").fill_null(0).cast(pl.Int64),
        )
        .sort("asset_id")
        .collect()
    )
    asset_ids: list[str] = []
    event_slugs: list[str | None] = []
    event_titles: list[str | None] = []
    questions: list[str | None] = []
    group_items: list[str | None] = []
    condition_ids: list[str | None] = []
    kickoffs: list[str | None] = []
    sources: list[str | None] = []
    first_times: list[str | None] = []
    last_pre_times: list[str | None] = []
    pre_rows: list[int] = []
    buckets_pre: list[int] = []
    passes: list[bool] = []
    founds: list[bool] = []
    for row in joined.iter_rows(named=True):
        n_buckets = _int_or_none(row["n_buckets_pre"]) or 0
        found = bool(row["found"])
        asset_ids.append(str(row["asset_id"]))
        event_slugs.append(_str_or_none(row["event_slug"]))
        event_titles.append(_str_or_none(row["event_title"]))
        questions.append(_str_or_none(row["market_question"]))
        group_items.append(_str_or_none(row["group_item_title"]))
        condition_ids.append(_str_or_none(row["condition_id"]))
        kickoffs.append(_str_or_none(row["game_start_time_utc"]))
        sources.append(_str_or_none(row["ko_source"]))
        first_times.append(_iso_z_ms(_int_or_none(row["first_ts_ms"])))
        last_pre_times.append(_iso_z_ms(_int_or_none(row["last_pre_ts_ms"])))
        pre_rows.append(_int_or_none(row["pre_ko_rows"]) or 0)
        buckets_pre.append(n_buckets)
        passes.append(found and n_buckets >= MIN_PRE_KO_BUCKETS)
        founds.append(found)
    return pl.DataFrame(
        {
            "asset_id": asset_ids,
            "event_slug": event_slugs,
            "event_title": event_titles,
            "market_question": questions,
            "group_item_title": group_items,
            "condition_id": condition_ids,
            "game_start_time_utc": kickoffs,
            "ko_source": sources,
            "first_book_ts_utc": first_times,
            "last_pre_ko_ts_utc": last_pre_times,
            "pre_ko_rows": pre_rows,
            "n_buckets_pre": buckets_pre,
            "pass_30m": passes,
            "found": founds,
        },
        schema=TOKEN_SCHEMA,
    )


def _games_frame(token_df: pl.DataFrame) -> pl.DataFrame:
    """Roll the per-token audit up to one row per event slug."""
    games_lf = (
        token_df.lazy()
        .filter(pl.col("event_slug").is_not_null())
        .sort(["event_slug", "game_start_time_utc", "asset_id"])
        .group_by("event_slug", maintain_order=True)
        .agg(
            pl.col("event_title").first().alias("event_title"),
            pl.col("game_start_time_utc").first().alias("game_start_time_utc"),
            pl.len().cast(pl.Int64).alias("n_tokens"),
            pl.col("pass_30m").sum().cast(pl.Int64).alias("n_passing_tokens"),
            pl.col("n_buckets_pre").max().cast(pl.Int64).alias("max_n_buckets_pre"),
            pl.col("pass_30m").any().alias("kept_any_pass"),
        )
        .select(
            pl.col("event_slug").cast(pl.String()),
            pl.col("event_title").cast(pl.String()),
            pl.col("game_start_time_utc").cast(pl.String()),
            pl.col("n_tokens").cast(pl.Int64()),
            pl.col("n_passing_tokens").cast(pl.Int64()),
            pl.col("max_n_buckets_pre").cast(pl.Int64()),
            pl.col("kept_any_pass").cast(pl.Boolean()),
        )
        .sort("event_slug")
    )
    return games_lf.collect().cast(pl.Schema(GAME_SCHEMA))


def _summarize(token_df: pl.DataFrame, games_df: pl.DataFrame, metas: list[TokenMeta]) -> None:
    """Log token and game counts, kept games, and anomalies."""
    passing = token_df.filter(pl.col("pass_30m")).height
    kept = games_df.filter(pl.col("kept_any_pass"))
    logger.info(
        "tokens={} games={} passing_tokens={} kept_games={}",
        token_df.height,
        games_df.height,
        passing,
        kept.height,
    )
    for row in kept.iter_rows(named=True):
        logger.info(
            "kept game {} | {} | KO {} | passing {}/{} | max buckets pre-KO {}",
            row["event_slug"],
            row["event_title"],
            row["game_start_time_utc"],
            row["n_passing_tokens"],
            row["n_tokens"],
            row["max_n_buckets_pre"],
        )
    dropped = games_df.filter(~pl.col("kept_any_pass"))
    dropped_slugs = [str(value) for value in dropped["event_slug"].to_list()]
    logger.info(
        "dropped games ({}) : {}",
        dropped.height,
        ", ".join(dropped_slugs) if dropped_slugs else "(none)",
    )
    not_found = [meta.asset_id for meta in metas if not meta.found]
    if not_found:
        logger.warning(
            "tokens without Gamma match (found=false): count={} asset_ids={}",
            len(not_found),
            ",".join(not_found),
        )
    missing_cache = [meta.asset_id for meta in metas if meta.cache_missing]
    if missing_cache:
        logger.warning(
            "tokens with missing Gamma cache: count={} asset_ids={}",
            len(missing_cache),
            ",".join(missing_cache),
        )
    mismatched = [
        meta.asset_id
        for meta in metas
        if not meta.found and not meta.clob_match and not meta.cache_missing
    ]
    if mismatched:
        logger.warning(
            "tokens with no containing Gamma market (token_in_clob mismatch): count={} "
            "asset_ids={}",
            len(mismatched),
            ",".join(mismatched),
        )
    fallback = [meta.asset_id for meta in metas if meta.found and meta.ko_source == "endDate"]
    if fallback:
        logger.warning(
            "tokens using endDate fallback kickoff: count={} asset_ids={}",
            len(fallback),
            ",".join(fallback),
        )
    multi_ko = (
        token_df.filter(pl.col("event_slug").is_not_null())
        .group_by("event_slug")
        .agg(pl.col("game_start_time_utc").n_unique().alias("n_kos"))
        .filter(pl.col("n_kos") > 1)
        .sort("event_slug")
    )
    for row in multi_ko.iter_rows(named=True):
        logger.warning(
            "slug {} has {} distinct kickoffs",
            row["event_slug"],
            row["n_kos"],
        )


def main(argv: list[str] | None = None) -> None:
    """Run the book pre-game audit and write the token and game reports."""
    parser = argparse.ArgumentParser(
        description="Audit book coverage before Gamma gameStartTime per token and game."
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path("data/book/venue=polymarket"),
        help="Hive directory of book parquet files (default: %(default)s)",
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path("/tmp/opencode/book_start_audit/gamma_raw"),
        help="Directory holding cached Gamma responses (default: %(default)s)",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("analytics"),
        help="Directory for the audit CSV reports (default: %(default)s)",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Read only the Gamma cache; missing cache rows become found=false.",
    )
    args = parser.parse_args(argv)
    book_lf = pl.scan_parquet(str(args.data_dir / "**/*.parquet"), hive_partitioning=True).select(
        ["asset_id", "timestamp_ms"]
    )
    asset_series = book_lf.select("asset_id").unique().sort("asset_id").collect()["asset_id"]
    asset_ids = [str(value) for value in asset_series.to_list()]
    _ensure_cache(asset_ids, args.cache_dir, args.offline)
    metas = _load_token_metas(asset_ids, args.cache_dir)
    token_df = _audit_tokens(metas, book_lf)
    games_df = _games_frame(token_df)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    token_path = args.out_dir / "book-pregame-audit.csv"
    games_path = args.out_dir / "book-pregame-audit-games.csv"
    token_df.write_csv(token_path)
    games_df.write_csv(games_path)
    logger.info(
        "wrote {} ({} rows) and {} ({} rows)",
        token_path,
        token_df.height,
        games_path,
        games_df.height,
    )
    _summarize(token_df, games_df, metas)


if __name__ == "__main__":
    main()
