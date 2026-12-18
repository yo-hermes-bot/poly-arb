import * as d3 from 'd3';
import type { Frame, SlipEntry } from './types';

export const SLIP_SIZES = ['10', '100', '500', '1000'] as const;

const CHART_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";

type NumScale = d3.ScaleLinear<number, number>;
type GSelection = d3.Selection<SVGGElement, unknown, null, undefined>;
type SvgSelection = d3.Selection<SVGSVGElement, unknown, null, undefined>;

interface Palette {
  bid: string;
  ask: string;
  spread: string;
  grid: string;
  axis: string;
  tick: string;
  mid: string;
  slip: Record<string, string>;
}

interface PlotSetup {
  svg: SvgSelection;
  g: GSelection;
  width: number;
  height: number;
  innerWidth: number;
  innerHeight: number;
  palette: Palette;
}

interface TimePoint {
  t: number;
  v: number | null;
}

interface DepthPoint {
  price: number;
  cum: number;
}

interface SlipMarker {
  x: number;
  y: number;
  color: string;
}

interface LegendItem {
  color: string;
  label: string;
  x: number;
}

/** Formats a USD amount as $1.2k / $840 / -$5. */
export function formatUsd(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const text = (abs / 1000).toFixed(1).replace(/\.0$/, '');
    return `${sign}$${text}k`;
  }
  return `${sign}$${Math.round(abs).toString()}`;
}

