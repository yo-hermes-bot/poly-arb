import { chartPalette } from './palette';
import type { VenueKey } from './types';

export const EXPORT_WIDTH = 1080;

export interface ExportSize {
  width: number;
  height: number;
}

export interface VenueMeta {
  key: VenueKey;
  short: string;
  label: string;
  mid: string;
  spread: string;
  liq: string;
  detail: string;
}

export interface CompositeMeta {
  title: string;
  competition: string;
  date: string;
  outcomeLabel: string;
  phase: string;
  clock: string;
  wallClock: string;
  koClock: string;
  venues: VenueMeta[];
}

const MARGIN = 20;
const HEADER_HEIGHT = 108;
const VENUE_HEADER_HEIGHT = 96;
const COLUMN_GAP = 12;
const COLUMN_WIDTH = (EXPORT_WIDTH - MARGIN * 2 - COLUMN_GAP) / 2;
const PANEL_GAP = 8;
const PANEL_LABEL_BAND = 26;
const PANEL_SIDE_PAD = 6;
const PANEL_BOTTOM_PAD = 6;
const TITLE_MAX_WIDTH = 640;
const FONT_SANS = '"Archivo Variable", system-ui, sans-serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, monospace';

const PANELS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'depth', label: 'Depth map' },
  { key: 'slip', label: 'Slippage, cents' },
  { key: 'spread', label: 'Spread, cents' },
  { key: 'liq', label: 'Liquidity ≤5c of mid' },
];

/** Chart height for a source canvas at the export column width. */
function chartHeight(source: HTMLCanvasElement | null): number {
  const aspect =
    source && source.width > 0 && source.height > 0
      ? source.height / source.width
      : 170 / 568;
  return Math.ceil((COLUMN_WIDTH - PANEL_SIDE_PAD * 2) * aspect);
}

/** Size the export canvas 1080 wide with height fitting the source chart aspect exactly. */
export function exportSize(source: HTMLCanvasElement | null): ExportSize {
  const panelHeight =
    chartHeight(source) + PANEL_LABEL_BAND + PANEL_BOTTOM_PAD;
  const top = MARGIN + HEADER_HEIGHT + VENUE_HEADER_HEIGHT;
  const raw =
    top + PANELS.length * panelHeight + PANEL_GAP * (PANELS.length - 1) + MARGIN;
  return { width: EXPORT_WIDTH, height: raw % 2 === 0 ? raw : raw + 1 };
}

