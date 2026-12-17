// Plain-JS port of src/lib/draw.ts + readout logic from src/App.vue (light theme frozen).
const P = {
  paper: '#f1f2ed',
  surface: '#ffffff',
  ink: '#16190f',
  text: '#333a2e',
  muted: '#656c5f',
  line: '#dadcd2',
  lineStrong: '#c6c9bd',
  grid: '#e3e5dc',
  shade: 'rgba(22, 25, 15, 0.06)',
  bid: '#0b7a4b',
  ask: '#c43d2b',
  spread: '#8a6410',
  slip: { '10': '#3b6fd4', '100': '#0b7a4b', '500': '#8a6410', '1000': '#b03a8c' },
};

const SLIP_SIZES = ['10', '100', '500', '1000'];
const FONT = '13px "IBM Plex Mono", ui-monospace, monospace';
const FONT_SMALL = '12px "IBM Plex Mono", ui-monospace, monospace';

function formatSize(value) {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const text = (abs / 1000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${text}k`;
  }
  return `${sign}${Math.round(abs).toString()}`;
}

function prep(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const dpr = 2;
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

function drawEmpty(ctx, w, h, label = 'no book') {
  ctx.font = FONT;
  ctx.fillStyle = P.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2);
  ctx.textAlign = 'left';
}

function clipPrice(price) {
  return Math.min(1, Math.max(0, price));
}

function slipCents(entry, side, mid) {
  if (!entry) return null;
  if (entry.slip !== null) return entry.slip * 100;
  if (entry.avg !== null && mid !== null) {
    return (side === 'buy' ? entry.avg - mid : mid - entry.avg) * 100;
  }
  return null;
}

function drawX(ctx, x, y, color) {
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

const HT_BAND_FILL = 'rgba(217, 164, 65, 0.13)';

function formatWideTick(tick, short = false) {
  if (tick === 0) return 'KO';
  const sign = tick < 0 ? '-' : '+';
  const abs = Math.abs(Math.round(tick));
  const mm = String(Math.floor(abs / 60)).padStart(2, '0');
  if (short) return `${sign}${mm}`;
  const ss = String(abs % 60).padStart(2, '0');
  return `${sign}${mm}:${ss}`;
}

function xTicks(tMin, tMax) {
  const span = tMax - tMin;
  if (span > 1800) {
    return [tMin, tMin + span * 0.25, tMin + span * 0.5, tMin + span * 0.75, tMax];
  }
  return [tMin, 0, tMax];
}

function fillShadeBand(ctx, plot, x, shade) {
  if (!shade) return;
  const x0 = Math.max(plot.x0, x(shade[0]));
  const x1 = Math.min(plot.x1, x(shade[1]));
  if (x1 <= x0) return;
  ctx.fillStyle = HT_BAND_FILL;
  ctx.fillRect(x0, plot.y0, x1 - x0, plot.y1 - plot.y0);
}

function labelShadeBand(ctx, plot, x, shade, muted) {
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

function drawDepthMap(canvas, frame) {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;

  if (!frame || (frame.bids.length === 0 && frame.asks.length === 0)) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot = { x0: 60, y0: 14, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const asks = [...frame.asks].sort((a, b) => a[0] - b[0]);
  const bids = [...frame.bids].sort((a, b) => b[0] - a[0]);
  const askTotal = asks.reduce((sum, [, size]) => sum + size, 0);
  const bidTotal = bids.reduce((sum, [, size]) => sum + size, 0);
  const ymax = Math.max(askTotal, bidTotal, 1);

  const x = (price) => plot.x0 + clipPrice(price) * plotW;
  const y = (cum) => plot.y1 - (cum / ymax) * plotH;

  ctx.font = FONT_SMALL;
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const gy = y(ymax * frac);
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatSize(ymax * frac), plot.x0 - 5, gy);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    ctx.fillStyle = P.muted;
    ctx.fillText(tick.toFixed(2).replace(/0$/, ''), x(tick), plot.y1 + 5);
    ctx.strokeStyle = P.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
  }

  if (frame.best_bid !== null && frame.best_ask !== null && frame.best_ask >= frame.best_bid) {
    ctx.fillStyle = P.shade;
    ctx.fillRect(x(frame.best_bid), plot.y0, x(frame.best_ask) - x(frame.best_bid), plotH);
  }

  const drawSide = (levels, color) => {
    if (levels.length === 0) return;
    const points = [[levels[0][0], 0]];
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

    ctx.beginPath();
    ctx.arc(x(points[0][0]), y(0) - 1, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };

  drawSide(asks, P.ask);
  drawSide(bids, P.bid);

  if (frame.mid !== null) {
    ctx.strokeStyle = P.ink;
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
  ctx.fillStyle = P.ask;
  ctx.fillText('ask →', plot.x1, plot.y0 + 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = P.bid;
  ctx.fillText('← bid', plot.x0 + 1, plot.y0 + 1);
  ctx.fillStyle = P.muted;
  ctx.textAlign = 'left';
}

function drawSlippage(canvas, frames, uptoIndex, shade, side) {
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;

  const current = frames[uptoIndex] ?? null;
  if (!current || frames.length === 0) {
    drawEmpty(ctx, w, h);
    return;
  }

  const sides = side ? [side] : ['buy', 'sell'];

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

  const plot = { x0: 54, y0: side ? 19 : 30, x1: w - 10, y1: h - 24 };
  const plotW = plot.x1 - plot.x0;
  const plotH = plot.y1 - plot.y0;
  if (plotW <= 0 || plotH <= 0) return;

  const tMin = frames[0].t;
  const tMax = frames[frames.length - 1].t;
  const span = tMax > tMin ? tMax - tMin : 1;
  const x = (t) => plot.x0 + ((t - tMin) / span) * plotW;
  const range = maxCents - minCents;
  const y = (cents) => plot.y1 - ((cents - minCents) / range) * plotH;
  const yBottom = y(minCents);

  fillShadeBand(ctx, plot, x, shade);

  ctx.font = w < 270 ? '11px "IBM Plex Mono", ui-monospace, monospace' : FONT_SMALL;
  ctx.textBaseline = 'middle';
  const colW = plotW / SLIP_SIZES.length;
  SLIP_SIZES.forEach((size, i) => {
    const lx = plot.x0 + i * colW;
    const color = P.slip[size] ?? P.text;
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
      ctx.fillStyle = P.muted;
      ctx.textAlign = 'left';
      ctx.fillText(`$${size}`, lx + 20, ly + 0.5);
    });
  });

  ctx.font = FONT_SMALL;
  for (const cents of [
    minCents,
    minCents + range * 0.25,
    (minCents + maxCents) / 2,
    minCents + range * 0.75,
    maxCents,
  ]) {
    const gy = y(cents);
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${cents.toFixed(1)}c`, plot.x0 - 5, gy);
  }
  if (minCents < 0) {
    ctx.strokeStyle = P.muted;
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
    ctx.strokeStyle = P.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), plot.y0);
    ctx.lineTo(x(tick), plot.y1);
    ctx.stroke();
    ctx.fillStyle = P.muted;
    ctx.fillText(
      wideSpan ? formatWideTick(tick, plotW < 260) : tick === 0 ? 'KO' : `${tick}`,
      x(tick),
      plot.y1 + 5,
    );
  }
  if (wideSpan && 0 > tMin && 0 < tMax) {
    ctx.strokeStyle = P.grid;
    ctx.beginPath();
    ctx.moveTo(x(0), plot.y0);
    ctx.lineTo(x(0), plot.y1);
    ctx.stroke();
  }
  labelShadeBand(ctx, plot, x, shade, P.muted);

  const lastIndex = Math.min(uptoIndex, frames.length - 1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x0, plot.y0, plotW, plotH);
  ctx.clip();

  for (const size of SLIP_SIZES) {
    const color = P.slip[size] ?? P.text;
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

function spreadCents(frame) {
  if (frame.best_bid === null || frame.best_ask === null) return null;
  return (frame.best_ask - frame.best_bid) * 100;
}

function liquidityWithin5c(frame) {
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

function drawCutoffStrip(ctx, plot, stripH, label) {
  ctx.fillStyle = P.surface;
  ctx.fillRect(plot.x0, plot.y0, plot.x1 - plot.x0, stripH);
  ctx.fillStyle = P.lineStrong;
  for (let dy = plot.y0 + 4; dy < plot.y0 + stripH; dy += 7) {
    for (let dx = plot.x0 + 2; dx < plot.x1; dx += 8) {
      ctx.fillRect(dx, dy, 1.5, 1.5);
    }
  }
  ctx.strokeStyle = P.muted;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(plot.x0, plot.y0 + stripH);
  ctx.lineTo(plot.x1, plot.y0 + stripH);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = FONT_SMALL;
  const textW = ctx.measureText(label).width;
  ctx.fillStyle = P.surface;
  ctx.fillRect(plot.x1 - 6 - textW - 6, plot.y0 + 1, textW + 12, stripH - 2);
  ctx.fillStyle = P.muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, plot.x1 - 6, plot.y0 + stripH / 2);
  ctx.textAlign = 'left';
}

function drawTimeSeries(canvas, frames, uptoIndex, seriesDefs, logScale, formatY, cutoffLabel, shade) {
  cutoffLabel = cutoffLabel ?? null;
  shade = shade ?? null;
  const prepared = prep(canvas);
  if (!prepared) return;
  const { ctx, w, h } = prepared;

  if (frames.length === 0) {
    drawEmpty(ctx, w, h);
    return;
  }

  const plot = {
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
  const dataPlot = { x0: plot.x0, y0: dataY0, x1: plot.x1, y1: plot.y1 };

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
  const x = (t) => plot.x0 + ((t - tMin) / span) * plotW;
  const yFor = (value) => {
    if (logScale) {
      const denom = Math.log10(hi + 1);
      const frac = denom > 0 ? Math.log10(Math.max(0, value) + 1) / denom : 0;
      return plot.y1 - frac * dataPlotH;
    }
    return plot.y1 - ((value - lo) / (hi - lo || 1)) * dataPlotH;
  };

  fillShadeBand(ctx, dataPlot, x, shade);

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
      ctx.fillStyle = P.muted;
      ctx.textAlign = 'left';
      ctx.fillText(def.label, lx + 20, ly + 0.5);
    });
  }

  ctx.font = FONT_SMALL;
  let yTicks;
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
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x0, gy);
    ctx.lineTo(plot.x1, gy);
    ctx.stroke();
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatY(tick), plot.x0 - 5, gy);
  }
  if (!logScale && lo < 0) {
    ctx.strokeStyle = P.muted;
    ctx.beginPath();
    ctx.moveTo(plot.x0, yFor(0));
    ctx.lineTo(plot.x1, yFor(0));
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const wideSpan = span > 1800;
  for (const tick of xTicks(tMin, tMax)) {
    if (tick < tMin || tick > tMax) continue;
    ctx.strokeStyle = P.grid;
    ctx.beginPath();
    ctx.moveTo(x(tick), dataPlot.y0);
    ctx.lineTo(x(tick), dataPlot.y1);
    ctx.stroke();
    ctx.fillStyle = P.muted;
    ctx.fillText(
      wideSpan ? formatWideTick(tick, plotW < 260) : tick === 0 ? 'KO' : `${tick}`,
      x(tick),
      plot.y1 + 5,
    );
  }
  if (wideSpan && 0 > tMin && 0 < tMax) {
    ctx.strokeStyle = P.grid;
    ctx.beginPath();
    ctx.moveTo(x(0), dataPlot.y0);
    ctx.lineTo(x(0), dataPlot.y1);
    ctx.stroke();
  }
  labelShadeBand(ctx, dataPlot, x, shade, P.muted);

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

function drawSpread(canvas, frames, uptoIndex, capCents, shade) {
  capCents = capCents ?? null;
  shade = shade ?? null;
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
    [{ values, color: P.spread, label: 'spread' }],
    false,
    (value) => `${value.toFixed(1)}c`,
    cutoffLabel,
    shade,
  );
}

