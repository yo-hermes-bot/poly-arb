import { chartPalette } from './palette';
import type { Frame, SizeUnit, SlipEntry } from './types';

export const SLIP_SIZES = ['10', '100', '500', '1000'] as const;

const FONT = '13px "IBM Plex Mono", ui-monospace, monospace';
const FONT_SMALL = '12px "IBM Plex Mono", ui-monospace, monospace';

interface CtxSize {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
}

interface Plot {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function formatSize(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const text = (abs / 1000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${text}k`;
  }
  return `${sign}${Math.round(abs).toString()}`;
}

function levelValue(price: number, size: number, unit: SizeUnit): number {
  return unit === 'usd' ? price * size : size;
}

export function formatUnit(value: number, unit: SizeUnit): string {
  return unit === 'usd' ? `$${formatSize(value)}` : formatSize(value);
}

function prep(canvas: HTMLCanvasElement): CtxSize | null {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(rect.width * dpr);
  const height = Math.round(rect.height * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  ctx.font = FONT;
  return { ctx, w: rect.width, h: rect.height };
}

function drawEmpty(ctx: CanvasRenderingContext2D, w: number, h: number, label = 'no book'): void {
  const p = chartPalette();
  ctx.font = FONT;
  ctx.fillStyle = p.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2);
  ctx.textAlign = 'left';
}

function clipPrice(price: number): number {
  return Math.min(1, Math.max(0, price));
}

function slipCents(entry: SlipEntry | undefined, side: 'buy' | 'sell', mid: number | null): number | null {
  if (!entry) return null;
  if (entry.slip !== null) return entry.slip * 100;
  if (entry.avg !== null && mid !== null) {
    return (side === 'buy' ? entry.avg - mid : mid - entry.avg) * 100;
  }
  return null;
}

function drawX(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
): void {
  const r = 3.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r);
  ctx.lineTo(x - r, y + r);
  ctx.stroke();
}

// Translucent ochre fill for the halftime band shaded in HT mode.
const HT_BAND_FILL = 'rgba(217, 164, 65, 0.13)';

/** Formats a wide-span tick as signed MM:SS from KO; 0 is labelled KO. */
function formatWideTick(tick: number, short = false): string {
  if (tick === 0) return 'KO';
  const sign = tick < 0 ? '-' : '+';
  const abs = Math.abs(Math.round(tick));
  const mm = String(Math.floor(abs / 60)).padStart(2, '0');
  if (short) return `${sign}${mm}`;
  const ss = String(abs % 60).padStart(2, '0');
  return `${sign}${mm}:${ss}`;
}

/** X ticks: quartiles on wide spans (>1800s), else tMin, KO, tMax. */
function xTicks(tMin: number, tMax: number): number[] {
  const span = tMax - tMin;
  if (span > 1800) {
    return [tMin, tMin + span * 0.25, tMin + span * 0.5, tMin + span * 0.75, tMax];
  }
  return [tMin, 0, tMax];
}

/** Fills the vertical shade band across the plot height, clipped to the plot. */
function fillShadeBand(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  x: (t: number) => number,
  shade: readonly [number, number] | null | undefined,
): void {
  if (!shade) return;
  const x0 = Math.max(plot.x0, x(shade[0]));
  const x1 = Math.min(plot.x1, x(shade[1]));
  if (x1 <= x0) return;
  ctx.fillStyle = HT_BAND_FILL;
  ctx.fillRect(x0, plot.y0, x1 - x0, plot.y1 - plot.y0);
}

/** Labels the shade band 'HT' at the top inside it when the band is wide enough. */
function labelShadeBand(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  x: (t: number) => number,
  shade: readonly [number, number] | null | undefined,
  muted: string,
): void {
  if (!shade) return;
  const x0 = Math.max(plot.x0, x(shade[0]));
  const x1 = Math.min(plot.x1, x(shade[1]));
  if (x1 - x0 <= 40) return;
  ctx.font = FONT_SMALL;
  ctx.fillStyle = muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('HT', (x0 + x1) / 2, plot.y0 + 3);
  ctx.textAlign = 'left';
}

/** Depth map: price 0..1 on x, cumulative value (shares or notional USD) from best bid/ask on y. */
export function drawDepthMap(
  canvas: HTMLCanvasElement,
  frame: Frame | null,
  unit: SizeUnit = 'shares',
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;
  const p = chartPalette();

  if (!frame || (frame.bids.length === 0 && frame.asks.length === 0)) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot: Plot = { x0: 60, y0: 14, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const asks = [...frame.asks].sort((a, b) => a[0] - b[0]);
  const bids = [...frame.bids].sort((a, b) => b[0] - a[0]);
  const askTotal = asks.reduce((sum, [price, size]) => sum + levelValue(price, size, unit), 0);
  const bidTotal = bids.reduce((sum, [price, size]) => sum + levelValue(price, size, unit), 0);
  const ymax = Math.max(askTotal, bidTotal, 1);

  const x = (price: number): number => plot.x0 + clipPrice(price) * plotW;
  const y = (cum: number): number => plot.y1 - (cum / ymax) * plotH;

  // Grid: horizontal at 0, quarters, max (max labelled).
  ctx.font = FONT_SMALL;
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const gy = y(ymax * frac);
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatUnit(ymax * frac, unit), plot.x0 - 5, gy);
  }

  // X ticks at 0, .25, .5, .75, 1.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    ctx.fillStyle = p.muted;
    ctx.fillText(tick.toFixed(2).replace(/0$/, ''), x(tick), plot.y1 + 5);
    ctx.strokeStyle = p.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
  }

  // Spread shading between best bid and best ask.
  if (frame.best_bid !== null && frame.best_ask !== null && frame.best_ask >= frame.best_bid) {
    ctx.fillStyle = p.shade;
    ctx.fillRect(x(frame.best_bid), plot.y0, x(frame.best_ask) - x(frame.best_bid), plotH);
  }

  const drawSide = (
    levels: Array<[number, number]>,
    color: string,
  ): void => {
    if (levels.length === 0) return;
    const points: Array<[number, number]> = [[levels[0][0], 0]];
    let cum = 0;
    for (const [price, size] of levels) {
      cum += levelValue(price, size, unit);
      points.push([price, cum]);
    }
    ctx.beginPath();
    ctx.moveTo(x(points[0][0]), y(0));
    for (const [price, c] of points) ctx.lineTo(x(price), y(c));
    ctx.lineTo(x(points[points.length - 1][0]), y(0));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.moveTo(x(points[0][0]), y(points[0][1]));
    for (const [price, c] of points) ctx.lineTo(x(price), y(c));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Best-level dot.
    ctx.beginPath();
    ctx.arc(x(points[0][0]), y(0) - 1, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };

  drawSide(asks, p.ask);
  drawSide(bids, p.bid);

  // Mid line.
  if (frame.mid !== null) {
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x(frame.mid), plot.y0);
    ctx.lineTo(x(frame.mid), plot.y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.font = FONT_SMALL;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'right';
  ctx.fillStyle = p.ask;
  ctx.fillText('ask →', plot.x1, plot.y0 + 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = p.bid;
  ctx.fillText('← bid', plot.x0 + 1, plot.y0 + 1);
  ctx.fillStyle = p.muted;
  ctx.textAlign = 'left';
}

/** Slippage over time up to the current frame; y scale from current frame only; side filters to one side; optional HT band shade. */
export function drawSlippage(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  shade: readonly [number, number] | null = null,
  side: 'buy' | 'sell' | null = null,
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;
  const p = chartPalette();

  const current: Frame | null = frames[uptoIndex] ?? null;
  if (!current || frames.length === 0) {
    drawEmpty(ctx, w, h);
    return;
  }

  const sides = side ? [side] : (['buy', 'sell'] as const);

  // Y domain from current frame across the selected sides' series, min 1c.
  let maxCents = 1;
  let minCents = 0;
  for (const size of SLIP_SIZES) {
    for (const domainSide of sides) {
      const cents = slipCents(current.slip?.[domainSide]?.[size], domainSide, current.mid);
      if (cents !== null) {
        if (cents > maxCents) maxCents = cents;
        if (cents < minCents) minCents = cents;
      }
    }
  }
  if (maxCents <= 0) maxCents = 1;

  const hasAny =
    current.bids.length > 0 || current.asks.length > 0 || maxCents > 1 || minCents < 0;
  if (!hasAny) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot: Plot = { x0: 54, y0: side ? 19 : 30, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const tMin = frames[0].t;
  const tMax = frames[frames.length - 1].t;
  const span = tMax > tMin ? tMax - tMin : 1;
  const x = (t: number): number => plot.x0 + ((t - tMin) / span) * plotW;
  const range = maxCents - minCents;
  const y = (cents: number): number => plot.y1 - ((cents - minCents) / range) * plotH;
  const yBottom = y(minCents);

  fillShadeBand(ctx, plot, x, shade);

  // Legend: 4 sizes x 2 rows combined (buy solid, sell dashed); 1 row split.
  ctx.font = w < 270 ? '11px "IBM Plex Mono", ui-monospace, monospace' : FONT_SMALL;
  ctx.textBaseline = 'middle';
  const colW = plotW / SLIP_SIZES.length;
  SLIP_SIZES.forEach((size, i) => {
    const lx = plot.x0 + i * colW;
    const color = p.slip[size] ?? p.text;
    sides.forEach((legendSide, sideIndex) => {
      const ly = 7 + sideIndex * 11;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash(!side && legendSide === 'sell' ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.muted;
      ctx.textAlign = 'left';
      ctx.fillText(`$${size}`, lx + 20, ly + 0.5);
    });
  });

  // Grid: y at min, quarters, max; verticals at x ticks (quartiles if wide, else tMin/KO/tMax).
  ctx.font = FONT_SMALL;
  for (const cents of [
    minCents,
    minCents + range * 0.25,
    (minCents + maxCents) / 2,
    minCents + range * 0.75,
    maxCents,
  ]) {
    const gy = y(cents);
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${cents.toFixed(1)}c`, plot.x0 - 5, gy);
  }
  if (minCents < 0) {
    ctx.strokeStyle = p.muted;
    ctx.beginPath();
    ctx.moveTo(plot.x0, y(0));
    ctx.lineTo(plot.x1, y(0));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const wideSpan = span > 1800;
  for (const tick of xTicks(tMin, tMax)) {
    if (tick < tMin || tick > tMax) continue;
    ctx.strokeStyle = p.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.fillText(
      wideSpan ? formatWideTick(tick, plotW < 260) : tick === 0 ? 'KO' : `${tick}`,
      x(tick),
      plot.y1 + 5,
    );
  }
  if (wideSpan && 0 > tMin && 0 < tMax) {
    ctx.strokeStyle = p.grid;
    ctx.beginPath();
    ctx.moveTo(x(0), plot.y0);
    ctx.lineTo(x(0), plot.y1);
    ctx.stroke();
  }
  labelShadeBand(ctx, plot, x, shade, p.muted);

  const lastIndex = Math.min(uptoIndex, frames.length - 1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x0, plot.y0, plotW, plotH);
  ctx.clip();

  for (const size of SLIP_SIZES) {
    const color = p.slip[size] ?? p.text;
    for (const seriesSide of sides) {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash(!side && seriesSide === 'sell' ? [5, 3] : []);

      let penDown = false;
      ctx.beginPath();
      for (let i = 0; i <= lastIndex; i += 1) {
        const frame = frames[i];
        const entry = frame.slip?.[seriesSide]?.[size];
        const cents = slipCents(entry, seriesSide, frame.mid);
        if (entry && !entry.ok) {
          // X marker at partial slip value if present, else at bottom.
          const yPos = cents !== null ? y(Math.max(minCents, Math.min(maxCents, cents))) : yBottom;
          drawX(ctx, x(frame.t), yPos, color);
          penDown = false;
          continue;
        }
        if (cents === null) {
          penDown = false;
          continue;
        }
        const px = x(frame.t);
        const py = y(Math.max(minCents, Math.min(maxCents, cents)));
        if (!penDown) {
          ctx.moveTo(px, py);
          penDown = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Current point dot.
      const curEntry = current.slip?.[seriesSide]?.[size];
      const curCents = slipCents(curEntry, seriesSide, current.mid);
      if (curEntry?.ok && curCents !== null) {
        ctx.beginPath();
        ctx.arc(x(current.t), y(Math.max(minCents, Math.min(maxCents, curCents))), 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
  ctx.setLineDash([]);
  ctx.textAlign = 'left';
}

/** Ask minus bid spread in cents, or null when either best level is missing. */
export function spreadCents(frame: Frame): number | null {
  if (frame.best_bid === null || frame.best_ask === null) return null;
  return (frame.best_ask - frame.best_bid) * 100;
}

export interface Liquidity5c {
  bid: number;
  ask: number;
}

/** Value within 5c of mid per side; null when mid is missing. */
export function liquidityWithin5c(frame: Frame, unit: SizeUnit = 'shares'): Liquidity5c | null {
  if (frame.mid === null) return null;
  let bid = 0;
  for (const [price, size] of frame.bids) {
    if (price >= frame.mid - 0.05) bid += levelValue(price, size, unit);
  }
  let ask = 0;
  for (const [price, size] of frame.asks) {
    if (price <= frame.mid + 0.05) ask += levelValue(price, size, unit);
  }
  return { bid, ask };
}

interface SeriesDef {
  values: Array<number | null>;
  color: string;
  label: string;
}

function drawCutoffStrip(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  stripH: number,
  label: string,
): void {
  const p = chartPalette();
  ctx.fillStyle = p.surface;
  ctx.fillRect(plot.x0, plot.y0, plot.x1 - plot.x0, stripH);
  ctx.fillStyle = p.lineStrong;
  for (let dy = plot.y0 + 4; dy < plot.y0 + stripH; dy += 7) {
    for (let dx = plot.x0 + 2; dx < plot.x1; dx += 8) {
      ctx.fillRect(dx, dy, 1.5, 1.5);
    }
  }
  ctx.strokeStyle = p.muted;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(plot.x0, plot.y0 + stripH);
  ctx.lineTo(plot.x1, plot.y0 + stripH);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = FONT_SMALL;
  const textW = ctx.measureText(label).width;
  ctx.fillStyle = p.surface;
  ctx.fillRect(plot.x1 - 6 - textW - 6, plot.y0 + 1, textW + 12, stripH - 2);
  ctx.fillStyle = p.muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, plot.x1 - 6, plot.y0 + stripH / 2);
  ctx.textAlign = 'left';
}

function drawTimeSeries(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  seriesDefs: SeriesDef[],
  logScale: boolean,
  formatY: (value: number) => string,
  cutoffLabel: string | null = null,
  shade: readonly [number, number] | null = null,
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;
  const p = chartPalette();

  if (frames.length === 0) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot: Plot = {
    x0: 60,
    y0: seriesDefs.length > 1 ? 24 : 12,
    x1: w - 10,
    y1: h - 24,
  };
  const stripH = cutoffLabel !== null ? 16 : 0;
  const stripGap = cutoffLabel !== null ? 4 : 0;
  const plotW = plot.x1 - plot.x0;
  const dataY0 = plot.y0 + stripH + stripGap;
  const dataPlotH = plot.y1 - dataY0;
  if (plotW <= 0 || dataPlotH <= 0) return;
  const dataPlot: Plot = { x0: plot.x0, y0: dataY0, x1: plot.x1, y1: plot.y1 };

  const cursorIndex = Math.min(Math.max(0, uptoIndex), frames.length - 1);

  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  for (const def of seriesDefs) {
    for (let i = 0; i < def.values.length; i += 1) {
      if (i > cursorIndex) break;
      const value = def.values[i];
      if (value === null || !Number.isFinite(value)) continue;
      if (value < minVal) minVal = value;
      if (value > maxVal) maxVal = value;
    }
  }
  if (!Number.isFinite(maxVal)) {
    if (cutoffLabel !== null) {
      drawCutoffStrip(ctx, plot, stripH, cutoffLabel);
    }
    drawEmpty(ctx, w, h);
    return;
  }
  const lo = logScale || minVal >= 0 ? 0 : minVal;
  const hi = maxVal > 0 ? maxVal : 1;
  const tMin = frames[0].t;
  const tMax = frames[frames.length - 1].t;
  const span = tMax > tMin ? tMax - tMin : 1;
  const x = (t: number): number => plot.x0 + ((t - tMin) / span) * plotW;
  const yFor = (value: number): number => {
    if (logScale) {
      const denom = Math.log10(hi + 1);
      const frac = denom > 0 ? Math.log10(Math.max(0, value) + 1) / denom : 0;
      return plot.y1 - frac * dataPlotH;
    }
    return plot.y1 - ((value - lo) / (hi - lo || 1)) * dataPlotH;
  };

  fillShadeBand(ctx, dataPlot, x, shade);

  // Legend for multi-series panels.
  if (seriesDefs.length > 1) {
    ctx.font = FONT_SMALL;
    ctx.textBaseline = 'middle';
    seriesDefs.forEach((def, i) => {
      const lx = plot.x0 + i * 72;
      const ly = 8;
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.fillStyle = p.muted;
      ctx.textAlign = 'left';
      ctx.fillText(def.label, lx + 20, ly + 0.5);
    });
  }

  // Y grid.
  ctx.font = FONT_SMALL;
  let yTicks: number[];
  if (logScale) {
    yTicks = [0];
    for (let p = 0; ; p += 1) {
      const val = 10 ** p;
      if (val > hi) break;
      yTicks.push(val);
    }
  } else {
    yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => lo + (hi - lo) * frac);
  }
  for (const tick of yTicks) {
    const gy = yFor(tick);
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatY(tick), plot.x0 - 5, gy);
  }
  if (!logScale && lo < 0) {
    ctx.strokeStyle = p.muted;
    ctx.beginPath();
    ctx.moveTo(plot.x0, yFor(0));
    ctx.lineTo(plot.x1, yFor(0));
    ctx.stroke();
  }

  // X grid: quartiles if wide, else tMin, KO, tMax.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const wideSpan = span > 1800;
  for (const tick of xTicks(tMin, tMax)) {
    if (tick < tMin || tick > tMax) continue;
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(tick), dataPlot.y0);
    ctx.lineTo(x(tick), dataPlot.y1);
    ctx.stroke();
    ctx.fillStyle = p.muted;
    ctx.fillText(
      wideSpan ? formatWideTick(tick, plotW < 260) : tick === 0 ? 'KO' : `${tick}`,
      x(tick),
      plot.y1 + 5,
    );
  }
  if (wideSpan && 0 > tMin && 0 < tMax) {
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(0), dataPlot.y0);
    ctx.lineTo(x(0), dataPlot.y1);
    ctx.stroke();
  }
  labelShadeBand(ctx, dataPlot, x, shade, p.muted);

  ctx.save();
  ctx.beginPath();
  ctx.rect(dataPlot.x0, dataPlot.y0, plotW, dataPlotH);
  ctx.clip();

  for (const def of seriesDefs) {
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 1.5;
    let penDown = false;
    ctx.beginPath();
    def.values.forEach((value, i) => {
      if (i > cursorIndex) return;
      if (value === null || !Number.isFinite(value)) {
        penDown = false;
        return;
      }
      const px = x(frames[i].t);
      const py = yFor(value);
      if (!penDown) {
        ctx.moveTo(px, py);
        penDown = true;
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.stroke();
  }

  ctx.restore();
  ctx.setLineDash([]);
  if (cutoffLabel !== null) {
    drawCutoffStrip(ctx, plot, stripH, cutoffLabel);
  }
  ctx.textAlign = 'left';
}

/** Spread (cents) walk over frames 0…uptoIndex; values above capCents excluded (null), not clamped; optional HT band shade. */
export function drawSpread(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  capCents: number | null = null,
  shade: readonly [number, number] | null = null,
): void {
  const p = chartPalette();
  let excluded = 0;
  const values = frames.map((f, i) => {
    const value = spreadCents(f);
    if (value === null || capCents === null) return value;
    if (value > capCents) {
      if (i <= Math.min(uptoIndex, frames.length - 1)) excluded += 1;
      return null;
    }
    return value;
  });
  const cutoffLabel =
    capCents !== null && excluded > 0 ? `>${capCents}c excluded` : null;
  drawTimeSeries(
    canvas,
    frames,
    uptoIndex,
    [{ values, color: p.spread, label: 'spread' }],
    false,
    (value) => `${value.toFixed(1)}c`,
    cutoffLabel,
    shade,
  );
}

/** Liquidity ≤5c of mid (bid/ask value in chosen unit) walk over frames 0…uptoIndex; optional log10 y; optional HT band shade. */
export function drawLiquidity(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  logScale: boolean,
  shade: readonly [number, number] | null = null,
  unit: SizeUnit = 'shares',
): void {
  const p = chartPalette();
  const liq = frames.map((f) => liquidityWithin5c(f, unit));
  drawTimeSeries(
    canvas,
    frames,
    uptoIndex,
    [
      {
        values: liq.map((entry) => (entry === null ? null : entry.bid)),
        color: p.bid,
        label: 'bid ≤5c',
      },
      {
        values: liq.map((entry) => (entry === null ? null : entry.ask)),
        color: p.ask,
        label: 'ask ≤5c',
      },
    ],
    logScale,
    (v) => formatUnit(v, unit),
    null,
    shade,
  );
}