/** Truncate text with an ellipsis until it fits within maxWidth pixels. */
function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let truncated = text;
  while (truncated.length > 0 && ctx.measureText(`${truncated}${ellipsis}`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}${ellipsis}`;
}

/** Draw the page-mirroring header, venue stat blocks and stacked chart panels. */
export function drawComposite(
  canvas: HTMLCanvasElement,
  sources: Record<string, HTMLCanvasElement | null>,
  meta: CompositeMeta,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const p = chartPalette();

  ctx.fillStyle = p.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = 'top';

  // Header, left: match, competition/date, outcome + phase.
  ctx.textAlign = 'left';
  ctx.font = `600 32px ${FONT_SANS}`;
  ctx.fillStyle = p.ink;
  ctx.fillText(truncateToWidth(ctx, meta.title, TITLE_MAX_WIDTH), MARGIN, MARGIN);

  ctx.font = `16px ${FONT_SANS}`;
  ctx.fillStyle = p.muted;
  const metaLine = [meta.competition, meta.date].filter(Boolean).join(' · ');
  ctx.fillText(metaLine, MARGIN, MARGIN + 44);

  const pillY = MARGIN + 68;
  ctx.font = `600 14px ${FONT_SANS}`;
  const pillW = ctx.measureText(meta.outcomeLabel).width + 24;
  ctx.fillStyle = p.ink;
  ctx.beginPath();
  ctx.roundRect(MARGIN, pillY, pillW, 24, 12);
  ctx.fill();
  ctx.fillStyle = p.paper;
  ctx.fillText(meta.outcomeLabel, MARGIN + 12, pillY + 4);
  ctx.font = `14px ${FONT_SANS}`;
  ctx.fillStyle = p.muted;
  ctx.fillText(meta.phase, MARGIN + pillW + 12, pillY + 4);

  // Header, right: clock, wall clock, kickoff.
  ctx.textAlign = 'right';
  ctx.font = `600 40px ${FONT_MONO}`;
  ctx.fillStyle = p.ink;
  ctx.fillText(meta.clock, canvas.width - MARGIN, MARGIN - 6);
  ctx.font = `16px ${FONT_MONO}`;
  ctx.fillStyle = p.text;
  ctx.fillText(meta.wallClock, canvas.width - MARGIN, MARGIN + 46);
  ctx.font = `14px ${FONT_MONO}`;
  ctx.fillStyle = p.muted;
  ctx.fillText(`Kickoff ${meta.koClock || '—'} UTC`, canvas.width - MARGIN, MARGIN + 70);

  // Venue headers: name, primary stats, detail line.
  const venueTop = MARGIN + HEADER_HEIGHT;
  meta.venues.forEach((venue: VenueMeta, venueIndex: number): void => {
    const x = MARGIN + venueIndex * (COLUMN_WIDTH + COLUMN_GAP);
    ctx.textAlign = 'left';
    ctx.font = `600 19px ${FONT_SANS}`;
    ctx.fillStyle = p.ink;
    ctx.fillText(`${venue.short} · ${venue.label}`, x, venueTop);

    const cells = [
      { key: 'mid', value: venue.mid },
      { key: 'spread', value: venue.spread },
      { key: 'liq≤5c', value: venue.liq },
    ];
    const cellW = (COLUMN_WIDTH - 24) / 3;
    cells.forEach((cell, cellIndex) => {
      const cellX = x + cellIndex * (cellW + 12);
      ctx.font = `13px ${FONT_SANS}`;
      ctx.fillStyle = p.muted;
      ctx.fillText(cell.key, cellX, venueTop + 30);
      ctx.font = `600 20px ${FONT_MONO}`;
      ctx.fillStyle = p.ink;
      ctx.fillText(cell.value, cellX, venueTop + 47);
    });

    ctx.font = `13px ${FONT_MONO}`;
    ctx.fillStyle = p.muted;
    ctx.fillText(truncateToWidth(ctx, venue.detail, COLUMN_WIDTH), x, venueTop + 75);
  });

  // Stacked panels sharing the remaining vertical space equally.
  const panelsTop = venueTop + VENUE_HEADER_HEIGHT;
  const availableHeight = canvas.height - MARGIN - panelsTop;
  const panelHeight =
    (availableHeight - PANEL_GAP * (PANELS.length - 1)) / PANELS.length;

  meta.venues.forEach((venue: VenueMeta, venueIndex: number): void => {
    const x = MARGIN + venueIndex * (COLUMN_WIDTH + COLUMN_GAP);
    PANELS.forEach((panel: { key: string; label: string }, panelIndex: number): void => {
      const y = panelsTop + panelIndex * (panelHeight + PANEL_GAP);

      ctx.beginPath();
      ctx.roundRect(x, y, COLUMN_WIDTH, panelHeight, 8);
      ctx.fillStyle = p.surface;
      ctx.fill();
      ctx.strokeStyle = p.line;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = `600 13px ${FONT_SANS}`;
      ctx.fillStyle = p.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(panel.label, x + 10, y + 7);

      const source = sources[`${venue.key}-${panel.key}`] ?? null;
      if (source && source.width > 0 && source.height > 0) {
        const availX = x + PANEL_SIDE_PAD;
        const availY = y + PANEL_LABEL_BAND;
        const availW = COLUMN_WIDTH - PANEL_SIDE_PAD * 2;
        const availH = panelHeight - PANEL_LABEL_BAND - PANEL_BOTTOM_PAD;
        const scale = Math.min(availW / source.width, availH / source.height);
        const drawW = source.width * scale;
        const drawH = source.height * scale;
        const drawX = availX + (availW - drawW) / 2;
        const drawY = availY + (availH - drawH) / 2;
        ctx.drawImage(source, drawX, drawY, drawW, drawH);
      } else {
        ctx.font = `13px ${FONT_MONO}`;
        ctx.fillStyle = p.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('no book', x + COLUMN_WIDTH / 2, y + panelHeight / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
      }
    });
  });
}

const VIDEO_MIME_TYPES: ReadonlyArray<string> = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm',
];

/** Return the first video MIME type supported by MediaRecorder, or null if none is. */
export function pickVideoMimeType(): string | null {
  for (const mime of VIDEO_MIME_TYPES) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return null;
}

/** Return the file extension for a video MIME type. */
export function videoExtension(mime: string): string {
  return mime.includes('mp4') ? 'mp4' : 'webm';
}