function drawLiquidity(canvas, frames, uptoIndex, logScale, shade) {
  logScale = logScale ?? false;
  shade = shade ?? null;
  const liq = frames.map((f) => liquidityWithin5c(f));
  drawTimeSeries(
    canvas,
    frames,
    uptoIndex,
    [
      {
        values: liq.map((entry) => (entry === null ? null : entry.bid)),
        color: P.bid,
        label: 'bid ≤5c',
      },
      {
        values: liq.map((entry) => (entry === null ? null : entry.ask)),
        color: P.ask,
        label: 'ask ≤5c',
      },
    ],
    logScale,
    formatSize,
    null,
    shade,
  );
}

// ---- Data + readout port (App.vue) ----
const DATA = window.BOOKDEPTH_DATA;
const game = DATA.game;
const outcome = DATA.outcome;
const mode = DATA.mode;
const duration = DATA.duration;
const shade = mode === 'halftime' ? [2400, 4800] : null;

const COMPETITIONS = {
  unl: 'UEFA Nations League',
  ucl: 'UEFA Champions League',
  uel: 'UEFA Europa League',
  lal: 'La Liga',
  sea: 'Serie A',
};

const OUTCOMES = {
  home_win: 'Home win',
  draw: 'Draw',
  away_win: 'Away win',
};

