<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Frame, GameData, Outcome, VenueKey } from './lib/types';
import {
  drawDepthMap,
  drawLiquidity,
  drawSlippage,
  drawSpread,
  formatSize,
  formatUsd,
  liquidityWithin5c,
} from './lib/draw';
import { drawComposite, exportSize, pickVideoMimeType, videoExtension } from './lib/export';
import type { CompositeMeta } from './lib/export';

interface GameOption {
  slug: string;
  title: string;
}

const GAMES: GameOption[] = [
  { slug: 'unl-esp-eng-2026-11-15', title: 'Spain vs England' },
  { slug: 'unl-den-nor-2026-11-17', title: 'Denmark vs Norway' },
  { slug: 'unl-pol-swe-2026-11-17', title: 'Poland vs Sweden' },
  { slug: 'sea-ata-int-2026-11-22', title: 'Atalanta vs Inter' },
  { slug: 'lal-get-mad-2026-11-22', title: 'Getafe vs Atl. Madrid' },
  { slug: 'unl-geo-hun-2026-11-14', title: 'Georgia vs Hungary' },
  { slug: 'ucl-slp-vil-2026-11-25', title: 'Slavia Praha vs Villarreal' },
  { slug: 'ucl-spo-mnu-2026-11-25', title: 'Sporting CP vs Man Utd' },
  { slug: 'ucl-psg-rom-2026-11-25', title: 'PSG vs Roma' },
  { slug: 'uel-cel1-bou-2026-11-26', title: 'Celta de Vigo vs Bournemouth' },
  { slug: 'uel-oly-mil1-2026-11-26', title: 'Olympiakós vs AC Milan' },
];

const OUTCOMES: Array<{ key: Outcome; label: string; short: string }> = [
  { key: 'home_win', label: 'Home win', short: 'Home' },
  { key: 'draw', label: 'Draw', short: 'Draw' },
  { key: 'away_win', label: 'Away win', short: 'Away' },
];

const VENUES: Array<{ key: VenueKey; short: string; label: string }> = [
  { key: 'polymarket', short: 'PM', label: 'Polymarket' },
  { key: 'hyperliquid', short: 'HL', label: 'Hyperliquid' },
];

const SPEEDS = [0.5, 1, 2, 4, 10, 20, 50, 100];

const slug = ref<string>(
  GAMES.find((g) => g.slug === 'ucl-spo-mnu-2026-11-25')?.slug ?? GAMES[0].slug,
);
const outcome = ref<Outcome>('home_win');
const tIndex = ref<number>(120);
const playing = ref<boolean>(false);
const speed = ref<number>(100);
const liqLog = ref<boolean>(false);
const spreadCap10 = ref<boolean>(false);
const depthClip95 = ref<boolean>(true);
const dark = ref<boolean>(true);
const game = ref<GameData | null>(null);
const loading = ref<boolean>(false);
const error = ref<string>('');
const exporting = ref<boolean>(false);
const exportPct = ref<number>(0);
const exportError = ref<string>('');

let exportCancelRequested = false;

/** Waits for the given number of milliseconds. */
function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    window.setTimeout(() => {
      resolve();
    }, ms);
  });
}

const canvasEls = ref<Record<string, HTMLCanvasElement | null>>({});

function setCanvasRef(key: string): (el: Element | null) => void {
  return (el: Element | null): void => {
    canvasEls.value[key] = el instanceof HTMLCanvasElement ? el : null;
  };
}

const PANEL_KEYS = ['depth', 'slip-buy', 'slip-sell', 'spread', 'liq'] as const;
type PanelKey = (typeof PANEL_KEYS)[number];

const SLIP_PANELS: Array<{ panel: 'slip-buy' | 'slip-sell'; side: 'buy' | 'sell'; label: string }> = [
  { panel: 'slip-buy', side: 'buy', label: 'Slippage — buy' },
  { panel: 'slip-sell', side: 'sell', label: 'Slippage — sell' },
];

const collapsedPanels = ref<Record<string, boolean>>({});

function panelKey(venueKey: VenueKey, panel: PanelKey): string {
  return `${venueKey}-${panel}`;
}

