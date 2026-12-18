# ADR 003 — Book depth animation (spec 029 Part 2)

Status: accepted 2026-12-17 (human decisions D7-D12 in spec 029).

## Context

- Claim: liquidity dries up once a match starts. Book data exists for both
  venues in `data/book/venue={polymarket,hyperliquid}` (dense Book rows).
- 5 games pass the spec 029 pre-KO coverage rule on Polymarket.

## Decisions

- D7 Compare Polymarket vs Hyperliquid outcome per game+slot, synced clock.
- D8 Scope = the 5 kept games; HL coverage in-window gated per asset.
- D9 Slippage = buy $X walk asks + sell $X walk bids, X in {10,100,500,1000};
  insufficient depth flagged (max fillable), never extrapolated.
- D10 Frames every 5s over [-600s,+600s] rel. KO; frame = last book at/before
  frame time (hold-last, no interpolation).
- D11 Vue 3 + Vite + TS + Canvas static app; Framer Motion is React-only, so
  Vue Transition + one rAF clock instead. No chart/animation dependency.
- D12 Verify by build + agent-browser drive-through with screenshots.

## Consequences

- JSON frames are generated, committed under `web/book-depth/public/data/`
  (gitignore exception); regeneration via `script.book_audit.frames`.
- Visualization shows evidence; conclusion on the claim waits for human
  checkpoint (spec 029 Task 9).