const VENUES = [
  { key: 'polymarket', prefix: 'pm', short: 'PM', label: 'Polymarket' },
  { key: 'hyperliquid', prefix: 'hl', short: 'HL', label: 'Hyperliquid' },
];

const frameStep = game.frame_step_s ?? 5;
const tMinGame = game.t_min_s ?? -600;

function framesFor(venueKey) {
  const asset = game.venues?.[venueKey]?.assets?.[outcome];
  return asset?.frames ?? [];
}

function frameAt(venueKey, index) {
  return framesFor(venueKey)[index] ?? null;
}

function fmtPrice(value) {
  return value === null ? '—' : value.toFixed(3);
}

function fmtCents(value) {
  return value === null ? '—' : `${value.toFixed(2)}c`;
}

function slipCentsAt(frame, side, size) {
  const entry = frame?.slip?.[side]?.[size];
  if (!entry || entry.slip === null) return '—';
  const text = `${(entry.slip * 100).toFixed(2)}c`;
  return entry.ok ? text : `${text} ✕`;
}

function readoutFor(venueKey, idx) {
  const frame = frameAt(venueKey, idx);
  if (!frame) {
    return {
      mid: '—', bid: '—', ask: '—', spread: '—', depthBid: '—', depthAsk: '—',
      liqBid: '—', liqAsk: '—', liqTotal: '—', buy100: '—', sell100: '—',
    };
  }
  const spread =
    frame.best_bid !== null && frame.best_ask !== null
      ? (frame.best_ask - frame.best_bid) * 100
      : null;
  const liq = liquidityWithin5c(frame);
  return {
    mid: fmtPrice(frame.mid),
    bid: fmtPrice(frame.best_bid),
    ask: fmtPrice(frame.best_ask),
    spread: fmtCents(spread),
    depthBid: formatSize(frame.depth5_bid),
    depthAsk: formatSize(frame.depth5_ask),
    liqBid: liq === null ? '—' : formatSize(liq.bid),
    liqAsk: liq === null ? '—' : formatSize(liq.ask),
    liqTotal: liq === null ? '—' : formatSize(liq.bid + liq.ask),
    buy100: slipCentsAt(frame, 'buy', '100'),
    sell100: slipCentsAt(frame, 'sell', '100'),
  };
}

