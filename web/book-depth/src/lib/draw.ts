import type { Frame, SlipEntry } from './types';

export const SLIP_SIZES = ['10', '100', '500', '1000'] as const;

export const SLIP_COLORS: Record<string, string> = {
  '10': '#38BDF8',
  '100': '#A78BFA',
  '500': '#34D399',
  '1000': '#FBBF24',
};

const GRID_FALLBACK = '#1e293b';
const TEXT_FALLBACK = '#94a3b8';
const CANVAS_FALLBACK = '#1a211f';
const OUTLINE_FALLBACK = '#64748b';
const BID_COLOR = '#2DD4BF';
const ASK_COLOR = '#FB7185';
const SPREAD_COLOR = '#FBBF24';
const FONT = '13px "Source Code Pro", monospace';
const FONT_SMALL = '12px "Source Code Pro", monospace';
const PRE_MEDIAN_OFFSETS: number[] = Array.from({ length: 51 }, (_, i) => i / 100);
const DEPTH_CLIP_LO = 0.05;
const DEPTH_CLIP_HI = 0.95;

interface Theme {
  grid: string;
  ink: string;
  canvas: string;
  outline: string;
}

interface CtxSize {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  theme: Theme;
}

interface Plot {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Compact size, e.g. 1234 → "1.2k". */
export function formatSize(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const text = (abs / 1000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${text}k`;
  }
  return `${sign}${Math.round(abs).toString()}`;
}

/** Compact USD, e.g. 1234 → "$1.2k". */
export function formatUsd(value: number): string {
  return `$${formatSize(value)}`;
}

function readTheme(): Theme {
  const fallback: Theme = {
    grid: GRID_FALLBACK,
    ink: TEXT_FALLBACK,
    canvas: CANVAS_FALLBACK,
    outline: OUTLINE_FALLBACK,
  };
  if (typeof document === 'undefined') return fallback;
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallbackValue: string): string => {
    const value = styles.getPropertyValue(name).trim();
    return value || fallbackValue;
  };
  // Grid + axis numbers at 80% opacity (hex alpha CC); series colors stay full.
  const dim = (hex: string): string => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}cc` : hex);
  return {
    grid: dim(read('--md-grid', fallback.grid)),
    ink: dim(read('--md-ink', fallback.ink)),
    canvas: read('--md-canvas', fallback.canvas),
    outline: read('--md-outline', fallback.outline),
  };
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
  return { ctx, w: rect.width, h: rect.height, theme: readTheme() };
}

function drawEmpty(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: Theme,
  label = 'no book',
): void {
  ctx.font = FONT;
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2);
  ctx.textAlign = 'left';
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

/** Depth map in USD: price 0..1 on x (optional 5–95¢ clip), cumulative price×size from best bid/ask on y; dashed pre-game median curve. */
export function drawDepthMap(
  canvas: HTMLCanvasElement,
  frame: Frame | null,
  frames: Frame[],
  clip95: boolean = false,
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h, theme } = prepared;

  if (!frame || (frame.bids.length === 0 && frame.asks.length === 0)) {
    drawEmpty(ctx, w, h, theme);
    return;
  }