function isCollapsed(key: string): boolean {
  return collapsedPanels.value[key] === true;
}

function togglePanel(key: string): void {
  collapsedPanels.value = { ...collapsedPanels.value, [key]: !isCollapsed(key) };
}

const allCollapsed = computed<boolean>(() =>
  VENUES.every((venue) =>
    PANEL_KEYS.every((panel) => isCollapsed(panelKey(venue.key, panel))),
  ),
);

function toggleAllPanels(): void {
  const next: Record<string, boolean> = {};
  if (!allCollapsed.value) {
    for (const venue of VENUES) {
      for (const panel of PANEL_KEYS) {
        next[panelKey(venue.key, panel)] = true;
      }
    }
  }
  collapsedPanels.value = next;
}

const frameStep = computed<number>(() => game.value?.frame_step_s ?? 5);
const tMin = computed<number>(() => game.value?.t_min_s ?? -600);
const tMax = computed<number>(() => game.value?.t_max_s ?? 600);
const maxIndex = computed<number>(() => {
  const frames = framesFor('polymarket');
  if (frames.length > 0) return frames.length - 1;
  const step = frameStep.value > 0 ? frameStep.value : 5;
  return Math.max(0, Math.round((tMax.value - tMin.value) / step));
});

const tSec = computed<number>(() => tMin.value + tIndex.value * frameStep.value);

const isLive = computed<boolean>(() => tSec.value >= 0);

const gameTitle = computed<string>(() => {
  if (game.value?.title) return game.value.title;
  return GAMES.find((g) => g.slug === slug.value)?.title ?? slug.value;
});

const outcomeLabel = computed<string>(
  () => OUTCOMES.find((o) => o.key === outcome.value)?.label ?? outcome.value,
);

const tLabel = computed<string>(() => {
  const t = tSec.value;
  const sign = t < 0 ? '-' : '+';
  const abs = Math.abs(Math.round(t));
  const mm = String(Math.floor(abs / 60)).padStart(2, '0');
  const ss = String(abs % 60).padStart(2, '0');
  return `KO${sign}${mm}:${ss}`;
});

const wallClock = computed<string>(() => {
  if (!game.value) return '— UTC';
  const ms = game.value.ko_ms + tSec.value * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '— UTC';
  return `${date.toISOString().slice(11, 19)} UTC`;
});

const koUtcLabel = computed<string>(() => game.value?.ko_utc ?? '');

// KO pill: stitch format "2026-11-15 · 19:45 UTC" derived from ko_utc/ko_ms, '' hides the pill.
const koPillLabel = computed<string>(() => {
  const raw = game.value?.ko_utc ?? '';
  let iso = raw;
  if (!iso && game.value && Number.isFinite(game.value.ko_ms)) {
    const date = new Date(game.value.ko_ms);
    if (!Number.isNaN(date.getTime())) iso = date.toISOString();
  }
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  if (match) return `${match[1]} · ${match[2]} UTC`;
  return raw;
});

/** Venue heading including outcome, Hyperliquid using stitch wording. */
function venueTitle(venue: { key: VenueKey; label: string }): string {
  return venue.key === 'hyperliquid'
    ? `Hyperliquid — Outcomes · ${outcomeLabel.value}`
    : `${venue.label} · ${outcomeLabel.value}`;
}

function framesFor(venueKey: VenueKey): Frame[] {
  const asset = game.value?.venues?.[venueKey]?.assets?.[outcome.value];
  return asset?.frames ?? [];
}

function frameAt(venueKey: VenueKey, index: number): Frame | null {
  return framesFor(venueKey)[index] ?? null;
}

function fmtPrice(value: number | null): string {
  return value === null ? '—' : value.toFixed(3);
}

