# ADR 005 — Video export 1080p, depth-change panel dropped (spec 029 Part 6)

Status: accepted 2026-12-17 (human request; decisions D23-D25 in spec 029).
Supersedes D20 (720×1280, 10 panels) and the bitrate in D22 of ADR 004.
D21/D22 otherwise stand (pace, MIME order, filename, cancel/restore).
Height later superseded by ADR 007 (chart-aspect derived, not 1920).

## Context

- Part 5 export (`web/book-depth/src/lib/export.ts`) composites 720×1280
  portrait, 5 panels/venue including "Depth change since KO".
- Human wants the exported clip at 1080p and without the depth-change panel.

## Decisions

- D23 Portrait 1080×1920 (9:16 preserved, ×1.5 linear); all layout
  constants and fonts scaled ×1.5. Not landscape 1920×1080.
- D24 Export panels: depth, slip, spread, liq (4/venue, 8 total).
  Web page unchanged — depth-change panel stays on the page only.
- D25 `videoBitsPerSecond` 12_000_000 (was 5_000_000 at 720×1280).

## Consequences

- Clip is larger (~2.25× pixels/bitrate) at the same ~24s pace.
- Composite still `drawImage`-upscales live page canvases (ADR 004 D20),
  so native sharpness is bounded by page canvas size × DPR; a native
  offscreen re-render remains a possible follow-up, not part of this change.
