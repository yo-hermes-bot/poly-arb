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
  lines: [string, string];
}

export interface CompositeMeta {
  title: string;
  subtitle: string;
  clock: string;
  wallClock: string;
  outcomeLabel: string;
  venues: VenueMeta[];
}

const MARGIN = 12;
const COLUMN_GAP = 12;
const COLUMN_WIDTH = 522;
const HEADER_HEIGHT = 84;
const VENUE_HEADER_HEIGHT = 72;
const PANEL_GAP = 8;
const PANEL_LABEL_BAND = 28;
const PANEL_BOTTOM_PAD = 6;
const TITLE_MAX_WIDTH = 705;
const FONT_FAMILY = '"Archivo Variable", system-ui, sans-serif';

const PANELS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'depth', label: 'Depth map' },
  { key: 'slip', label: 'Slippage (cents)' },
  { key: 'spread', label: 'Spread (cents)' },
  { key: 'liq', label: 'Liquidity ≤5c of mid' },
];

/** Size the export canvas 1080 wide with height fitting the source chart aspect exactly. */
export function exportSize(source: HTMLCanvasElement | null): ExportSize {
  const aspect =
    source && source.width > 0 && source.height > 0 ? source.height / source.width : 180 / 600;
  const chartH = Math.ceil((COLUMN_WIDTH - 12) * aspect);
  const panelHeight = chartH + PANEL_LABEL_BAND + PANEL_BOTTOM_PAD;
  const panelsTop = MARGIN + HEADER_HEIGHT + VENUE_HEADER_HEIGHT;
  const raw = panelsTop + PANELS.length * panelHeight + PANEL_GAP * (PANELS.length - 1) + MARGIN;
  return { width: EXPORT_WIDTH, height: raw % 2 === 0 ? raw : raw + 1 };
}

const VIDEO_MIME_TYPES: ReadonlyArray<string> = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm',
];

/** Truncate text with an ellipsis until it fits within maxWidth pixels. */
function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let truncated = text;
  while (truncated.length > 0 && ctx.measureText(`${truncated}${ellipsis}`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}${ellipsis}`;
}

/** Draw the header, venue columns and stacked chart panels onto the exportSize-sized canvas. */
export function drawComposite(
  canvas: HTMLCanvasElement,
  sources: Record<string, HTMLCanvasElement | null>,
  meta: CompositeMeta,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#f1f2ed';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = 'top';

  // Header strip.
  ctx.textAlign = 'left';
  ctx.font = `bold 30px ${FONT_FAMILY}`;
  ctx.fillStyle = '#16190f';
  ctx.fillText(truncateToWidth(ctx, meta.title, TITLE_MAX_WIDTH), MARGIN, MARGIN);
  ctx.font = `18px ${FONT_FAMILY}`;
  ctx.fillStyle = '#656c5f';
  ctx.fillText(meta.subtitle, MARGIN, MARGIN + 39);

  ctx.textAlign = 'right';
  ctx.font = `bold 27px ${FONT_FAMILY}`;
  ctx.fillStyle = '#16190f';
  ctx.fillText(meta.clock, canvas.width - MARGIN, MARGIN);
  ctx.font = `18px ${FONT_FAMILY}`;
  ctx.fillStyle = '#656c5f';
  ctx.fillText(meta.wallClock, canvas.width - MARGIN, MARGIN + 36);
  ctx.textAlign = 'left';

  // Venue headers.
  const venueTop = MARGIN + HEADER_HEIGHT;
  meta.venues.forEach((venue: VenueMeta, venueIndex: number): void => {
    const x = MARGIN + venueIndex * (COLUMN_WIDTH + COLUMN_GAP);
    ctx.font = `bold 20px ${FONT_FAMILY}`;
    ctx.fillStyle = '#16190f';
    ctx.fillText(`${venue.short} — ${venue.label} · ${meta.outcomeLabel}`, x, venueTop);
    ctx.font = `17px ${FONT_FAMILY}`;
    ctx.fillStyle = '#333a2e';
    ctx.fillText(venue.lines[0], x, venueTop + 27);
    ctx.fillStyle = '#656c5f';
    ctx.fillText(venue.lines[1], x, venueTop + 51);
  });

  // Stacked panels sharing the remaining vertical space equally.
  const panelsTop = venueTop + VENUE_HEADER_HEIGHT;
  const availableHeight = canvas.height - MARGIN - panelsTop;
  const panelHeight = (availableHeight - PANEL_GAP * (PANELS.length - 1)) / PANELS.length;

  meta.venues.forEach((venue: VenueMeta, venueIndex: number): void => {
    const x = MARGIN + venueIndex * (COLUMN_WIDTH + COLUMN_GAP);
    PANELS.forEach((panel: { key: string; label: string }, panelIndex: number): void => {
      const y = panelsTop + panelIndex * (panelHeight + PANEL_GAP);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, COLUMN_WIDTH, panelHeight);
      ctx.strokeStyle = '#dadcd2';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, COLUMN_WIDTH, panelHeight);

      ctx.font = `17px ${FONT_FAMILY}`;
      ctx.fillStyle = '#656c5f';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(panel.label, x + 8, y + 6);

      const source = sources[`${venue.key}-${panel.key}`] ?? null;
      if (source && source.width > 0 && source.height > 0) {
        const availX = x + 6;
        const availY = y + PANEL_LABEL_BAND;
        const availW = COLUMN_WIDTH - 12;
        const availH = panelHeight - PANEL_LABEL_BAND - PANEL_BOTTOM_PAD;
        const scale = Math.min(availW / source.width, availH / source.height);
        const drawW = source.width * scale;
        const drawH = source.height * scale;
        const drawX = availX + (availW - drawW) / 2;
        const drawY = availY + (availH - drawH) / 2;
        ctx.drawImage(source, drawX, drawY, drawW, drawH);
      } else {
        ctx.font = `17px ${FONT_FAMILY}`;
        ctx.fillStyle = '#656c5f';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('no book', x + COLUMN_WIDTH / 2, y + panelHeight / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
      }
    });
  });
}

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
