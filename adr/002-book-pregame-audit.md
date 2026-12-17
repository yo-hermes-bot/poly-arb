# ADR 002 — Book pre-game coverage audit rules

Status: accepted 2026-12-17 (human decisions D1-D6 in spec 029).

## Context

- `data/book/venue=polymarket` is the dense reconstructed book (20.7M rows);
  `data/polymarket_book` holds only raw snapshots (86,778 rows).
- Historical games are closed on Gamma; `GET /markets?clob_token_ids=...`
  returns `[]` unless `closed=true`.
- Pull sessions often start minutes before or after kickoff.

## Decisions

- D1 Source = `data/book/venue=polymarket`, keyed by `timestamp_ms`.
- D2 Pass = >= 6 distinct pre-KO 5-min buckets containing books (gaps allowed).
- D3 Game kept if any of its 6 tokens (3 markets x YES/NO) passes.
- D4 Kickoff = Gamma `gameStartTime`, else `endDate` (flagged).
- D5 Token -> game via Gamma market `events[0]` slug; toml headers cross-checked.
- D6 Read-only Gamma GETs; raw responses cached for offline reproducibility.

## Consequences

- Kept set is a report, not a mutation of `data/`; downstream use gated on
  human checkpoint review (spec 029 Task 4).
