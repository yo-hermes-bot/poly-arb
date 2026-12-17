# ADR 013 — HyperFrames local CLI for book-depth video export (spec 032 Part 2)

Status: accepted 2026-12-17 (spike Task 6; decisions D6-D10 in spec 032).

## Context

- Today's export is in-browser MediaRecorder: realtime capture (100ms per
  frame loop), browser-dependent codec, dropped frames under load.
- HeyGen HyperFrames is open source (Apache-2.0): an HTML/GSAP composition
  is seeked frame-by-frame in headless Chrome and encoded to MP4 by the CLI
  (`hyperframes render`). Cloud rendering exists but needs a paid HeyGen
  API key; this host has none.

## Decisions

- D6 Local CLI only. `hyperframes@0.10.46` as a devDependency of
  `web/book-depth/`; render runs on the dev machine, no API key, no cloud
  billing. Cloud remains a documented fallback, not implemented.
- D7 FFmpeg via npm static builds (`@ffmpeg-installer/ffmpeg`,
  `@ffprobe-installer/ffprobe`), pointed at with
  `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH`. The host is
  Alpine without root, so `apk add ffmpeg` is unavailable; the render
  wrapper resolves both paths (and chmods the binaries when the host npm
  blocks postinstall scripts).
- D8 Browser MediaRecorder export stays. The in-page button cannot invoke
  a local CLI; removing a working export path for a CLI-only flow would be
  a regression. HyperFrames is the deterministic/offline path
  (`npm run video:hyperframes`), MediaRecorder the instant in-browser one.
- D9 Composition is a data-driven port, not screenshots: 1080x816 DOM
  layout mirroring the composite (header, venue stats, 1-2-2 panels,
  10 canvases), chart drawing ported from `src/lib/draw.ts` (light theme
  tokens), GSAP timeline seek -> redraw at the frame's tIndex. Pacing
  matches the browser export: 0.1s per data frame at `--fps 10`.
  Duration is frames x 0.1s, set from the generated data at load; the
  rendered duration is proof-checked with ffprobe.
- D10 Game data is generated per render: `hyperframes/build.mjs` reads
  `public/data/<slug>.json` (or `ht-<slug>.json`) and writes
  `hyperframes/generated/data.js` (game, outcome, mode) plus local font /
  GSAP copies. `generated/` is gitignored; the composition stays fully
  offline at render time (no CDN).

## Consequences

- Spike (2026-12-17): blank 10s 1920x1080 composition rendered to h264
  MP4 in 18.5s on this host (screenshot capture fallback; `/dev/shm`
  64MB warning is non-fatal, system Chromium used).
- Chart code now exists twice (TS page + composition JS). The composition
  port is frozen to the light theme; a draw.ts change needs a manual
  port — accepted duplication, recorded here.
- Renders are deterministic: same data + same CLI version = same video,
  independent of browser MediaRecorder support.
