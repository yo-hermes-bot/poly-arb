# ADR 004 — Video export (spec 029 Part 5)

Status: accepted 2026-12-17 (human decisions D20-D22 in spec 029); partially
superseded by ADR 005 (resolution/panels D20, bitrate in D22).

## Context

- App is a static Vue3+Vite+Canvas page (`web/book-depth/`), no backend.
- Human wants a shareable video of the synced PM|HL animation.

## Decisions

- D20 Portrait 720x1280 offscreen composite canvas; all 10 panels drawn via
  `drawImage` from the live canvases, letterboxed (aspect preserved, no
  distortion); title/KO clock/compact readouts on-canvas; summary omitted.
- D21 Fixed pace: step all 241 frames at 10fps (~24s realtime encode),
  independent of the speed selector. Playback paused during export,
  prior scrub position restored; Cancel discards the recording.
- D22 `canvas.captureStream(10)` + `MediaRecorder`, first supported MIME
  (MP4 preferred, else WebM), ~5Mbps, auto-download
  `book-depth-<slug>-<outcome>.<ext>`. No new deps, no server/ffmpeg,
  no `getDisplayMedia` screen recording.

## Consequences

- Export takes ~24s wall-clock per clip (realtime encode); unsupported
  browsers (no MediaRecorder/captureStream) get an inline error.
- Chart axis text is small at portrait share size; clip is an overview,
  the app remains the detailed view.
