# 033 — Book-depth USD toggle for depth map + liquidity

Base branch: `spec/032-book-depth-grid-hyperframes` (book-depth exists only on the
029→030→031→032 stack, not on `main`; branch from the 032 tip, PR targets 032).

## Overall task

- Depth map and Liquidity ≤5c panels currently plot share counts (`Σ size`).
- Add one global **USD / Shares** toggle (default USD): USD value of a level is
  `price × size` (notional), cumulative for the depth map, summed within the
  existing mid±5c band for liquidity.
- No data regen: client-side from existing frame JSON (`bids`/`asks` carry
  `[price, size]`; USD = `price*size` per level). See ADR 014.

## Adjacent tasks

- HyperFrames `composition.js` hand-mirrors the draw code — out of scope here
  (video has no interactive toggle); follow-up if video should default to USD.
- `script/book_audit/frames.py` `depth5_*` stays shares (analytics CSVs keep
  their historical unit); only the web display toggles.
- Slippage/spread panels untouched (already $ sizes / cents).

## Decisions (ADR 014)

- D1 Default USD, toggle labelled USD/Shares in the transport row.
- D2 One toggle drives both panels + venue readouts (`liq ≤5c`, `liq≤5c bid/ask`,
  `depth5 bid/ask`) + summary Depth5 medians, so no two on-screen numbers for the
  same quantity carry different units.
- D3 Shares mode = legacy numbers exactly (`depth5_*` fields for depth5/summary;
  `Σ size` for liquidity). USD mode computes from levels: liquidity band is
  `price ≥ mid−0.05` (bids) / `price ≤ mid+0.05` (asks), USD depth5 uses the
  same band (definitionally the liquidity sum; frontend band omits backend EPS).
- D4 USD formatting reuses `formatSize` magnitude (`$1.2k`, `$840`); log-scale
  liquidity unchanged (`log10(v+1)` on the USD values).
- D5 Not persisted to localStorage (unlike theme) — reload returns USD default.

## TODO

| # | Task | Reviewer criterion | Commit |
|---|------|--------------------|--------|
| 1 | This spec + ADR 014 | Files exist; base branch + touched-files table below | b52d148 |
| 2 | `draw.ts`: `SizeUnit`, USD level sums, `drawDepthMap`/`drawLiquidity`/`liquidityWithin5c` take unit, `$` tick labels | `grep SizeUnit web/book-depth/src/lib/draw.ts` hits; shares mode keeps old behaviour | b66d58f |
| 3 | `App.vue`: USD/Shares segmented toggle (default USD), watch redraw, readouts + panel subs + summary Depth5 follow unit | Toggle visible in transport row; flipping redraws both panels same frame | b66d58f |
| 4 | Verify offline: `tsc --noEmit` + `npm run build`; numeric spot-check USD = Σ price×size on a real frame vs shares | Commands pass; spot-check numbers recorded below | b66d58f, fix d68b10a |
| 5 | Push branch, open PR against `spec/032-book-depth-grid-hyperframes` (never merge to main) | PR URL recorded below (or blocked-reason if no gh auth) | — (blocked, see Results) |

## Touched files (verified against working tree)

| Path | Status |
|------|--------|
| `spec/033-book-depth-usd-toggle.md` | new (this file) |
| `adr/014-book-depth-usd-toggle.md` | new |
| `web/book-depth/src/lib/draw.ts` | exists — modified |
| `web/book-depth/src/lib/types.ts` | exists — modified (`SizeUnit` type) |
| `web/book-depth/src/App.vue` | exists — modified (toggle, readouts, subs, summary) |

## Verification commands (offline, one per line)

- `cd web/book-depth && ./node_modules/.bin/tsc --noEmit`
- `cd web/book-depth && npm run build`
- Spot-check (node): load `public/data/unl-esp-eng-2026-11-15.json`, first PM
  home_win frame; assert shares liq == `depth5_bid+depth5_ask` (±EPS) and
  USD liq == Σ price×size over same band, USD < shares.

## Results

- Task 4 (orchestrator + independent verifier subagent, both PASS):
  `tsc --noEmit` exit 0; `npm run build` exit 0 (vite, 18 modules, ~0.4s);
  `git diff --check` clean.
- Spot-check PM `home_win` frame 0, `unl-esp-eng-2026-11-15.json` (mid 0.455):
  shares liq bid 155,549.55 / ask 686,533.99 / total 842,083.54 == `depth5`
  sum 842,083.54 (diff 0); USD liq bid $67,862.51 / ask $326,280.12 /
  total $394,142.63. Note: script recomputes from JSON (does not import
  `draw.ts`); draw path covered by diff review + typecheck/build.
- Verifier low defect fixed in d68b10a: draw-function unit defaults now `'usd'`
  (were `'shares'`; all App callers passed explicitly, so behaviour unchanged).
- Task 5: branch pushed (`spec/033-book-depth-usd-toggle`). PR blocked — no
  `gh` auth on this host (`gh auth login` required, same as spec 032 Task 8).
  Compare URL: https://github.com/yo-hermes-bot/poly-arb/compare/spec/032-book-depth-grid-hyperframes...spec/033-book-depth-usd-toggle
  Open the stacked PR against `spec/032-book-depth-grid-hyperframes` after
  `gh auth login`; never merge to main from this branch.