function fmtCents(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(2)}c`;
}

function slipCentsAt(
  frame: Frame | null,
  side: 'buy' | 'sell',
  size: string,
): string {
  const entry = frame?.slip?.[side]?.[size];
  if (!entry || entry.slip === null) return '—';
  const text = `${(entry.slip * 100).toFixed(2)}c`;
  return entry.ok ? text : `${text} ✕`;
}

interface Readout {
  mid: string;
  bid: string;
  ask: string;
  spread: string;
  depthBid: string;
  depthAsk: string;
  liqBid: string;
  liqAsk: string;
  liqTotal: string;
  buy100: string;
  sell100: string;
}

function readoutFor(venueKey: VenueKey): Readout {
  const frame = frameAt(venueKey, tIndex.value);
  if (!frame) {
    return {
      mid: '—',
      bid: '—',
      ask: '—',
      spread: '—',
      depthBid: '—',
      depthAsk: '—',
      liqBid: '—',
      liqAsk: '—',
      liqTotal: '—',
      buy100: '—',
      sell100: '—',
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
    liqBid: liq === null ? '—' : formatUsd(liq.bid),
    liqAsk: liq === null ? '—' : formatUsd(liq.ask),
    liqTotal: liq === null ? '—' : formatUsd(liq.bid + liq.ask),
    buy100: slipCentsAt(frame, 'buy', '100'),
    sell100: slipCentsAt(frame, 'sell', '100'),
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function fmtMedian(value: number | null, suffix = ''): string {
  if (value === null) return '—';
  return `${value.toFixed(1)}${suffix}`;
}

interface SummaryRow {
  key: string;
  venue: string;
  outcome: string;
  depthPre: number | null;
  depthPost: number | null;
  slipPre: number | null;
  slipPost: number | null;
}

function summaryRow(venue: { key: VenueKey; label: string }, out: Outcome): SummaryRow {
  const frames = game.value?.venues?.[venue.key]?.assets?.[out]?.frames ?? [];
  const pre = frames.filter((f) => f.t >= -600 && f.t < -60);
  const post = frames.filter((f) => f.t > 60 && f.t <= 600);
  const depthOf = (list: Frame[]): number[] =>
    list.map((f) => f.depth5_bid + f.depth5_ask);
  const slipOf = (list: Frame[]): number[] => {
    const values: number[] = [];
    for (const f of list) {
      const entry = f.slip?.buy?.['500'];
      if (entry?.ok && entry.slip !== null) values.push(entry.slip * 100);
    }
    return values;
  };
  return {
    key: `${venue.key}-${out}`,
    venue: venue.label,
    outcome: OUTCOMES.find((o) => o.key === out)?.label ?? out,
    depthPre: median(depthOf(pre)),
    depthPost: median(depthOf(post)),
    slipPre: median(slipOf(pre)),
    slipPost: median(slipOf(post)),
  };
}

const summaryRows = computed<SummaryRow[]>(() => {
  const rows: SummaryRow[] = [];
  for (const venue of VENUES) {
    for (const out of OUTCOMES) {
      rows.push(summaryRow(venue, out.key));
    }
  }
  return rows;
});

function drawAll(): void {
  for (const venue of VENUES) {
    const depthCanvas = canvasEls.value[`${venue.key}-depth`];
    const slipBuyCanvas = canvasEls.value[`${venue.key}-slip-buy`];
    const slipSellCanvas = canvasEls.value[`${venue.key}-slip-sell`];
    const spreadCanvas = canvasEls.value[`${venue.key}-spread`];
    const liqCanvas = canvasEls.value[`${venue.key}-liq`];
    const frame = frameAt(venue.key, tIndex.value);
    if (depthCanvas) drawDepthMap(depthCanvas, frame, framesFor(venue.key), depthClip95.value);
    if (slipBuyCanvas) drawSlippage(slipBuyCanvas, framesFor(venue.key), tIndex.value, 'buy');
    if (slipSellCanvas) drawSlippage(slipSellCanvas, framesFor(venue.key), tIndex.value, 'sell');
    if (spreadCanvas) {
      drawSpread(
        spreadCanvas,
        framesFor(venue.key),
        tIndex.value,
        spreadCap10.value ? 10 : null,
      );
    }
    if (liqCanvas) drawLiquidity(liqCanvas, framesFor(venue.key), tIndex.value, liqLog.value);
  }
}

/** Builds the composite-overlay metadata for the current frame. */
function compositeMeta(): CompositeMeta {
  return {
    title: gameTitle.value,
    subtitle: `KO ${koUtcLabel.value}`,
    clock: tLabel.value,
    wallClock: wallClock.value,
    outcomeLabel: outcomeLabel.value,
    venues: VENUES.map((v) => {
      const r = readoutFor(v.key);
      return {
        key: v.key,
        short: v.short,
        label: v.label,
        lines: [
          `mid ${r.mid} · bid ${r.bid} · ask ${r.ask} · spread ${r.spread}`,
          `liq≤5c tot ${r.liqTotal} · $100 buy ${r.buy100} · sell ${r.sell100}`,
        ] as [string, string],
      };
    }),
  };
}

/** Requests cancellation of an in-progress video export. */
function cancelExport(): void {
  exportCancelRequested = true;
}

/** Exports the full timeline as a composite video download. */
async function exportVideo(): Promise<void> {
  if (!game.value || exporting.value) return;
  exportError.value = '';
  const mime = pickVideoMimeType();
  if (
    mime === null ||
    typeof document.createElement('canvas').captureStream !== 'function'
  ) {
    exportError.value = 'Video export is not supported in this browser.';
    return;
  }
  const prevIndex = tIndex.value;
  const prevCollapsed = collapsedPanels.value;
  collapsedPanels.value = {};
  playing.value = false;
  exporting.value = true;
  exportPct.value = 0;
  exportCancelRequested = false;
  let recorder: MediaRecorder | undefined;
  try {
    const composite = document.createElement('canvas');
    const size = exportSize(canvasEls.value['polymarket-depth'] ?? null);
    composite.width = size.width;
    composite.height = size.height;
    const stream = composite.captureStream(10);
    const rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 12_000_000,
    });
    recorder = rec;
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve) => {
      rec.onstop = () => {
        resolve();
      };
    });
    rec.start(200);
    for (let i = 0; i <= maxIndex.value; i += 1) {
      if (exportCancelRequested) break;
      tIndex.value = i;
      await nextTick();
      drawAll();
      drawComposite(composite, canvasEls.value, compositeMeta());
      exportPct.value = Math.round(((i + 1) / (maxIndex.value + 1)) * 100);
      await sleep(100);
    }
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    if (!exportCancelRequested && chunks.length > 0) {
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `book-depth-${slug.value}-${outcome.value}.${videoExtension(mime)}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (err) {
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Best-effort stop; the original error is reported below.
      }
    }
    const message = err instanceof Error ? err.message : String(err);
    exportError.value = `Export failed: ${message}`;
  } finally {
    exporting.value = false;
    exportCancelRequested = false;
    collapsedPanels.value = prevCollapsed;
    tIndex.value = prevIndex;
  }
}