function tSecFor(idx) {
  return tMinGame + idx * frameStep;
}

function tLabelFor(idx) {
  const t = tSecFor(idx);
  const sign = t < 0 ? '-' : '+';
  const abs = Math.abs(Math.round(t));
  const mm = String(Math.floor(abs / 60)).padStart(2, '0');
  const ss = String(abs % 60).padStart(2, '0');
  return `KO${sign}${mm}:${ss}`;
}

function wallClockFor(idx) {
  const ms = game.ko_ms + tSecFor(idx) * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '— UTC';
  return `${date.toISOString().slice(11, 19)} UTC`;
}

function phaseLabelFor(idx) {
  const t = tSecFor(idx);
  if (mode === 'halftime') {
    if (t < 2400) return '1st half';
    if (t < 4800) return 'Half-time window';
    return '2nd half';
  }
  return t >= 0 ? 'In play' : 'Pre-match';
}

const gameTitle = game.title ?? game.slug ?? '';
const competitionLabel = COMPETITIONS[(game.slug ?? '').split('-')[0]] ?? 'Football';
const koDateLabel = game.ko_utc?.slice(0, 10) ?? '';
const koClockLabel = game.ko_utc?.slice(11, 16) ?? '';
const outcomeLabel = OUTCOMES[outcome] ?? outcome;

const count = framesFor('polymarket').length;

function el(id) {
  return document.getElementById(id);
}

const proxy = { t: 0 };
let lastIdx = -1;

function draw() {
  const idx = count > 0
    ? Math.min(count - 1, Math.max(0, Math.floor(proxy.t / 0.1)))
    : 0;
  if (idx === lastIdx) return;
  lastIdx = idx;

  el('c-title').textContent = gameTitle;
  el('c-meta').textContent = [competitionLabel, koDateLabel].filter(Boolean).join(' · ');
  el('c-pill').textContent = outcomeLabel;
  el('c-phase').textContent = phaseLabelFor(idx);
  el('c-clock').textContent = tLabelFor(idx);
  el('c-wall').textContent = wallClockFor(idx);
  el('c-ko').textContent = `Kickoff ${koClockLabel || '—'} UTC`;

  for (const venue of VENUES) {
    const p = venue.prefix;
    const r = readoutFor(venue.key, idx);
    el(`${p}-mid`).textContent = r.mid;
    el(`${p}-stat-spread`).textContent = r.spread;
    el(`${p}-stat-liq`).textContent = r.liqTotal;
    el(`${p}-detail`).textContent =
      `bid/ask ${r.bid}/${r.ask} · depth5 ${r.depthBid}/${r.depthAsk} · $100 ${r.buy100}/${r.sell100}`;

    const frames = framesFor(venue.key);
    drawDepthMap(el(`${p}-depth`), frameAt(venue.key, idx));
    drawSlippage(el(`${p}-slip-buy`), frames, idx, shade, 'buy');
    drawSlippage(el(`${p}-slip-sell`), frames, idx, shade, 'sell');
    drawSpread(el(`${p}-spread`), frames, idx, null, shade);
    drawLiquidity(el(`${p}-liq`), frames, idx, false, shade);
  }
}

const tl = gsap.timeline({ paused: true });
tl.to(proxy, { t: duration, duration: duration, ease: 'none', onUpdate: draw });
draw();
window.__timelines = window.__timelines || {};
window.__timelines.main = tl;
tl.seek(0);
