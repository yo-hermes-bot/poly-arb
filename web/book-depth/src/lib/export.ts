import { SLIP_COLORS, SLIP_SIZES } from './draw';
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
const PANEL_LABEL_BAND = 50;
const PANEL_BOTTOM_PAD = 6;
const TITLE_MAX_WIDTH = 705;
const FONT_FAMILY = 'system-ui, sans-serif';

const PANELS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'depth', label: 'Depth map' },
  { key: 'slip-buy', label: 'Slippage — buy (cents) · x = sec rel. KO' },
  { key: 'slip-sell', label: 'Slippage — sell (cents) · x = sec rel. KO' },
  { key: 'spread', label: 'Spread (cents)' },
  { key: 'liq', label: 'Liquidity ≤5c of mid (USD)' },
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

  ctx.fillStyle = '#0E1513';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = 'top';

  // Header strip.
  ctx.textAlign = 'left';
  ctx.font = `bold 30px ${FONT_FAMILY}`;
  ctx.fillStyle = '#DDE4E1';
  ctx.fillText(truncateToWidth(ctx, meta.title, TITLE_MAX_WIDTH), MARGIN, MARGIN);
  ctx.font = `18px ${FONT_FAMILY}`;
  ctx.fillStyle = '#859490';
  ctx.fillText(meta.subtitle, MARGIN, MARGIN + 39);

  ctx.textAlign = 'right';
  ctx.font = `bold 27px ${FONT_FAMILY}`;
  ctx.fillStyle = '#DDE4E1';
  ctx.fillText(meta.clock, canvas.width - MARGIN, MARGIN);
  ctx.font = `18px ${FONT_FAMILY}`;
  ctx.fillStyle = '#859490';
  ctx.fillText(meta.wallClock, canvas.width - MARGIN, MARGIN + 36);
  ctx.textAlign = 'left';

  // Venue headers.
  const venueTop = MARGIN + HEADER_HEIGHT;
  meta.venues.forEach((venue: VenueMeta, venueIndex: number): void => {
    const x = MARGIN + venueIndex * (COLUMN_WIDTH + COLUMN_GAP);
    ctx.font = `bold 20px ${FONT_FAMILY}`;
    ctx.fillStyle = '#DDE4E1';
    ctx.fillText(`${venue.short} — ${venue.label} · ${meta.outcomeLabel}`, x, venueTop);
    ctx.font = `17px ${FONT_FAMILY}`;
    ctx.fillStyle = '#A0D0C6';
    ctx.fillText(venue.lines[0], x, venueTop + 27);
    ctx.fillStyle = '#859490';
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

      ctx.fillStyle = '#161D1B';
      ctx.fillRect(x, y, COLUMN_WIDTH, panelHeight);
      ctx.strokeStyle = '#252B2A';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, COLUMN_WIDTH, panelHeight);

      ctx.font = `17px ${FONT_FAMILY}`;
      ctx.fillStyle = '#859490';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(panel.label, x + 8, y + 6);

      // Legend row (page legends live in HTML; canvas bitmaps carry none).
      const legendY = y + 30;
      const legendItems: Array<{ color: string; label: string; dashed?: boolean }> =
        panel.key === 'slip-buy' || panel.key === 'slip-sell'
          ? SLIP_SIZES.map((size) => ({
              color: SLIP_COLORS[size] ?? '#DDE4E1',
              label: `$${size}`,
            }))
          : panel.key === 'liq'
            ? [
                { color: '#2DD4BF', label: 'bid ≤5c' },
                { color: '#FB7185', label: 'ask ≤5c' },
              ]
            : panel.key === 'depth'
              ? [
                  { color: '#2DD4BF', label: 'bid' },
                  { color: '#FB7185', label: 'ask' },
                  { color: '#859490', label: 'pre-game median', dashed: true },
                ]
              : [];
      legendItems.forEach((item, i) => {
        const lx = x + 8 + i * 118;
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash(item.dashed ? [6, 4] : []);
        ctx.beginPath();
        ctx.moveTo(lx, legendY + 8);
        ctx.lineTo(lx + 20, legendY + 8);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#859490';
        ctx.textAlign = 'left';
        ctx.fillText(item.label, lx + 25, legendY);
      });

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
        ctx.fillStyle = '#859490';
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