async function loadGame(target: string): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const url = `${import.meta.env.BASE_URL}data/${target}.json`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${url}`);
    }
    const data = (await response.json()) as GameData;
    game.value = data;
    if (tIndex.value > maxIndex.value) tIndex.value = maxIndex.value;
  } catch (err) {
    game.value = null;
    const message = err instanceof Error ? err.message : String(err);
    error.value = `No data for ${target} (data/${target}.json): ${message}`;
  } finally {
    loading.value = false;
    void nextTick(drawAll);
  }
}

// Playback: 100ms interval, accumulate game-seconds at `speed` per real second.
let timer: ReturnType<typeof setInterval> | undefined;
let accumulated = 0;

function stopTimer(): void {
  if (timer !== undefined) {
    clearInterval(timer);
    timer = undefined;
  }
}

function tick(): void {
  accumulated += speed.value * 0.1;
  const step = frameStep.value > 0 ? frameStep.value : 5;
  while (accumulated >= step) {
    accumulated -= step;
    if (tIndex.value >= maxIndex.value) {
      playing.value = false;
      accumulated = 0;
      break;
    }
    tIndex.value += 1;
  }
}

watch(playing, (isPlaying: boolean) => {
  stopTimer();
  accumulated = 0;
  if (isPlaying) {
    if (tIndex.value >= maxIndex.value) tIndex.value = 0;
    timer = setInterval(tick, 100);
  }
});

watch(slug, (target: string) => {
  void loadGame(target);
});

watch(
  [game, outcome, tIndex, liqLog, spreadCap10, depthClip95, collapsedPanels, dark],
  () => {
    void nextTick(drawAll);
  },
);

function onScrub(event: Event): void {
  const target = event.target as HTMLInputElement;
  const t = target.valueAsNumber;
  if (!Number.isFinite(t)) return;
  const step = frameStep.value > 0 ? frameStep.value : 5;
  const idx = Math.round((t - tMin.value) / step);
  tIndex.value = Math.min(maxIndex.value, Math.max(0, idx));
  accumulated = 0;
}

function onResize(): void {
  drawAll();
}

/** Applies the dark class to the document element. */
function applyTheme(): void {
  document.documentElement.classList.toggle('dark', dark.value);
}

/** Flips the theme, persists it, and redraws charts with new tokens. */
function toggleTheme(): void {
  dark.value = !dark.value;
  applyTheme();
  try {
    localStorage.setItem('book-depth-theme', dark.value ? 'dark' : 'light');
  } catch {
    // Storage unavailable; theme still applies for this session.
  }
  void nextTick(drawAll);
}

onMounted(() => {
  const stored = localStorage.getItem('book-depth-theme');
  if (stored === 'light') dark.value = false;
  else if (stored === 'dark') dark.value = true;
  applyTheme();
  window.addEventListener('resize', onResize);
  void loadGame(slug.value);
});

onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  stopTimer();
  playing.value = false;
});
</script>

<template>
  <div class="app">
    <header class="app-header">
      <div class="header-left">
        <div class="header-icon" aria-hidden="true">
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.2l3 2.2-1.1 3.5h-3.8L9 9.4z" />
            <path d="M12 7.2V3.4M15 9.4l3.2-1.1M13.9 12.9l2 2.9M10.1 12.9l-2 2.9M9 9.4L5.8 8.3" />
          </svg>
        </div>
        <div class="header-titles">
          <div class="title-row">
            <h1 id="fixture-title" class="text-headline-lg">{{ gameTitle }}</h1>
            <span v-if="koPillLabel" class="ko-pill">{{ koPillLabel }}</span>
            <span
              class="live-beacon"
              :class="{ live: isLive }"
              role="status"
              :aria-label="isLive ? 'Live' : 'Pre-kickoff'"
            >
              <span class="beacon-dot" aria-hidden="true"></span>{{ isLive ? 'LIVE' : 'PRE-KICKOFF' }}
            </span>
          </div>
          <p class="subtitle">Cross-venue orderbook depth, slippage, and spread telemetry</p>
        </div>
      </div>

      <div class="header-controls">
        <div class="segmented" role="group" aria-label="Outcome">
          <button
            v-for="o in OUTCOMES"
            :key="o.key"
            type="button"
            :class="{ active: outcome === o.key }"
            :aria-pressed="outcome === o.key"
            :aria-label="`Outcome ${o.label}`"
            @click="outcome = o.key"
          >
            <svg v-if="outcome === o.key" class="icon icon-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            <span>{{ o.short }}</span>
          </button>
        </div>

        <label class="select-pill" for="game-select">
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.2l3 2.2-1.1 3.5h-3.8L9 9.4z" />
            <path d="M12 7.2V3.4M15 9.4l3.2-1.1M13.9 12.9l2 2.9M10.1 12.9l-2 2.9M9 9.4L5.8 8.3" />
          </svg>
          <select id="game-select" v-model="slug" aria-label="Game">
            <option
              v-for="g in GAMES"
              :key="g.slug"
              :value="g.slug"
            >
              {{ g.title }}
            </option>
          </select>
          <svg class="icon select-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </label>

        <button
          id="theme-toggle"
          type="button"
          class="icon-btn"
          aria-label="Toggle light or dark theme"
          @click="toggleTheme"
        >
          <svg v-if="dark" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" />
          </svg>
          <svg v-else class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5z" />
          </svg>
        </button>
      </div>
    </header>

    <section class="playback-bar" aria-label="Playback and display controls">
      <div class="playback-left">
        <button
          id="play-btn"
          type="button"
          class="play-btn"
          :aria-label="playing ? 'Pause' : 'Play'"
          @click="playing = !playing"
        >
          <svg v-if="playing" class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6.5" y="5" width="3.5" height="14" rx="1" />
            <rect x="14" y="5" width="3.5" height="14" rx="1" />
          </svg>
          <svg v-else class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10-6.8c.6-.4.6-1.4 0-1.8l-10-6.8c-.7-.4-1.6.1-1.6.9z" />
          </svg>
          <span>{{ playing ? 'Pause' : 'Play' }}</span>
        </button>

        <label class="select-pill speed-pill" for="speed-select">
          <span class="speed-label">Speed</span>
          <select id="speed-select" v-model="speed" aria-label="Speed">
            <option v-for="s in SPEEDS" :key="s" :value="s">
              {{ s }}×
            </option>
          </select>
          <svg class="icon select-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </label>
      </div>

      <div class="scrub-center">
        <span class="ko-offset" aria-live="polite">{{ tLabel }}</span>
        <span class="scrub-min">{{ tMin }}</span>
        <input
          id="time-slider"
          type="range"
          :min="tMin"
          :max="tMax"
          :step="frameStep"
          :value="tSec"
          aria-label="Scrub time"
          @input="onScrub"
        />
        <span class="scrub-max">{{ tMax >= 0 ? `+${tMax}` : tMax }}</span>
        <span class="wall-clock">{{ wallClock }}</span>
      </div>

      <div class="filter-cluster" role="group" aria-label="Chart display filters">
        <button
          type="button"
          class="filter-chip"
          :class="{ on: liqLog }"
          :aria-pressed="liqLog"
          @click="liqLog = !liqLog"
        >
          <svg v-if="liqLog" class="icon icon-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          <span>Liquidity log10</span>
        </button>
        <button
          type="button"
          class="filter-chip"
          :class="{ on: spreadCap10 }"
          :aria-pressed="spreadCap10"
          @click="spreadCap10 = !spreadCap10"
        >
          <svg v-if="spreadCap10" class="icon icon-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          <span>Hide spread &gt;10c</span>
        </button>
        <button
          type="button"
          class="filter-chip"
          :class="{ on: depthClip95 }"
          :aria-pressed="depthClip95"
          @click="depthClip95 = !depthClip95"
        >
          <svg v-if="depthClip95" class="icon icon-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          <span>Depth 5–95¢</span>
        </button>
        <button
          id="collapse-all"
          type="button"
          class="bar-btn"
          :aria-pressed="allCollapsed"
          @click="toggleAllPanels"
        >
          {{ allCollapsed ? 'Expand all' : 'Collapse all' }}
        </button>
        <button id="export-video" type="button" class="bar-btn" :disabled="!game || exporting" @click="exportVideo">{{ exporting ? `Exporting… ${exportPct}%` : 'Export video' }}</button>
        <button v-if="exporting" id="export-cancel" type="button" class="bar-btn" @click="cancelExport">Cancel export</button>
      </div>
    </section>

    <div v-if="loading" class="status">Loading data/{{ slug }}.json…</div>
    <div v-else-if="error" class="status error" role="alert">{{ error }}</div>
    <div v-if="exportError" class="status error" role="alert">{{ exportError }}</div>

    <main v-if="game" class="venues">
      <section
        v-for="venue in VENUES"
        :key="venue.key"
        class="venue"
        :aria-label="`${venue.label} ${outcomeLabel}`"
      >
        <article class="summary-card card">
          <header class="summary-head">
            <div class="venue-title">
              <span class="venue-dot" :class="venue.key" aria-hidden="true"></span>
              <h2 class="text-headline-md">{{ venueTitle(venue) }}</h2>
            </div>
            <span class="mid-pill">mid {{ readoutFor(venue.key).mid }}</span>
          </header>

          <div class="tiles">
            <div class="tile">
              <span class="tile-label">Bid</span>
              <span class="tile-value val-bid">{{ readoutFor(venue.key).bid }}</span>
            </div>
            <div class="tile">
              <span class="tile-label">Ask</span>
              <span class="tile-value val-ask">{{ readoutFor(venue.key).ask }}</span>
            </div>
            <div class="tile">
              <span class="tile-label">Spread</span>
              <span class="tile-value val-spread">{{ readoutFor(venue.key).spread }}</span>
            </div>
            <div class="tile">
              <span class="tile-label">Liq bid</span>
              <span class="tile-value">{{ readoutFor(venue.key).liqBid }}</span>
            </div>
            <div class="tile">
              <span class="tile-label">Liq ask</span>
              <span class="tile-value">{{ readoutFor(venue.key).liqAsk }}</span>
            </div>
            <div class="tile">
              <span class="tile-label">$100 slip</span>
              <span class="tile-value">{{ readoutFor(venue.key).buy100 }}</span>
            </div>
          </div>

          <p class="secondary-row">
            depth5 bid {{ readoutFor(venue.key).depthBid }} · depth5 ask {{ readoutFor(venue.key).depthAsk }} · liq≤5c tot {{ readoutFor(venue.key).liqTotal }} · $100 sell {{ readoutFor(venue.key).sell100 }}
          </p>
        </article>

        <figure class="panel panel-depth card" :class="{ collapsed: isCollapsed(panelKey(venue.key, 'depth')) }">
          <figcaption class="panel-head">
            <div class="panel-title">
              <h3 class="text-title-sm">Depth map</h3>
              <span class="unit">USD</span>
            </div>
            <div class="panel-meta">
              <span class="caption">Cumulative outward from best bid/ask</span>
              <span class="legend">
                <span class="legend-item bid"><span class="dot" aria-hidden="true"></span>bid</span>
                <span class="legend-item ask"><span class="dot" aria-hidden="true"></span>ask</span>
                <span class="legend-item"><span class="legend-line" style="height: 0; background: transparent; border-top: 3px dashed #859490;" aria-hidden="true"></span>dashed = pre median</span>
              </span>
            </div>
            <button
              type="button"
              class="panel-toggle"
              :class="{ collapsed: isCollapsed(panelKey(venue.key, 'depth')) }"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'depth'))"
              :aria-label="`${isCollapsed(panelKey(venue.key, 'depth')) ? 'Expand' : 'Collapse'} depth map panel`"
              @click="togglePanel(panelKey(venue.key, 'depth'))"
            >
              <svg class="icon icon-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'depth'))"
            :ref="setCanvasRef(`${venue.key}-depth`)"
            class="chart chart-tall"
            role="img"
            :aria-label="`${venue.short} depth map for ${outcomeLabel}`"
          ></canvas>
        </figure>

        <div class="two-up">
          <figure
            v-for="slip in SLIP_PANELS"
            :key="slip.panel"
            class="panel card"
            :class="{ collapsed: isCollapsed(panelKey(venue.key, slip.panel)) }"
          >
            <figcaption class="panel-head">
              <div class="panel-title">
                <h3 class="text-title-sm">{{ slip.label }}</h3>
                <span class="caption">cents by size · x = sec rel. KO</span>
              </div>
              <button
                type="button"
                class="panel-toggle"
                :class="{ collapsed: isCollapsed(panelKey(venue.key, slip.panel)) }"
                :aria-expanded="!isCollapsed(panelKey(venue.key, slip.panel))"
                :aria-label="`${isCollapsed(panelKey(venue.key, slip.panel)) ? 'Expand' : 'Collapse'} ${slip.label} panel`"
                @click="togglePanel(panelKey(venue.key, slip.panel))"
              >
                <svg class="icon icon-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </figcaption>
            <div class="legend legend-slip">
              <span class="legend-item"><span class="legend-line slip-10" aria-hidden="true"></span>$10</span>
              <span class="legend-item"><span class="legend-line slip-100" aria-hidden="true"></span>$100</span>
              <span class="legend-item"><span class="legend-line slip-500" aria-hidden="true"></span>$500</span>
              <span class="legend-item"><span class="legend-line slip-1000" aria-hidden="true"></span>$1000</span>
            </div>
            <canvas
              v-show="!isCollapsed(panelKey(venue.key, slip.panel))"
              :ref="setCanvasRef(`${venue.key}-${slip.panel}`)"
              class="chart"
              role="img"
              :aria-label="`${venue.short} slippage ${slip.side} chart for ${outcomeLabel}`"
            ></canvas>
          </figure>
        </div>

        <div class="two-up">
          <figure class="panel card" :class="{ collapsed: isCollapsed(panelKey(venue.key, 'spread')) }">
            <figcaption class="panel-head">
              <div class="panel-title">
                <h3 class="text-title-sm">Spread</h3>
                <span class="caption">ask − bid, cents</span>
                <span v-if="spreadCap10" class="badge delta">off &gt;10c</span>
              </div>
              <button
                type="button"
                class="panel-toggle"
                :class="{ collapsed: isCollapsed(panelKey(venue.key, 'spread')) }"
                :aria-expanded="!isCollapsed(panelKey(venue.key, 'spread'))"
                :aria-label="`${isCollapsed(panelKey(venue.key, 'spread')) ? 'Expand' : 'Collapse'} spread panel`"
                @click="togglePanel(panelKey(venue.key, 'spread'))"
              >
                <svg class="icon icon-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </figcaption>
            <canvas
              v-show="!isCollapsed(panelKey(venue.key, 'spread'))"
              :ref="setCanvasRef(`${venue.key}-spread`)"
              class="chart"
              role="img"
              :aria-label="`${venue.short} spread chart for ${outcomeLabel}`"
            ></canvas>
          </figure>

          <figure class="panel card" :class="{ collapsed: isCollapsed(panelKey(venue.key, 'liq')) }">
            <figcaption class="panel-head">
              <div class="panel-title">
                <h3 class="text-title-sm">Liquidity ≤5c</h3>
                <span class="unit">USD</span>
                <span class="badge delta">{{ liqLog ? 'log10' : 'linear' }}</span>
              </div>
              <div class="panel-meta">
                <span class="caption">Σ price×size within mid±5c</span>
                <span class="legend">
                  <span class="legend-item bid"><span class="legend-line bid-line" aria-hidden="true"></span>bid</span>
                  <span class="legend-item ask"><span class="legend-line ask-line" aria-hidden="true"></span>ask</span>
                </span>
              </div>
              <button
                type="button"
                class="panel-toggle"
                :class="{ collapsed: isCollapsed(panelKey(venue.key, 'liq')) }"
                :aria-expanded="!isCollapsed(panelKey(venue.key, 'liq'))"
                :aria-label="`${isCollapsed(panelKey(venue.key, 'liq')) ? 'Expand' : 'Collapse'} liquidity panel`"
                @click="togglePanel(panelKey(venue.key, 'liq'))"
              >
                <svg class="icon icon-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </figcaption>
            <canvas
              v-show="!isCollapsed(panelKey(venue.key, 'liq'))"
              :ref="setCanvasRef(`${venue.key}-liq`)"
              class="chart"
              role="img"
              :aria-label="`${venue.short} liquidity within 5 cents of mid chart for ${outcomeLabel}`"
            ></canvas>
          </figure>
        </div>
      </section>
    </main>

    <div v-else class="placeholder">
      No game loaded yet. The app fetches
      <code>data/{{ slug }}.json</code> at runtime.
    </div>

    <section class="summary card" aria-label="Summary">
      <h2 class="text-headline-md">Summary — {{ gameTitle }}</h2>
      <p class="note">
        Median depth5 total and median $500 buy slip (cents, ok only):
        pre = t in [-600, -60), post = t in (60, 600].
      </p>
      <div class="table-wrap">
        <table class="summary-table">
          <thead>
            <tr>
              <th scope="col">Venue</th>
              <th scope="col">Outcome</th>
              <th scope="col">Depth5 pre</th>
              <th scope="col">Depth5 post</th>
              <th scope="col">$500 buy slip pre</th>
              <th scope="col">$500 buy slip post</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in summaryRows" :key="row.key">
              <td>{{ row.venue }}</td>
              <td>{{ row.outcome }}</td>
              <td>{{ fmtMedian(row.depthPre) }}</td>
              <td>{{ fmtMedian(row.depthPost) }}</td>
              <td>{{ fmtMedian(row.slipPre, 'c') }}</td>
              <td>{{ fmtMedian(row.slipPost, 'c') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <footer class="app-footer">
      <span>5s frame = last book at/before t (hold-last) · depth &amp; liquidity in USD (Σ price×size within mid±5c)</span>
      <span>data/{{ slug }}.json</span>
    </footer>
  </div>
</template>
