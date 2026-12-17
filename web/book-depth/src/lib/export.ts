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
const HALF_WIDTH = (COLUMN_WIDTH - PANEL_GAP) / 2;
const PANEL_LABEL_BAND = 26;
const PANEL_SIDE_PAD = 6;
const PANEL_BOTTOM_PAD = 6;
const TITLE_MAX_WIDTH = 640;
const FONT_SANS = '"Archivo Variable", system-ui, sans-serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, monospace';

interface PanelDef {
  key: string;
  label: string;
}

export const PANEL_ROWS: ReadonlyArray<ReadonlyArray<PanelDef>> = [
  [{ key: 'depth', label: 'Depth map' }],
  [
    { key: 'slip-buy', label: 'Buy slippage, cents' },
    { key: 'slip-sell', label: 'Sell slippage, cents' },
  ],
  [
    { key: 'spread', label: 'Spread, cents' },
    { key: 'liq', label: 'Liquidity ≤5c of mid' },
  ],
];

/** Display width for a panel in a row: full column width for 1-panel rows, half for 2-panel rows. */
function panelDisplayWidth(row: ReadonlyArray<PanelDef>): number {
  return row.length === 1 ? COLUMN_WIDTH : HALF_WIDTH;
}

/** Chart height for a source canvas at the given display width. */
function chartHeight(source: HTMLCanvasElement | null, displayWidth: number): number {
  const fallbackAspect = displayWidth >= COLUMN_WIDTH ? 170 / 568 : 170 / 280;
  const aspect =
    source && source.width > 0 && source.height > 0
      ? source.height / source.width
      : fallbackAspect;
  return Math.ceil((displayWidth - PANEL_SIDE_PAD * 2) * aspect);
}

/** Row heights for one venue: max panel height (chart + label band + bottom pad) per row. */
function rowHeightsForVenue(
  sources: Record<string, HTMLCanvasElement | null>,
  venueKey: string,
): number[] {
  return PANEL_ROWS.map((row: ReadonlyArray<PanelDef>): number => {
    const displayWidth = panelDisplayWidth(row);
    const panelHeights = row.map(
      (panel: PanelDef): number =>
        chartHeight(sources[`${venueKey}-${panel.key}`] ?? null, displayWidth) +
        PANEL_LABEL_BAND +
        PANEL_BOTTOM_PAD,
    );
    return Math.max(...panelHeights);
  });
}

/** Size the export canvas 1080 wide with height fitting the 1-2-2 row aspects exactly. */
export function exportSize(sources: Record<string, HTMLCanvasElement | null>): ExportSize {
  const rowHeights = rowHeightsForVenue(sources, 'polymarket');
  const rowsHeight = rowHeights.reduce((sum: number, h: number): number => sum + h, 0);
  const top = MARGIN + HEADER_HEIGHT + VENUE_HEADER_HEIGHT;
  const raw = top + rowsHeight + PANEL_GAP * (PANEL_ROWS.length - 1) + MARGIN;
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

/** Draw the page-mirroring header, venue stat blocks and 1-2-2 chart panels. */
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

  // 1-2-2 panels: row heights from the first venue's source aspects.
  const panelsTop = venueTop + VENUE_HEADER_HEIGHT;
  const firstVenueKey = meta.venues[0]?.key ?? 'polymarket';
  const rowHeights = rowHeightsForVenue(sources, firstVenueKey);

  meta.venues.forEach((venue: VenueMeta, venueIndex: number): void => {
    const venueX = MARGIN + venueIndex * (COLUMN_WIDTH + COLUMN_GAP);
    let rowY = panelsTop;
    PANEL_ROWS.forEach((row: ReadonlyArray<PanelDef>, rowIndex: number): void => {
      const panelHeight = rowHeights[rowIndex] ?? 0;
      const displayWidth = panelDisplayWidth(row);
      row.forEach((panel: PanelDef, panelIndex: number): void => {
        const x = venueX + panelIndex * (displayWidth + PANEL_GAP);
        const y = rowY;

        ctx.beginPath();
        ctx.roundRect(x, y, displayWidth, panelHeight, 8);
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
          const availW = displayWidth - PANEL_SIDE_PAD * 2;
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
          ctx.fillText('no book', x + displayWidth / 2, y + panelHeight / 2);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
        }
      });
      rowY += panelHeight + PANEL_GAP;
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
