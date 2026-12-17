# ADR 010 — Halftime liquidity review rules

Status: accepted 2026-12-17 (human decisions D1-D7 in spec 031).

## Context

- Claim under review: liquidity returns during the end of the first half /
  half-time and disappears after the second half starts.
- Our books carry no half-time timestamp and no goal/event markers; the
  only clock available is Gamma `gameStartTime` (KO).
- Prior work (spec 029) measured liquidity only in KO-10m..KO+10m
  (`depth5` = sizes within 5c of mid, 5s held-last frames). The halftime
  window needs the same metric over a much later slice.

## Decisions

- D1 Review window = KO+40m..KO+80m, covering the last ~5 min of the first
  half, stoppage, the ~15 min break, and the restart.
- D2 Headline set = the 9 of 11 spec-029 kept games whose books span the
  full window on both venues; the other 2 games (`sea-ata-int-2026-11-22`
  ends KO+74.7m, `lal-get-mad-2026-11-22` ends KO+59.7m, a recorder cutoff
  at ~21:00Z on 2026-11-22) appear only flagged `covered=false`.
- D3 Liquidity = median `depth5_total` (bid+ask within 5c of mid) over 5s
  held-last frames per 5-min bin; median spread¢ secondary. Held-last
  semantics inherited from spec 029 (never interpolated).
- D4 Baselines: W_pre = KO+5..35m (first-half in-play), W_post = KO+85..105m
  (second-half in-play, truncated at coverage per bin).
- D5 Verdict pre-registered before seeing results: SUPPORTED iff pooled
  W_ht (40..80m) median depth5 beats both baselines; PARTIAL iff it beats
  exactly one; NOT SUPPORTED iff neither. Pooled = median of per-asset bin
  medians (equal weight per asset), per venue. Per-game directions reported.
- D6 Coverage gate per asset/bin (first row <= bin start and last row
  >= bin end - 60s); excluded bins flagged, never filled across gaps.
- D7 Read-only parquet scans; no data mutation, no transactions.

## Consequences

- The 40..80m window is a smeared proxy: stoppage time varies by game, so
  the break/restart boundaries inside the window differ per game. The
  5-min pooled profile localizes any bump only to ~5 min resolution.
- Row-count density dips around KO+50..60m in several games (the break
  itself); depth medians on held-last frames are unaffected by update
  frequency as long as gaps stay <= ~1 min (verified <= 63s in-window).
- Verdict applies per venue (PM vs HL separately); a split verdict is a
  finding, not a schema break.

## Outcome (2026-12-17, spec 031 results)

- D5 verdict: **SUPPORTED on both venues.** Pooled median depth5_total:
  PM 90,400 (W_pre) → 144,646 (W_ht) → 74,521 (W_post); HL 773 → 1,570 →
  757. HL spread narrows in W_ht (3.24c → 2.55c → 3.23c); PM spread is
  tick-pinned at 1.00c throughout.
- Profile shape: elevation from bin 35-45 (late first half), peak in bins
  50-60 (the break), sharp drop at bin 65 — consistent with "returns for
  half-time, gone after the restart", not merely a late-half effect.
- Per-game: PM ht>both baselines in 8/9 games; HL ht>post in 9/9,
  ht>pre in 6/9.
