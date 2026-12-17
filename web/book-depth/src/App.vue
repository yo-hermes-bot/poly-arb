<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Frame, GameData, Outcome, SizeUnit, VenueKey } from './lib/types';
import {
  drawDepthMap,
  drawLiquidity,
  drawSlippage,
  drawSpread,
  formatSize,
  formatUnit,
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

// Games with a full-coverage HT dataset (data/ht-<slug>.json, spec 031 D9).
const HT_SLUGS: ReadonlySet<string> = new Set([
  'unl-esp-eng-2026-11-15',
  'unl-den-nor-2026-11-17',
  'unl-pol-swe-2026-11-17',
  'unl-geo-hun-2026-11-14',
  'ucl-slp-vil-2026-11-25',
  'ucl-spo-mnu-2026-11-25',
  'ucl-psg-rom-2026-11-25',
  'uel-cel1-bou-2026-11-26',
  'uel-oly-mil1-2026-11-26',
]);

const COMPETITIONS: Record<string, string> = {
  unl: 'UEFA Nations League',
  ucl: 'UEFA Champions League',
  uel: 'UEFA Europa League',
  lal: 'La Liga',
  sea: 'Serie A',
};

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

type Mode = 'kickoff' | 'halftime';

const mode = ref<'kickoff' | 'halftime'>('kickoff');
const slug = ref<string>(GAMES[0].slug);
const outcome = ref<Outcome>('home_win');
const tIndex = ref<number>(120);
const playing = ref<boolean>(false);
const speed = ref<number>(1);
const liqLog = ref<boolean>(false);
const sizeUnit = ref<SizeUnit>('usd');
const spreadCap10 = ref<boolean>(false);
const game = ref<GameData | null>(null);
const loading = ref<boolean>(false);
const error = ref<string>('');
const exporting = ref<boolean>(false);
const exportPct = ref<number>(0);
const exportError = ref<string>('');

type Theme = 'light' | 'dark';

const THEME_KEY = 'book-depth-theme';

const theme = ref<Theme>(
  document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
);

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

/** Games selectable in the given mode. */
function gamesForMode(targetMode: Mode): GameOption[] {
  return targetMode === 'halftime'
    ? GAMES.filter((g) => HT_SLUGS.has(g.slug))
    : GAMES;
}

const visibleGames = computed<GameOption[]>(() => gamesForMode(mode.value));
const dataStem = computed<string>(() =>
  mode.value === 'halftime' ? `ht-${slug.value}` : slug.value,
);
const dataFile = computed<string>(() => `data/${dataStem.value}.json`);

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

const gameTitle = computed<string>(() => {
  if (game.value?.title) return game.value.title;
  return GAMES.find((g) => g.slug === slug.value)?.title ?? slug.value;
});

const outcomeLabel = computed<string>(
  () => OUTCOMES.find((o) => o.key === outcome.value)?.label ?? outcome.value,
);

const competitionLabel = computed<string>(() => {
  const prefix = slug.value.split('-')[0] ?? '';
  return COMPETITIONS[prefix] ?? 'Football';
});

const koDateLabel = computed<string>(() => game.value?.ko_utc?.slice(0, 10) ?? '');
const koClockLabel = computed<string>(() => game.value?.ko_utc?.slice(11, 16) ?? '');
const inPlay = computed<boolean>(() => tSec.value >= 0);

const phaseLabel = computed<string>(() => {
  if (mode.value === 'halftime') {
    if (tSec.value < 2400) return '1st half';
    if (tSec.value < 4800) return 'Half-time window';
    return '2nd half';
  }
  return inPlay.value ? 'In play' : 'Pre-match';
});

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
  const liq = liquidityWithin5c(frame, sizeUnit.value);
  return {
    mid: fmtPrice(frame.mid),
    bid: fmtPrice(frame.best_bid),
    ask: fmtPrice(frame.best_ask),
    spread: fmtCents(spread),
    depthBid:
      sizeUnit.value === 'usd'
        ? liq === null
          ? '—'
          : formatUnit(liq.bid, 'usd')
        : formatSize(frame.depth5_bid),
    depthAsk:
      sizeUnit.value === 'usd'
        ? liq === null
          ? '—'
          : formatUnit(liq.ask, 'usd')
        : formatSize(frame.depth5_ask),
    liqBid: liq === null ? '—' : formatUnit(liq.bid, sizeUnit.value),
    liqAsk: liq === null ? '—' : formatUnit(liq.ask, sizeUnit.value),
    liqTotal: liq === null ? '—' : formatUnit(liq.bid + liq.ask, sizeUnit.value),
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
  const isHalftime = mode.value === 'halftime';
  const pre = isHalftime
    ? frames.filter((f) => f.t >= 300 && f.t < 2100)
    : frames.filter((f) => f.t >= -600 && f.t < -60);
  const post = isHalftime
    ? frames.filter((f) => f.t > 5100 && f.t <= 6000)
    : frames.filter((f) => f.t > 60 && f.t <= 600);
  const depthOf = (list: Frame[]): number[] =>
    list.map((f) => {
      if (sizeUnit.value === 'usd') {
        const liq = liquidityWithin5c(f, 'usd');
        return liq === null ? 0 : liq.bid + liq.ask;
      }
      return f.depth5_bid + f.depth5_ask;
    });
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

const preWindowLabel = computed<string>(() =>
  mode.value === 'halftime' ? '1H 5-35m' : 'pre',
);
const postWindowLabel = computed<string>(() =>
  mode.value === 'halftime' ? '2H 85-100m' : 'post',
);
const summaryNote = computed<string>(() => {
  const base =
    mode.value === 'halftime'
      ? 'Median depth5 total and median $500 buy slip (cents, ok only): ' +
        '1H 5-35m = t in [300, 2100), 2H 85-100m = t in (5100, 6000].'
      : 'Median depth5 total and median $500 buy slip (cents, ok only): ' +
        'pre = t in [-600, -60), post = t in (60, 600].';
  return `${base} Depth unit: ${sizeUnit.value === 'usd' ? 'USD' : 'shares'}.`;
});

function drawAll(): void {
  const shade: readonly [number, number] | null =
    mode.value === 'halftime' ? [2400, 4800] : null;
  for (const venue of VENUES) {
    const depthCanvas = canvasEls.value[`${venue.key}-depth`];
    const slipBuyCanvas = canvasEls.value[`${venue.key}-slip-buy`];
    const slipSellCanvas = canvasEls.value[`${venue.key}-slip-sell`];
    const spreadCanvas = canvasEls.value[`${venue.key}-spread`];
    const liqCanvas = canvasEls.value[`${venue.key}-liq`];
    const frame = frameAt(venue.key, tIndex.value);
    if (depthCanvas) drawDepthMap(depthCanvas, frame, sizeUnit.value);
    if (slipBuyCanvas)
      drawSlippage(slipBuyCanvas, framesFor(venue.key), tIndex.value, shade, 'buy');
    if (slipSellCanvas)
      drawSlippage(slipSellCanvas, framesFor(venue.key), tIndex.value, shade, 'sell');
    if (spreadCanvas) {
      drawSpread(
        spreadCanvas,
        framesFor(venue.key),
        tIndex.value,
        spreadCap10.value ? 10 : null,
        shade,
      );
    }
    if (liqCanvas)
      drawLiquidity(
        liqCanvas,
        framesFor(venue.key),
        tIndex.value,
        liqLog.value,
        shade,
        sizeUnit.value,
      );
  }
}

/** Builds the composite-overlay metadata for the current frame. */
function compositeMeta(): CompositeMeta {
  return {
    title: gameTitle.value,
    competition: competitionLabel.value,
    date: koDateLabel.value,
    outcomeLabel: outcomeLabel.value,
    phase: phaseLabel.value,
    clock: tLabel.value,
    wallClock: wallClock.value,
    koClock: koClockLabel.value,
    venues: VENUES.map((v) => {
      const r = readoutFor(v.key);
      return {
        key: v.key,
        short: v.short,
        label: v.label,
        mid: r.mid,
        spread: r.spread,
        liq: r.liqTotal,
        detail: `bid/ask ${r.bid}/${r.ask} · depth5 ${r.depthBid}/${r.depthAsk} · $100 ${r.buy100}/${r.sell100}`,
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
    const size = exportSize(canvasEls.value);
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
      a.download =
        mode.value === 'halftime'
          ? `book-depth-${slug.value}-ht-${outcome.value}.${videoExtension(mime)}`
          : `book-depth-${slug.value}-${outcome.value}.${videoExtension(mime)}`;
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

let lastMode: Mode = 'kickoff';
let lastLoadKey = '';

async function loadGame(targetSlug: string, targetMode: Mode): Promise<void> {
  const target = targetMode === 'halftime' ? `ht-${targetSlug}` : targetSlug;
  lastLoadKey = `${targetMode}:${targetSlug}`;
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

watch(theme, (value: Theme) => {
  document.documentElement.dataset.theme = value;
  try {
    localStorage.setItem(THEME_KEY, value);
  } catch {
    // Storage may be unavailable (private mode); the theme still applies here.
  }
  const paper = getComputedStyle(document.documentElement)
    .getPropertyValue('--paper')
    .trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper);
  void nextTick(drawAll);
});

watch([slug, mode], ([newSlug, newMode]) => {
  const modeChanged = newMode !== lastMode;
  lastMode = newMode;
  const visible = gamesForMode(newMode);
  const effectiveSlug = visible.some((g) => g.slug === newSlug)
    ? newSlug
    : visible[0].slug;
  if (modeChanged) tIndex.value = newMode === 'halftime' ? 80 : 120;
  if (effectiveSlug !== slug.value) slug.value = effectiveSlug;
  if (`${newMode}:${effectiveSlug}` === lastLoadKey) return;
  void loadGame(effectiveSlug, newMode);
});

watch(
  [game, outcome, tIndex, liqLog, spreadCap10, collapsedPanels, mode, sizeUnit],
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

onMounted(() => {
  window.addEventListener('resize', onResize);
  void loadGame(slug.value, mode.value);
});

onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  stopTimer();
  playing.value = false;
});
</script>

<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <svg class="brand-mark" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <rect x="1.5" y="3.5" width="17" height="13" rx="1" />
          <line x1="10" y1="3.5" x2="10" y2="16.5" />
          <circle cx="10" cy="10" r="2.6" />
        </svg>
        <span class="brand-name">Book depth</span>
        <span class="brand-sub">poly-arb</span>
      </div>

      <label class="field" for="game-select">
        <span class="field-label">Match</span>
        <select id="game-select" v-model="slug" aria-label="Game">
          <option
            v-for="g in visibleGames"
            :key="g.slug"
            :value="g.slug"
          >
            {{ g.title }}
          </option>
        </select>
      </label>

      <div class="segmented mode-toggle" role="group" aria-label="Window">
        <button
          type="button"
          :class="{ active: mode === 'kickoff' }"
          :aria-pressed="mode === 'kickoff'"
          @click="mode = 'kickoff'"
        >
          Kickoff window
        </button>
        <button
          type="button"
          :class="{ active: mode === 'halftime' }"
          :aria-pressed="mode === 'halftime'"
          @click="mode = 'halftime'"
        >
          Halftime window
        </button>
      </div>

      <div class="topbar-actions">
        <div class="segmented theme-toggle" role="group" aria-label="Theme">
          <button
            type="button"
            :class="{ active: theme === 'light' }"
            :aria-pressed="theme === 'light'"
            @click="theme = 'light'"
          >
            Light
          </button>
          <button
            type="button"
            :class="{ active: theme === 'dark' }"
            :aria-pressed="theme === 'dark'"
            @click="theme = 'dark'"
          >
            Dark
          </button>
        </div>
        <button id="export-video" class="btn btn-primary" type="button" :disabled="!game || exporting" @click="exportVideo">{{ exporting ? `Exporting… ${exportPct}%` : 'Export video' }}</button>
        <button v-if="exporting" id="export-cancel" class="btn" type="button" @click="cancelExport">Cancel export</button>
      </div>
    </header>

    <section class="hero" aria-label="Match">
      <div class="hero-main">
        <h1 class="match-title">{{ gameTitle }}</h1>
        <p class="hero-meta">
          {{ competitionLabel }}
          <template v-if="koDateLabel"> · {{ koDateLabel }}</template>
        </p>
        <div class="outcome-row">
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
              {{ o.short }}
            </button>
          </div>
          <span class="phase" :class="{ live: inPlay }">{{ phaseLabel }}</span>
        </div>
      </div>

      <div class="scoreboard">
        <span class="scoreboard-k">Match clock</span>
        <span class="scoreboard-clock">{{ tLabel }}</span>
        <span class="scoreboard-wall">{{ wallClock }}</span>
        <span class="scoreboard-ko">Kickoff {{ koClockLabel || '—' }} UTC</span>
      </div>
    </section>

    <div class="transport">
      <div class="transport-row">
        <button
          class="play-btn"
          type="button"
          :aria-label="playing ? 'Pause' : 'Play'"
          @click="playing = !playing"
        >
          <span class="play-icon" aria-hidden="true">{{ playing ? '❚❚' : '▶' }}</span>
          <span>{{ playing ? 'Pause' : 'Play' }}</span>
        </button>

        <label class="field" for="speed-select">
          <span class="field-label">Speed</span>
          <select id="speed-select" v-model="speed" aria-label="Speed">
            <option v-for="s in SPEEDS" :key="s" :value="s">
              {{ s }}×
            </option>
          </select>
        </label>

        <label class="check" for="liq-log">
          <input id="liq-log" v-model="liqLog" type="checkbox" />
          Liq log10
        </label>

        <div class="segmented" role="group" aria-label="Size unit">
          <button
            id="size-unit-usd"
            type="button"
            :class="{ active: sizeUnit === 'usd' }"
            :aria-pressed="sizeUnit === 'usd'"
            @click="sizeUnit = 'usd'"
          >
            USD
          </button>
          <button
            id="size-unit-shares"
            type="button"
            :class="{ active: sizeUnit === 'shares' }"
            :aria-pressed="sizeUnit === 'shares'"
            @click="sizeUnit = 'shares'"
          >
            Shares
          </button>
        </div>

        <label class="check" for="spread-cap10">
          <input id="spread-cap10" v-model="spreadCap10" type="checkbox" />
          Hide spread &gt;10c
        </label>

        <button
          id="collapse-all"
          class="btn btn-quiet"
          type="button"
          :aria-pressed="allCollapsed"
          @click="toggleAllPanels"
        >
          {{ allCollapsed ? 'Expand all' : 'Collapse all' }}
        </button>
      </div>

      <div class="scrubber-row">
        <span class="t-label" aria-live="polite">{{ tLabel }}</span>
        <div class="scrub-track">
          <input
            type="range"
            :min="tMin"
            :max="tMax"
            :step="frameStep"
            :value="tSec"
            aria-label="Scrub time"
            @input="onScrub"
          />
          <div class="tick-row" aria-hidden="true">
            <span v-if="mode === 'halftime'" class="tick-ko">KO</span>
            <span v-else class="tick-min">{{ tMin }}</span>
            <span v-if="mode !== 'halftime'" class="tick-ko">KO</span>
            <span class="tick-max">+{{ tMax }}</span>
          </div>
        </div>
        <span class="wall">{{ wallClock }}</span>
      </div>

      <div class="frame-note">{{ frameStep }}s frame = last book at/before t (hold-last) · no interpolation, no averaging</div>

      <div v-if="loading" class="status">Loading {{ dataFile }}…</div>
      <div v-else-if="error" class="status error" role="alert">{{ error }}</div>
      <div v-if="exportError" class="status error" role="alert">{{ exportError }}</div>
    </div>

    <main v-if="game" class="venues">
      <section
        v-for="venue in VENUES"
        :key="venue.key"
        class="venue"
        :aria-label="`${venue.label} ${outcomeLabel}`"
      >
        <header class="venue-head">
          <div class="venue-title">
            <span class="venue-mark" aria-hidden="true">{{ venue.short }}</span>
            <h2>{{ venue.label }}</h2>
            <span class="venue-outcome">{{ outcomeLabel }}</span>
          </div>

          <div class="venue-primary">
            <div class="stat">
              <span class="stat-k">mid</span>
              <span class="stat-v">{{ readoutFor(venue.key).mid }}</span>
            </div>
            <div class="stat">
              <span class="stat-k">spread</span>
              <span class="stat-v">{{ readoutFor(venue.key).spread }}</span>
            </div>
            <div class="stat">
              <span class="stat-k">liq ≤5c</span>
              <span class="stat-v">{{ readoutFor(venue.key).liqTotal }}</span>
            </div>
          </div>

          <dl class="venue-secondary">
            <div><dt>bid</dt><dd>{{ readoutFor(venue.key).bid }}</dd></div>
            <div><dt>ask</dt><dd>{{ readoutFor(venue.key).ask }}</dd></div>
            <div><dt>depth5 bid</dt><dd>{{ readoutFor(venue.key).depthBid }}</dd></div>
            <div><dt>depth5 ask</dt><dd>{{ readoutFor(venue.key).depthAsk }}</dd></div>
            <div><dt>liq≤5c bid</dt><dd>{{ readoutFor(venue.key).liqBid }}</dd></div>
            <div><dt>liq≤5c ask</dt><dd>{{ readoutFor(venue.key).liqAsk }}</dd></div>
            <div><dt>$100 buy</dt><dd>{{ readoutFor(venue.key).buy100 }}</dd></div>
            <div><dt>$100 sell</dt><dd>{{ readoutFor(venue.key).sell100 }}</dd></div>
          </dl>
        </header>

        <div class="venue-panels">
        <figure class="panel panel-wide">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'depth'))"
              @click="togglePanel(panelKey(venue.key, 'depth'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'depth')) ? '▸' : '▾' }}</span>
              <span>Depth map</span>
            </button>
            <span class="sub">{{ sizeUnit === 'usd' ? 'Cumulative notional USD (Σ price×size) outward from best bid/ask · dashed = mid' : 'Cumulative size outward from best bid/ask · dashed = mid · shares' }}</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'depth'))"
            :ref="setCanvasRef(`${venue.key}-depth`)"
            class="chart"
            role="img"
            :aria-label="`${venue.short} depth map for ${outcomeLabel}`"
          ></canvas>
        </figure>

        <figure class="panel">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'slip-buy'))"
              @click="togglePanel(panelKey(venue.key, 'slip-buy'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'slip-buy')) ? '▸' : '▾' }}</span>
              <span>Buy slippage, cents</span>
            </button>
            <span class="sub">By size · walk asks for $X · slip vs best ask · ✕ = insufficient depth</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'slip-buy'))"
            :ref="setCanvasRef(`${venue.key}-slip-buy`)"
            class="chart"
            role="img"
            :aria-label="`${venue.short} buy slippage chart for ${outcomeLabel}`"
          ></canvas>
        </figure>

        <figure class="panel panel-r">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'slip-sell'))"
              @click="togglePanel(panelKey(venue.key, 'slip-sell'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'slip-sell')) ? '▸' : '▾' }}</span>
              <span>Sell slippage, cents</span>
            </button>
            <span class="sub">By size · walk bids for $X · slip vs best bid · ✕ = insufficient depth</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'slip-sell'))"
            :ref="setCanvasRef(`${venue.key}-slip-sell`)"
            class="chart"
            role="img"
            :aria-label="`${venue.short} sell slippage chart for ${outcomeLabel}`"
          ></canvas>
        </figure>

        <figure class="panel">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'spread'))"
              @click="togglePanel(panelKey(venue.key, 'spread'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'spread')) ? '▸' : '▾' }}</span>
              <span>Spread, cents</span>
            </button>
            <span v-if="spreadCap10" class="delta">off &gt;10c</span>
            <span class="sub">{{ spreadCap10 ? '(best ask − best bid)×100¢ of held book at t · >10¢ excluded, dotted = cut-off' : '(best ask − best bid)×100¢ of held book at t · not a 5s aggregate' }}</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'spread'))"
            :ref="setCanvasRef(`${venue.key}-spread`)"
            class="chart"
            role="img"
            :aria-label="`${venue.short} spread chart for ${outcomeLabel}`"
          ></canvas>
        </figure>

        <figure class="panel panel-r">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'liq'))"
              @click="togglePanel(panelKey(venue.key, 'liq'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'liq')) ? '▸' : '▾' }}</span>
              <span>Liquidity ≤5c of mid</span>
            </button>
            <span class="delta">{{ liqLog ? 'log10' : 'linear' }}</span>
            <span class="sub">Bid/ask {{ sizeUnit === 'usd' ? 'notional' : 'size' }} · walk to cursor · Σ {{ sizeUnit === 'usd' ? 'price×size' : 'sizes' }} priced within mid±5¢ · mid=(bid+ask)/2 {{ sizeUnit === 'usd' ? '· USD' : '· shares' }}</span>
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
      <p>No game loaded yet.</p>
      <p>The app fetches <code>{{ dataFile }}</code> at runtime.</p>
    </div>

    <section class="summary" aria-label="Summary">
      <header class="summary-head">
        <h2>Summary</h2>
        <p class="note">{{ summaryNote }}</p>
      </header>
      <div class="table-wrap">
        <table class="summary-table">
          <thead>
            <tr>
              <th scope="col">Venue</th>
              <th scope="col">Outcome</th>
              <th scope="col">Depth5 {{ preWindowLabel }} ({{ sizeUnit === 'usd' ? 'USD' : 'shares' }})</th>
              <th scope="col">Depth5 {{ postWindowLabel }} ({{ sizeUnit === 'usd' ? 'USD' : 'shares' }})</th>
              <th scope="col">$500 buy slip {{ preWindowLabel }}</th>
              <th scope="col">$500 buy slip {{ postWindowLabel }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in summaryRows" :key="row.key">
              <td>{{ row.venue }}</td>
              <td>{{ row.outcome }}</td>
              <td>{{ sizeUnit === 'usd' ? (row.depthPre === null ? '—' : formatUnit(row.depthPre, 'usd')) : fmtMedian(row.depthPre) }}</td>
              <td>{{ sizeUnit === 'usd' ? (row.depthPost === null ? '—' : formatUnit(row.depthPost, 'usd')) : fmtMedian(row.depthPost) }}</td>
              <td>{{ fmtMedian(row.slipPre, 'c') }}</td>
              <td>{{ fmtMedian(row.slipPost, 'c') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <footer class="app-footer">
      Data: {{ dataFile }} · price 0..1 across all panels
    </footer>
  </div>
</template>
