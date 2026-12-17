# ADR 011 — Halftime dataset + app mode rules

Status: accepted 2026-12-17 (human decision in spec 031 Part 2, D8-D12).

## Context

- Spec 031 Part 1 proved the halftime liquidity bump on 9 games, but
  `web/book-depth/` only animates KO-10m..KO+10m at 5s steps.
- Extending the existing frame JSONs to KO+100m at 5s would multiply each
  file ~6x and break footprints verified in spec 029/030 (241 frames,
  export pace 10fps ~24s).

## Decisions

- D8 Separate `ht-<slug>.json` datasets (30s step, t=0..6000s, 201 frames),
  same `GameData` contract incl. bids/asks/slip per frame; kickoff JSONs
  byte-identical.
- D9 HT mode games = the 9 with full KO..+100m coverage on both venues;
  `sea-ata-int-2026-11-22` (+74.7m) and `lal-get-mad-2026-11-22` (+59.7m)
  excluded (recorder cutoff, spec 031 Part 1).
- D10 Extraction reuses spec 029 semantics (held-last frames, `_compute`)
  with the spec 031 two-pass loader; per-asset coverage gate first <= KO
  and last >= KO+6000s-60s.
- D11 App gains a Kickoff/Halftime mode toggle; HT band 2400-4800s shaded
  on the three time-series panels; kickoff mode unchanged.
- D12 Export mechanics unchanged; HT filename segment `-ht-`.

## Consequences

- HT frames are 6x coarser than kickoff frames: short-lived book flickers
  inside a 30s step are invisible, acceptable for a 100-minute window.
- Two datasets per game (kickoff + HT) double the public data footprint
  for 9 games (~2x 1.8MB at 5s/241f vs ~1.5MB at 30s/201f — similar).
- Games without HT coverage remain kickoff-only; the selector must not
  offer them in HT mode (no 404-driven empty state).