  const plot: Plot = { x0: 60, y0: 14, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const lo = clip95 ? DEPTH_CLIP_LO : 0;
  const hi = clip95 ? DEPTH_CLIP_HI : 1;
  const asksAll = [...frame.asks].sort((a, b) => a[0] - b[0]);
  const bidsAll = [...frame.bids].sort((a, b) => b[0] - a[0]);
  const asks = clip95
    ? asksAll.filter(([price]) => price >= lo && price <= hi)
    : asksAll;
  const bids = clip95
    ? bidsAll.filter(([price]) => price >= lo && price <= hi)
    : bidsAll;
  const askTotal = asks.reduce((sum, [price, size]) => sum + price * size, 0);
  const bidTotal = bids.reduce((sum, [price, size]) => sum + price * size, 0);
  const askCurve = preMedianCurve(frames, 'ask');
  const bidCurve = preMedianCurve(frames, 'bid');
  const askAnchor = asks[0]?.[0] ?? frame.mid;
  const bidAnchor = bids[0]?.[0] ?? frame.mid;
  const curveMaxInDomain = (
    curve: number[] | null,
    anchor: number | null,
    sign: 1 | -1,
  ): number => {
    if (curve === null || anchor === null || anchor < lo || anchor > hi) return 0;
    let max = 0;
    PRE_MEDIAN_OFFSETS.forEach((offset, i) => {
      const price = anchor + sign * offset;
      if (price >= lo && price <= hi) {
        const value = curve[i] as number;
        if (value > max) max = value;
      }
    });
    return max;
  };
  const askCurveMaxWin = curveMaxInDomain(askCurve, askAnchor, 1);
  const bidCurveMaxWin = curveMaxInDomain(bidCurve, bidAnchor, -1);
  const ymax = Math.max(askTotal, bidTotal, askCurveMaxWin, bidCurveMaxWin, 1);

  const x = (price: number): number =>
    plot.x0 + ((Math.min(hi, Math.max(lo, price)) - lo) / (hi - lo)) * plotW;
  const y = (cum: number): number => plot.y1 - (cum / ymax) * plotH;

  // Grid: horizontal at 0, quarters, max (max labelled).
  ctx.font = FONT_SMALL;
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const gy = y(ymax * frac);
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = theme.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatUsd(ymax * frac), plot.x0 - 5, gy);
  }

  // X ticks at lo, .25, .5, .75, hi.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [lo, 0.25, 0.5, 0.75, hi]) {
    ctx.textAlign = tick === lo ? 'left' : tick === hi ? 'right' : 'center';
    ctx.fillStyle = theme.ink;
    ctx.fillText(tick.toFixed(2).replace(/0$/, ''), x(tick), plot.y1 + 5);
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
  }

  // Spread shading between best bid and best ask.
  if (frame.best_bid !== null && frame.best_ask !== null && frame.best_ask >= frame.best_bid) {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.05)';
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
      cum += price * size;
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

  const drawMedianCurve = (
    curve: number[] | null,
    anchor: number | null,
    color: string,
    sign: 1 | -1,
  ): void => {
    if (curve === null || anchor === null || anchor < lo || anchor > hi) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    let count = 0;
    for (let i = 0; i < PRE_MEDIAN_OFFSETS.length; i += 1) {
      const price = anchor + sign * (PRE_MEDIAN_OFFSETS[i] as number);
      if (price < lo || price > hi) break;
      const px = x(price);
      const py = y(curve[i] as number);
      if (count === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
      count += 1;
    }
    if (count >= 2) ctx.stroke();
    ctx.setLineDash([]);
  };
  drawMedianCurve(askCurve, askAnchor, ASK_COLOR, 1);
  drawMedianCurve(bidCurve, bidAnchor, BID_COLOR, -1);

  drawSide(asks, ASK_COLOR);
  drawSide(bids, BID_COLOR);

  // Mid line.
  if (frame.mid !== null && frame.mid >= lo && frame.mid <= hi) {
    ctx.strokeStyle = SPREAD_COLOR;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x(frame.mid), plot.y0);
    ctx.lineTo(x(frame.mid), plot.y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
}

/** Slippage (cents) for one side over time up to the current frame; y scale from current frame only. */
export function drawSlippage(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  side: 'buy' | 'sell',
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h, theme } = prepared;

  const current: Frame | null = frames[uptoIndex] ?? null;
  if (!current || frames.length === 0) {
    drawEmpty(ctx, w, h, theme);
    return;
  }

  // Y domain from current frame for the chosen side only, min 1c.
  let maxCents = 1;
  let minCents = 0;
  for (const size of SLIP_SIZES) {
    const cents = slipCents(current.slip?.[side]?.[size], side, current.mid);
    if (cents !== null) {
      if (cents > maxCents) maxCents = cents;
      if (cents < minCents) minCents = cents;
    }
  }
  if (maxCents <= 0) maxCents = 1;

  const hasAny =
    (side === 'buy' ? current.asks.length > 0 : current.bids.length > 0) ||
    maxCents > 1 ||
    minCents < 0;
  if (!hasAny) {
    drawEmpty(ctx, w, h, theme);
    return;
  }

  const plot: Plot = { x0: 54, y0: 12, x1: w - 10, y1: h - 24 };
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

  // Grid: y at min, quarters, max (thirds when the plot is short); verticals at tMin, 0, tMax.
  ctx.font = FONT_SMALL;
  const slipFracs = plotH < 80 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  for (const frac of slipFracs) {
    const cents = minCents + range * frac;
    const gy = y(cents);
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = theme.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${cents.toFixed(1)}c`, plot.x0 - 5, gy);
  }
  if (minCents < 0) {
    ctx.strokeStyle = theme.ink;
    ctx.beginPath();
    ctx.moveTo(plot.x0, y(0));
    ctx.lineTo(plot.x1, y(0));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [tMin, 0, tMax]) {
    if (tick < tMin || tick > tMax) continue;
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
    ctx.textAlign = tick === tMin ? 'left' : tick === tMax ? 'right' : 'center';
    ctx.fillStyle = theme.ink;
    ctx.fillText(tick === 0 ? 'KO' : `${tick}`, x(tick), plot.y1 + 5);
  }

  const lastIndex = Math.min(uptoIndex, frames.length - 1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x0, plot.y0, plotW, plotH);
  ctx.clip();

  for (const size of SLIP_SIZES) {
    const color = SLIP_COLORS[size] ?? '#e2e8f0';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.4;

    let penDown = false;
    ctx.beginPath();
    for (let i = 0; i <= lastIndex; i += 1) {
      const frame = frames[i];
      const entry = frame.slip?.[side]?.[size];
      const cents = slipCents(entry, side, frame.mid);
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

    // Current point dot.
    const curEntry = current.slip?.[side]?.[size];
    const curCents = slipCents(curEntry, side, current.mid);
    if (curEntry?.ok && curCents !== null) {
      ctx.beginPath();
      ctx.arc(x(current.t), y(Math.max(minCents, Math.min(maxCents, curCents))), 2.6, 0, Math.PI * 2);
      ctx.fill();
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

/** USD (price×size) within 5c of mid per side; null when mid is missing. */
export function liquidityWithin5c(frame: Frame): Liquidity5c | null {
  if (frame.mid === null) return null;
  let bid = 0;
  for (const [price, size] of frame.bids) {
    if (price >= frame.mid - 0.05) bid += price * size;
  }
  let ask = 0;
  for (const [price, size] of frame.asks) {
    if (price <= frame.mid + 0.05) ask += price * size;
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
  theme: Theme,
): void {
  ctx.fillStyle = theme.canvas;
  ctx.fillRect(plot.x0, plot.y0, plot.x1 - plot.x0, stripH);
  ctx.fillStyle = theme.outline;
  for (let dy = plot.y0 + 4; dy < plot.y0 + stripH; dy += 7) {
    for (let dx = plot.x0 + 2; dx < plot.x1; dx += 8) {
      ctx.fillRect(dx, dy, 1.5, 1.5);
    }
  }
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(plot.x0, plot.y0 + stripH);
  ctx.lineTo(plot.x1, plot.y0 + stripH);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = FONT_SMALL;
  const textW = ctx.measureText(label).width;
  ctx.fillStyle = theme.canvas;
  ctx.fillRect(plot.x1 - 6 - textW - 6, plot.y0 + 1, textW + 12, stripH - 2);
  ctx.fillStyle = theme.ink;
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
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h, theme } = prepared;

  if (frames.length === 0) {
    drawEmpty(ctx, w, h, theme);
    return;
  }

  const plot: Plot = {
    x0: 60,
    y0: 12,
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
      drawCutoffStrip(ctx, plot, stripH, cutoffLabel, theme);
    }
    drawEmpty(ctx, w, h, theme);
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
    const fracs = dataPlotH < 80 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
    yTicks = fracs.map((frac) => lo + (hi - lo) * frac);
  }
  if (dataPlotH < 80 && yTicks.length > 3) {
    yTicks = [yTicks[0], yTicks[Math.floor(yTicks.length / 2)], yTicks[yTicks.length - 1]];
  }
  for (const tick of yTicks) {
    const gy = yFor(tick);
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = theme.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatY(tick), plot.x0 - 5, gy);
  }
  if (!logScale && lo < 0) {
    ctx.strokeStyle = theme.ink;
    ctx.beginPath();
    ctx.moveTo(plot.x0, yFor(0));
    ctx.lineTo(plot.x1, yFor(0));
    ctx.stroke();
  }

  // X grid: tMin, KO, tMax.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [tMin, 0, tMax]) {
    if (tick < tMin || tick > tMax) continue;
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(tick), dataPlot.y0);
    ctx.lineTo(x(tick), dataPlot.y1);
    ctx.stroke();
    ctx.textAlign = tick === tMin ? 'left' : tick === tMax ? 'right' : 'center';
    ctx.fillStyle = theme.ink;
    ctx.fillText(tick === 0 ? 'KO' : `${tick}`, x(tick), plot.y1 + 5);
  }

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
    drawCutoffStrip(ctx, plot, stripH, cutoffLabel, theme);
  }
  ctx.textAlign = 'left';
}

/** Spread (cents) walk over frames 0…uptoIndex on the −600…+600s axis; values above capCents excluded (null), not clamped. */
export function drawSpread(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  capCents: number | null = null,
): void {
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
    [{ values, color: SPREAD_COLOR, label: 'spread' }],
    false,
    (value) => `${value.toFixed(1)}c`,
    cutoffLabel,
  );
}

/** Median of values, or null when empty. */
function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  }
  return sorted[mid] as number;
}

/** Pre-game median cumulative USD depth per offset bin (0…0.50 from best), or null when no usable pre-KO frames for the side. */
function preMedianCurve(frames: Frame[], side: 'bid' | 'ask'): number[] | null {
  const perBin: number[][] = PRE_MEDIAN_OFFSETS.map(() => []);
  let usable = 0;
  for (const frame of frames) {
    if (frame.t >= 0) continue;
    const raw = side === 'bid' ? frame.bids : frame.asks;
    if (raw.length === 0) continue;
    const levels = [...raw].sort((a, b) => (side === 'ask' ? a[0] - b[0] : b[0] - a[0]));
    const anchor = levels[0]?.[0];
    if (anchor === undefined) continue;
    usable += 1;
    let cum = 0;
    let idx = 0;
    for (let bin = 0; bin < PRE_MEDIAN_OFFSETS.length; bin += 1) {
      const offset = PRE_MEDIAN_OFFSETS[bin] as number;
      while (idx < levels.length) {
        const level = levels[idx] as [number, number];
        const within =
          side === 'ask'
            ? level[0] <= anchor + offset + 1e-12
            : level[0] >= anchor - offset - 1e-12;
        if (!within) break;
        cum += level[0] * level[1];
        idx += 1;
      }
      (perBin[bin] as number[]).push(cum);
    }
  }
  if (usable === 0) return null;
  return perBin.map((values) => medianOf(values) ?? 0);
}

/** Liquidity in USD ≤5c of mid (bid/ask) walk over frames 0…uptoIndex; optional log10 y. */
export function drawLiquidity(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  logScale: boolean,
): void {
  const liq = frames.map((f) => liquidityWithin5c(f));
  drawTimeSeries(
    canvas,
    frames,
    uptoIndex,
    [
      {
        values: liq.map((entry) => (entry === null ? null : entry.bid)),
        color: BID_COLOR,
        label: 'bid ≤5c',
      },
      {
        values: liq.map((entry) => (entry === null ? null : entry.ask)),
        color: ASK_COLOR,
        label: 'ask ≤5c',
      },
    ],
    logScale,
    formatUsd,
  );
}