/** Sums USD (price × size) within the mid±5c band per side; null when mid is missing. */
export function liquidityUsd(frame: Frame): { bid: number; ask: number } | null {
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

/** Ask minus bid spread in cents, or null when either best level is missing. */
export function spreadCents(frame: Frame): number | null {
  if (frame.best_bid === null || frame.best_ask === null) return null;
  return (frame.best_ask - frame.best_bid) * 100;
}

/** Slippage of one entry in cents against mid, or null when uncomputable. */
export function slipCents(
  entry: SlipEntry | undefined,
  side: 'buy' | 'sell',
  mid: number | null,
): number | null {
  if (!entry) return null;
  if (entry.slip !== null) return entry.slip * 100;
  if (entry.avg !== null && mid !== null) {
    return (side === 'buy' ? entry.avg - mid : mid - entry.avg) * 100;
  }
  return null;
}

function readVar(host: HTMLElement, name: string, fallback: string): string {
  const value = getComputedStyle(host).getPropertyValue(name).trim();
  return value.length > 0 ? value : fallback;
}

function paletteFor(host: HTMLElement): Palette {
  return {
    bid: readVar(host, '--bid', readVar(host, '--chart-1', '#14b8a6')),
    ask: readVar(host, '--ask', readVar(host, '--chart-4', '#f43f5e')),
    spread: readVar(host, '--spread', readVar(host, '--chart-2', '#f59e0b')),
    grid: readVar(host, '--chart-grid', readVar(host, '--line', '#e5e7eb')),
    axis: readVar(host, '--chart-axis', readVar(host, '--line-strong', '#d1d5db')),
    tick: readVar(host, '--chart-tick', readVar(host, '--ink-faint', '#6b7280')),
    mid: readVar(host, '--chart-8', readVar(host, '--line-strong', '#94a3b8')),
    slip: {
      '10': readVar(host, '--slip-10', readVar(host, '--chart-3', '#38bdf8')),
      '100': readVar(host, '--slip-100', readVar(host, '--chart-5', '#a78bfa')),
      '500': readVar(host, '--slip-500', readVar(host, '--chart-6', '#84cc16')),
      '1000': readVar(host, '--slip-1000', readVar(host, '--chart-7', '#fb923c')),
    },
  };
}

function setupPlot(host: HTMLElement, top: number): PlotSetup | null {
  host.replaceChildren();
  const width = host.clientWidth || 320;
  const height = host.clientHeight || 160;
  const palette = paletteFor(host);
  const svg = d3
    .select(host)
    .append('svg')
    .attr('width', width)
    .attr('height', height)
    .attr('xmlns', 'http://www.w3.org/2000/svg')
    .attr('role', 'img');
  const margin = { left: 46, right: 14, top, bottom: 18 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  if (innerWidth <= 0 || innerHeight <= 0) return null;
  const g = svg
    .append('g')
    .attr('transform', `translate(${margin.left},${margin.top})`);
  return { svg, g, width, height, innerWidth, innerHeight, palette };
}

function drawEmpty(svg: SvgSelection, width: number, height: number, palette: Palette): void {
  svg
    .append('text')
    .attr('x', width / 2)
    .attr('y', height / 2)
    .attr('text-anchor', 'middle')
    .attr('dominant-baseline', 'middle')
    .attr('font-family', CHART_FONT)
    .attr('font-size', '11px')
    .attr('fill', palette.tick)
    .text('no book');
}

function styleAxisText(selection: d3.Selection<SVGGElement, unknown, null, undefined>, palette: Palette): void {
  selection
    .selectAll('text')
    .attr('font-family', CHART_FONT)
    .attr('font-size', '10px')
    .attr('fill', palette.tick);
  selection.selectAll('.tick line').attr('stroke', palette.grid).attr('stroke-width', 1);
  selection.select('.domain').attr('stroke', palette.axis).attr('fill', 'none');
}

function addYAxis(
  g: GSelection,
  scale: NumScale,
  ticks: number[],
  format: (value: number) => string,
  innerWidth: number,
  palette: Palette,
): void {
  const axis = d3
    .axisLeft(scale)
    .tickValues(ticks)
    .tickFormat((tick) => format(Number(tick)))
    .tickSize(-innerWidth)
    .tickPadding(6);
  const group = g.append('g').call(axis);
  styleAxisText(group, palette);
}

function addXAxis(
  g: GSelection,
  scale: NumScale,
  ticks: number[],
  format: (value: number) => string,
  innerHeight: number,
  palette: Palette,
): void {
  const axis = d3
    .axisBottom(scale)
    .tickValues(ticks)
    .tickFormat((tick) => format(Number(tick)))
    .tickSize(-innerHeight)
    .tickPadding(4);
  const group = g.append('g').call(axis);
  styleAxisText(group, palette);
}

function timeScale(frames: Frame[], innerWidth: number): NumScale {
  const tMin = frames[0].t;
  const tMax = frames[frames.length - 1].t;
  return d3
    .scaleLinear()
    .domain([tMin, tMax > tMin ? tMax : tMin + 1])
    .range([0, innerWidth]);
}

function timeTicks(frames: Frame[]): number[] {
  const tMin = frames[0].t;
  const tMax = frames[frames.length - 1].t;
  const ticks = [tMin];
  if (0 >= tMin && 0 <= tMax && tMin !== 0 && tMax !== 0) ticks.push(0);
  if (tMax !== tMin) ticks.push(tMax);
  return ticks;
}

function formatTimeTick(tick: number): string {
  return tick === 0 ? 'KO' : `${tick}`;
}

function fracTicks(lo: number, hi: number): number[] {
  return [0, 0.25, 0.5, 0.75, 1].map((frac) => lo + (hi - lo) * frac);
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function clipPrice(price: number): number {
  return clamp(price, 0, 1);
}

function addCursor(g: GSelection, scale: NumScale, t: number, innerHeight: number, palette: Palette): void {
  g.append('line')
    .attr('x1', scale(t))
    .attr('x2', scale(t))
    .attr('y1', 0)
    .attr('y2', innerHeight)
    .attr('stroke', palette.tick)
    .attr('stroke-width', 1)
    .attr('stroke-dasharray', '4 3')
    .attr('opacity', 0.7);
}

function addSeriesLine(
  g: GSelection,
  points: TimePoint[],
  x: NumScale,
  y: NumScale,
  color: string,
  fallback: number,
): void {
  const line = d3
    .line<TimePoint>()
    .x((d) => x(d.t))
    .y((d) => y(d.v ?? fallback))
    .defined((d) => d.v !== null);
  g.append('path')
    .attr('fill', 'none')
    .attr('stroke', color)
    .attr('stroke-width', 1.5)
    .attr('d', line(points));
}

function addLegend(g: GSelection, items: LegendItem[], y: number, palette: Palette): void {
  const group = g.selectAll('g.legend-item').data(items).join('g').attr('class', 'legend-item');
  group
    .append('line')
    .attr('x1', (d) => d.x)
    .attr('x2', (d) => d.x + 16)
    .attr('y1', y)
    .attr('y2', y)
    .attr('stroke', (d) => d.color)
    .attr('stroke-width', 1.6);
  group
    .append('text')
    .attr('x', (d) => d.x + 20)
    .attr('y', y)
    .attr('dominant-baseline', 'middle')
    .attr('font-family', CHART_FONT)
    .attr('font-size', '10px')
    .attr('fill', palette.tick)
    .text((d) => d.label);
}

function cumulativePoints(levels: Array<[number, number]>): DepthPoint[] {
  if (levels.length === 0) return [];
  const points: DepthPoint[] = [{ price: clipPrice(levels[0][0]), cum: 0 }];
  let cum = 0;
  for (const [price, size] of levels) {
    cum += price * size;
    points.push({ price: clipPrice(price), cum });
  }
  return points;
}

/** Depth map: price 0..1 on x, cumulative USD from best bid/ask on y. */
export function renderDepthMap(host: HTMLElement, frame: Frame | null): void {
  const setup = setupPlot(host, 10);
  if (!setup) return;
  const { svg, g, width, height, innerWidth, innerHeight, palette } = setup;

  if (!frame || (frame.bids.length === 0 && frame.asks.length === 0)) {
    drawEmpty(svg, width, height, palette);
    return;
  }

  const asks = [...frame.asks].sort((a, b) => a[0] - b[0]);
  const bids = [...frame.bids].sort((a, b) => b[0] - a[0]);
  const askPoints = cumulativePoints(asks);
  const bidPoints = cumulativePoints(bids);
  const askTotal = askPoints.length > 0 ? askPoints[askPoints.length - 1].cum : 0;
  const bidTotal = bidPoints.length > 0 ? bidPoints[bidPoints.length - 1].cum : 0;
  const ymax = Math.max(askTotal, bidTotal, 1);

  const x = d3.scaleLinear().domain([0, 1]).range([0, innerWidth]);
  const y = d3.scaleLinear().domain([0, ymax]).range([innerHeight, 0]);

  addYAxis(g, y, fracTicks(0, ymax), formatUsd, innerWidth, palette);
  addXAxis(
    g,
    x,
    [0, 0.25, 0.5, 0.75, 1],
    (tick) => tick.toFixed(2).replace(/0$/, ''),
    innerHeight,
    palette,
  );

  if (frame.best_bid !== null && frame.best_ask !== null && frame.best_ask >= frame.best_bid) {
    g.append('rect')
      .attr('x', x(clipPrice(frame.best_bid)))
      .attr('y', 0)
      .attr('width', x(clipPrice(frame.best_ask)) - x(clipPrice(frame.best_bid)))
      .attr('height', innerHeight)
      .attr('fill', palette.spread)
      .attr('fill-opacity', 0.12);
  }

  const drawSide = (points: DepthPoint[], color: string): void => {
    if (points.length === 0) return;
    const area = d3
      .area<DepthPoint>()
      .x((d) => x(d.price))
      .y0(y(0))
      .y1((d) => y(d.cum));
    g.append('path')
      .attr('d', area(points))
      .attr('fill', color)
      .attr('fill-opacity', 0.18)
      .attr('stroke', color)
      .attr('stroke-width', 1.6);
    g.append('circle')
      .attr('cx', x(points[0].price))
      .attr('cy', y(0))
      .attr('r', 2.5)
      .attr('fill', color);
  };

  drawSide(askPoints, palette.ask);
  drawSide(bidPoints, palette.bid);

  if (frame.mid !== null) {
    g.append('line')
      .attr('x1', x(clipPrice(frame.mid)))
      .attr('x2', x(clipPrice(frame.mid)))
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', palette.mid)
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '4 3');
  }

  if (innerWidth >= 160) {
    const halo = readVar(host, '--color-surface-raised', '#ffffff');
    g.append('text')
      .attr('x', innerWidth - 2)
      .attr('y', 10)
      .attr('text-anchor', 'end')
      .attr('font-family', CHART_FONT)
      .attr('font-size', '10px')
      .attr('fill', palette.ask)
      .attr('stroke', halo)
      .attr('stroke-width', 3)
      .attr('paint-order', 'stroke')
      .text('ask →');
    g.append('text')
      .attr('x', 2)
      .attr('y', 10)
      .attr('font-family', CHART_FONT)
      .attr('font-size', '10px')
      .attr('fill', palette.bid)
      .attr('stroke', halo)
      .attr('stroke-width', 3)
      .attr('paint-order', 'stroke')
      .text('← bid');
  }
}

/** Slippage in cents over time up to the cursor for one side; y domain from the current frame only. */
export function renderSlippage(
  host: HTMLElement,
  frames: Frame[],
  uptoIndex: number,
  side: 'buy' | 'sell',
): void {
  const setup = setupPlot(host, 20);
  if (!setup) return;
  const { svg, g, width, height, innerWidth, innerHeight, palette } = setup;

  const current: Frame | null = frames[uptoIndex] ?? null;
  if (!current || frames.length === 0) {
    drawEmpty(svg, width, height, palette);
    return;
  }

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
    current.bids.length > 0 || current.asks.length > 0 || maxCents > 1 || minCents < 0;
  if (!hasAny) {
    drawEmpty(svg, width, height, palette);
    return;
  }

  const x = timeScale(frames, innerWidth);
  const y = d3.scaleLinear().domain([minCents, maxCents]).range([innerHeight, 0]);
  const formatCents = (value: number): string => `${value.toFixed(1)}c`;

  addYAxis(g, y, fracTicks(minCents, maxCents), formatCents, innerWidth, palette);
  addXAxis(g, x, timeTicks(frames), formatTimeTick, innerHeight, palette);

  const colW = innerWidth / SLIP_SIZES.length;
  addLegend(
    g,
    SLIP_SIZES.map((size, i) => ({
      color: palette.slip[size] ?? palette.tick,
      label: `$${size}`,
      x: i * colW,
    })),
    -10,
    palette,
  );

  const lastIndex = Math.min(Math.max(uptoIndex, 0), frames.length - 1);
  const markers: SlipMarker[] = [];

  for (const size of SLIP_SIZES) {
    const color = palette.slip[size] ?? palette.tick;
    const points: TimePoint[] = frames.slice(0, lastIndex + 1).map((frame) => {
      const entry = frame.slip?.[side]?.[size];
      const cents = slipCents(entry, side, frame.mid);
      if (entry && !entry.ok) {
        markers.push({
          x: x(frame.t),
          y: y(cents !== null ? clamp(cents, minCents, maxCents) : minCents),
          color,
        });
        return { t: frame.t, v: null };
      }
      return { t: frame.t, v: cents === null ? null : clamp(cents, minCents, maxCents) };
    });
    addSeriesLine(g, points, x, y, color, minCents);

    const curEntry = current.slip?.[side]?.[size];
    const curCents = slipCents(curEntry, side, current.mid);
    if (curEntry?.ok && curCents !== null) {
      g.append('circle')
        .attr('cx', x(current.t))
        .attr('cy', y(clamp(curCents, minCents, maxCents)))
        .attr('r', 2.6)
        .attr('fill', color);
    }
  }

  const markerGroups = g
    .selectAll('g.slip-marker')
    .data(markers)
    .join('g')
    .attr('class', 'slip-marker')
    .attr('stroke', (d) => d.color)
    .attr('stroke-width', 1.4)
    .attr('fill', 'none');
  markerGroups
    .append('line')
    .attr('x1', (d) => d.x - 3.5)
    .attr('y1', (d) => d.y - 3.5)
    .attr('x2', (d) => d.x + 3.5)
    .attr('y2', (d) => d.y + 3.5);
  markerGroups
    .append('line')
    .attr('x1', (d) => d.x + 3.5)
    .attr('y1', (d) => d.y - 3.5)
    .attr('x2', (d) => d.x - 3.5)
    .attr('y2', (d) => d.y + 3.5);

  addCursor(g, x, frames[lastIndex].t, innerHeight, palette);
}

/** Spread in cents over time up to the cursor; values above capCents are gaps. */
export function renderSpread(
  host: HTMLElement,
  frames: Frame[],
  uptoIndex: number,
  capCents: number | null,
): void {
  const setup = setupPlot(host, 14);
  if (!setup) return;
  const { svg, g, width, height, innerWidth, innerHeight, palette } = setup;

  if (frames.length === 0) {
    drawEmpty(svg, width, height, palette);
    return;
  }

  const cursorIndex = Math.min(Math.max(uptoIndex, 0), frames.length - 1);
  let excluded = 0;
  const points: TimePoint[] = frames.map((frame, i) => {
    const value = spreadCents(frame);
    if (value === null || capCents === null) return { t: frame.t, v: value };
    if (value > capCents) {
      if (i <= cursorIndex) excluded += 1;
      return { t: frame.t, v: null };
    }
    return { t: frame.t, v: value };
  });
  const note = capCents !== null && excluded > 0 ? `>${capCents}c excluded` : null;

  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  for (let i = 0; i <= cursorIndex; i += 1) {
    const value = points[i].v;
    if (value === null || !Number.isFinite(value)) continue;
    if (value < minVal) minVal = value;
    if (value > maxVal) maxVal = value;
  }

  const addNote = (): void => {
    if (note === null) return;
    g.append('text')
      .attr('x', innerWidth - 2)
      .attr('y', 10)
      .attr('text-anchor', 'end')
      .attr('font-family', CHART_FONT)
      .attr('font-size', '10px')
      .attr('fill', palette.tick)
      .text(note);
  };

  if (!Number.isFinite(maxVal)) {
    drawEmpty(svg, width, height, palette);
    addNote();
    return;
  }

  const lo = minVal >= 0 ? 0 : minVal;
  const hi = maxVal > 0 ? maxVal : 1;
  const x = timeScale(frames, innerWidth);
  const y = d3.scaleLinear().domain([lo, hi]).range([innerHeight, 0]);
  const formatCents = (value: number): string => `${value.toFixed(1)}c`;

  addYAxis(g, y, fracTicks(lo, hi), formatCents, innerWidth, palette);
  addXAxis(g, x, timeTicks(frames), formatTimeTick, innerHeight, palette);
  addSeriesLine(g, points.slice(0, cursorIndex + 1), x, y, palette.spread, lo);
  addCursor(g, x, frames[cursorIndex].t, innerHeight, palette);
  addNote();
}

/** Liquidity ≤5c in USD over time up to the cursor, with optional log10(v+1) scale. */
export function renderLiquidity(
  host: HTMLElement,
  frames: Frame[],
  uptoIndex: number,
  logScale: boolean,
): void {
  const setup = setupPlot(host, 20);
  if (!setup) return;
  const { svg, g, width, height, innerWidth, innerHeight, palette } = setup;

  if (frames.length === 0) {
    drawEmpty(svg, width, height, palette);
    return;
  }

  const cursorIndex = Math.min(Math.max(uptoIndex, 0), frames.length - 1);
  const liq = frames.map((frame) => liquidityUsd(frame));
  const bidPoints: TimePoint[] = frames.map((frame, i) => ({
    t: frame.t,
    v: liq[i] === null || liq[i] === undefined ? null : liq[i].bid,
  }));
  const askPoints: TimePoint[] = frames.map((frame, i) => ({
    t: frame.t,
    v: liq[i] === null || liq[i] === undefined ? null : liq[i].ask,
  }));

  let maxVal = Number.NEGATIVE_INFINITY;
  for (let i = 0; i <= cursorIndex; i += 1) {
    for (const value of [bidPoints[i].v, askPoints[i].v]) {
      if (value === null || !Number.isFinite(value)) continue;
      if (value > maxVal) maxVal = value;
    }
  }
  if (!Number.isFinite(maxVal)) {
    drawEmpty(svg, width, height, palette);
    return;
  }

  const hi = maxVal > 0 ? maxVal : 1;
  const transform = (value: number): number =>
    logScale ? Math.log10(Math.max(0, value) + 1) : value;
  const x = timeScale(frames, innerWidth);
  const y = d3
    .scaleLinear()
    .domain([0, transform(hi)])
    .range([innerHeight, 0]);

  let yTicks: number[];
  if (logScale) {
    yTicks = [0];
    for (let p = 0; ; p += 1) {
      const val = 10 ** p;
      if (val > hi) break;
      yTicks.push(val);
    }
  } else {
    yTicks = fracTicks(0, hi);
  }
  const formatY = (value: number): string =>
    logScale ? formatUsd(10 ** value - 1) : formatUsd(value);

  addYAxis(
    g,
    y,
    yTicks.map(transform),
    formatY,
    innerWidth,
    palette,
  );
  addXAxis(g, x, timeTicks(frames), formatTimeTick, innerHeight, palette);
  addLegend(
    g,
    [
      { color: palette.bid, label: 'bid ≤5c', x: 0 },
      { color: palette.ask, label: 'ask ≤5c', x: 72 },
    ],
    -10,
    palette,
  );
  const toTransformed = (points: TimePoint[]): TimePoint[] =>
    points.map((point) => ({
      t: point.t,
      v: point.v === null ? null : transform(point.v),
    }));
  addSeriesLine(g, toTransformed(bidPoints.slice(0, cursorIndex + 1)), x, y, palette.bid, 0);
  addSeriesLine(g, toTransformed(askPoints.slice(0, cursorIndex + 1)), x, y, palette.ask, 0);
  addCursor(g, x, frames[cursorIndex].t, innerHeight, palette);
}
