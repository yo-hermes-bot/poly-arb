import type { Frame, SlipEntry } from './types';

export const SLIP_SIZES = ['10', '100', '500', '1000'] as const;

export const SLIP_COLORS: Record<string, string> = {
  '10': '#60a5fa',
  '100': '#34d399',
  '500': '#fbbf24',
  '1000': '#f472b6',
};

const GRID = '#1e293b';
const TEXT = '#94a3b8';
const BID_COLOR = '#34d399';
const ASK_COLOR = '#f87171';
const FONT = '11px system-ui, sans-serif';
const FONT_SMALL = '10px system-ui, sans-serif';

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

export function formatSigned(value: number): string {
  if (value > 0) return `+${formatSize(value)}`;
  return formatSize(value);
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
  ctx.font = FONT;
  ctx.fillStyle = TEXT;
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

/** Depth map: price 0..1 on x, cumulative size from best bid/ask on y. */
export function drawDepthMap(canvas: HTMLCanvasElement, frame: Frame | null): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;

  if (!frame || (frame.bids.length === 0 && frame.asks.length === 0)) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot: Plot = { x0: 52, y0: 14, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const asks = [...frame.asks].sort((a, b) => a[0] - b[0]);
  const bids = [...frame.bids].sort((a, b) => b[0] - a[0]);
  const askTotal = asks.reduce((sum, [, size]) => sum + size, 0);
  const bidTotal = bids.reduce((sum, [, size]) => sum + size, 0);
  const ymax = Math.max(askTotal, bidTotal, 1);

  const x = (price: number): number => plot.x0 + clipPrice(price) * plotW;
  const y = (cum: number): number => plot.y1 - (cum / ymax) * plotH;

  // Grid: horizontal at 0, quarters, max (max labelled).
  ctx.font = FONT_SMALL;
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const gy = y(ymax * frac);
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatSize(ymax * frac), plot.x0 - 5, gy);
  }

  // X ticks at 0, .25, .5, .75, 1.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    ctx.fillStyle = TEXT;
    ctx.fillText(tick.toFixed(2).replace(/0$/, ''), x(tick), plot.y1 + 5);
    ctx.strokeStyle = GRID;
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
      cum += size;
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

  drawSide(asks, ASK_COLOR);
  drawSide(bids, BID_COLOR);

  // Mid line.
  if (frame.mid !== null) {
    ctx.strokeStyle = '#e2e8f0';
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
  ctx.fillStyle = ASK_COLOR;
  ctx.fillText('ask →', plot.x1, plot.y0 + 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = BID_COLOR;
  ctx.fillText('← bid', plot.x0 + 1, plot.y0 + 1);
  ctx.fillStyle = TEXT;
  ctx.textAlign = 'left';
}

/** Slippage over time up to the current frame; y scale from current frame only. */
export function drawSlippage(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;

  const current: Frame | null = frames[uptoIndex] ?? null;
  if (!current || frames.length === 0) {
    drawEmpty(ctx, w, h);
    return;
  }

  // Y domain from current frame across all 8 series, min 1c.
  let maxCents = 1;
  let minCents = 0;
  for (const size of SLIP_SIZES) {
    for (const side of ['buy', 'sell'] as const) {
      const cents = slipCents(current.slip?.[side]?.[size], side, current.mid);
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

  const plot: Plot = { x0: 46, y0: 30, x1: w - 10, y1: h - 24 };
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

  // Legend: 4 sizes x 2 rows (buy solid, sell dashed).
  ctx.font = FONT_SMALL;
  ctx.textBaseline = 'middle';
  const colW = plotW / SLIP_SIZES.length;
  SLIP_SIZES.forEach((size, i) => {
    const lx = plot.x0 + i * colW;
    const color = SLIP_COLORS[size] ?? '#e2e8f0';
    const sides = [
      { side: 'buy' as const, ly: 7 },
      { side: 'sell' as const, ly: 18 },
    ];
    for (const { side, ly } of sides) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash(side === 'sell' ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = TEXT;
      ctx.textAlign = 'left';
      ctx.fillText(`$${size}`, lx + 20, ly + 0.5);
    }
  });

  // Grid: y at min, quarters, max; verticals at tMin, 0, tMax.
  ctx.font = FONT_SMALL;
  for (const cents of [
    minCents,
    minCents + range * 0.25,
    (minCents + maxCents) / 2,
    minCents + range * 0.75,
    maxCents,
  ]) {
    const gy = y(cents);
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${cents.toFixed(1)}c`, plot.x0 - 5, gy);
  }
  if (minCents < 0) {
    ctx.strokeStyle = TEXT;
    ctx.beginPath();
    ctx.moveTo(plot.x0, y(0));
    ctx.lineTo(plot.x1, y(0));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [tMin, 0, tMax]) {
    if (tick < tMin || tick > tMax) continue;
    ctx.strokeStyle = GRID;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.fillText(tick === 0 ? 'KO' : `${tick}`, x(tick), plot.y1 + 5);
  }

  const lastIndex = Math.min(uptoIndex, frames.length - 1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x0, plot.y0, plotW, plotH);
  ctx.clip();

  for (const size of SLIP_SIZES) {
    const color = SLIP_COLORS[size] ?? '#e2e8f0';
    for (const side of ['buy', 'sell'] as const) {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash(side === 'sell' ? [5, 3] : []);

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
      ctx.setLineDash([]);

      // Current point dot.
      const curEntry = current.slip?.[side]?.[size];
      const curCents = slipCents(curEntry, side, current.mid);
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

/** Size within 5c of mid per side; null when mid is missing. */
export function liquidityWithin5c(frame: Frame): Liquidity5c | null {
  if (frame.mid === null) return null;
  let bid = 0;
  for (const [price, size] of frame.bids) {
    if (price >= frame.mid - 0.05) bid += size;
  }
  let ask = 0;
  for (const [price, size] of frame.asks) {
    if (price <= frame.mid + 0.05) ask += size;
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
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(plot.x0, plot.y0, plot.x1 - plot.x0, stripH);
  ctx.fillStyle = '#64748b';
  for (let dy = plot.y0 + 4; dy < plot.y0 + stripH; dy += 7) {
    for (let dx = plot.x0 + 2; dx < plot.x1; dx += 8) {
      ctx.fillRect(dx, dy, 1.5, 1.5);
    }
  }
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(plot.x0, plot.y0 + stripH);
  ctx.lineTo(plot.x1, plot.y0 + stripH);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = FONT_SMALL;
  const textW = ctx.measureText(label).width;
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(plot.x1 - 6 - textW - 6, plot.y0 + 1, textW + 12, stripH - 2);
  ctx.fillStyle = '#94a3b8';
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
  const { ctx, w, h } = prepared;

  if (frames.length === 0) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot: Plot = {
    x0: 52,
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

  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  for (const def of seriesDefs) {
    for (const value of def.values) {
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
      ctx.fillStyle = TEXT;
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
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatY(tick), plot.x0 - 5, gy);
  }
  if (!logScale && lo < 0) {
    ctx.strokeStyle = TEXT;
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
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(tick), dataPlot.y0);
    ctx.lineTo(x(tick), dataPlot.y1);
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.fillText(tick === 0 ? 'KO' : `${tick}`, x(tick), plot.y1 + 5);
  }

  const cursorIndex = Math.min(Math.max(0, uptoIndex), frames.length - 1);
  const cursorFrame = frames[cursorIndex];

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

  // Cursor at the current frame.
  if (cursorFrame) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x(cursorFrame.t), dataPlot.y0);
    ctx.lineTo(x(cursorFrame.t), dataPlot.y1);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const def of seriesDefs) {
      const value = def.values[cursorIndex];
      if (value === null || value === undefined || !Number.isFinite(value)) continue;
      ctx.beginPath();
      ctx.arc(x(cursorFrame.t), yFor(value), 2.6, 0, Math.PI * 2);
      ctx.fillStyle = def.color;
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.setLineDash([]);
  if (cutoffLabel !== null) {
    drawCutoffStrip(ctx, plot, stripH, cutoffLabel);
  }
  ctx.textAlign = 'left';
}

/** Spread (cents) over the full −600…+600s window; values above capCents excluded (null), not clamped. */
export function drawSpread(
  canvas: HTMLCanvasElement,
  frames: Frame[],
  uptoIndex: number,
  capCents: number | null = null,
): void {
  let excluded = 0;
  const values = frames.map((f) => {
    const value = spreadCents(f);
    if (value === null || capCents === null) return value;
    if (value > capCents) {
      excluded += 1;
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
    [{ values, color: '#fbbf24', label: 'spread' }],
    false,
    (value) => `${value.toFixed(1)}c`,
    cutoffLabel,
  );
}

/** Liquidity ≤5c of mid (bid/ask shares) over the full window; optional log10 y. */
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
    formatSize,
  );
}

function aggregateBins(levels: Array<[number, number]>): number[] {
  const bins = new Array<number>(100).fill(0);
  for (const [price, size] of levels) {
    if (!Number.isFinite(price) || !Number.isFinite(size)) continue;
    const idx = Math.min(99, Math.max(0, Math.floor(price * 100)));
    bins[idx] += size;
  }
  return bins;
}

/** Depth change since KO: 1c bins, diverging delta vs baseline (t=0) frame. */
export function drawDepthChange(
  canvas: HTMLCanvasElement,
  frame: Frame | null,
  baseline: Frame | null,
): void {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;

  if (!frame || (frame.bids.length === 0 && frame.asks.length === 0)) {
    drawEmpty(ctx, w, h);
    return;
  }

  const cur = aggregateBins([...frame.bids, ...frame.asks]);
  const base = baseline ? aggregateBins([...baseline.bids, ...baseline.asks]) : new Array<number>(100).fill(0);

  let domMin = 99;
  let domMax = 0;
  for (let i = 0; i < 100; i += 1) {
    if ((cur[i] ?? 0) > 0 || (base[i] ?? 0) > 0) {
      if (i < domMin) domMin = i;
      if (i > domMax) domMax = i;
    }
  }
  if (domMin > domMax) {
    drawEmpty(ctx, w, h);
    return;
  }
  domMin = Math.max(0, domMin - 5);
  domMax = Math.min(99, domMax + 5);

  const plot: Plot = { x0: 46, y0: 12, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const binCount = domMax - domMin + 1;
  const barW = plotW / binCount;

  let maxAbs = 1;
  const deltas: number[] = [];
  for (let i = domMin; i <= domMax; i += 1) {
    const delta = (cur[i] ?? 0) - (base[i] ?? 0);
    deltas.push(delta);
    if (Math.abs(delta) > maxAbs) maxAbs = Math.abs(delta);
  }

  const zeroY = plot.y0 + plotH / 2;
  const yFor = (value: number): number => zeroY - (value / maxAbs) * (plotH / 2);

  ctx.font = FONT_SMALL;
  for (const value of [maxAbs, maxAbs / 2, 0, -maxAbs / 2, -maxAbs]) {
    const gy = yFor(value);
    ctx.strokeStyle = value === 0 ? '#475569' : GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatSigned(value), plot.x0 - 5, gy);
  }

  deltas.forEach((delta, i) => {
    if (delta === 0) return;
    const bx = plot.x0 + i * barW;
    const by = yFor(delta);
    const top = Math.min(zeroY, by);
    const height = Math.max(1, Math.abs(zeroY - by));
    ctx.fillStyle = delta > 0 ? '#34d399' : '#f87171';
    ctx.fillRect(bx, top, Math.max(1, barW - 0.5), height);
  });

  ctx.textBaseline = 'top';
  ctx.fillStyle = TEXT;
  const labels: Array<[number, string, CanvasTextAlign]> = [
    [plot.x0, (domMin / 100).toFixed(2), 'left'],
    [(plot.x0 + plot.x1) / 2, (((domMin + domMax + 1) / 2) / 100).toFixed(2), 'center'],
    [plot.x1, ((domMax + 1) / 100).toFixed(2), 'right'],
  ];
  for (const [lx, text, align] of labels) {
    ctx.textAlign = align;
    ctx.fillText(text, lx, plot.y1 + 5);
  }
  ctx.textAlign = 'left';
}
