<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Frame, GameData, Outcome, VenueKey } from './lib/types';
import {
  drawDepthChange,
  drawDepthMap,
  drawLiquidity,
  drawSlippage,
  drawSpread,
  formatSigned,
  formatSize,
  liquidityWithin5c,
} from './lib/draw';
import { EXPORT_HEIGHT, EXPORT_WIDTH, drawComposite, pickVideoMimeType, videoExtension } from './lib/export';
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

const slug = ref<string>(GAMES[0].slug);
const outcome = ref<Outcome>('home_win');
const tIndex = ref<number>(120);
const playing = ref<boolean>(false);
const speed = ref<number>(1);
const liqLog = ref<boolean>(false);
const spreadCap10 = ref<boolean>(false);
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

const PANEL_KEYS = ['depth', 'slip', 'change', 'spread', 'liq'] as const;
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

const baselineIndex = computed<number>(() => {
  const step = frameStep.value > 0 ? frameStep.value : 5;
  const idx = Math.round((0 - tMin.value) / step);
  return Math.min(Math.max(0, idx), maxIndex.value);
});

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

function framesFor(venueKey: VenueKey): Frame[] {
  const asset = game.value?.venues?.[venueKey]?.assets?.[outcome.value];
  return asset?.frames ?? [];
}

function frameAt(venueKey: VenueKey, index: number): Frame | null {
  return framesFor(venueKey)[index] ?? null;
}

function baselineFrameAt(venueKey: VenueKey): Frame | null {
  return frameAt(venueKey, baselineIndex.value);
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
    liqBid: liq === null ? '—' : formatSize(liq.bid),
    liqAsk: liq === null ? '—' : formatSize(liq.ask),
    liqTotal: liq === null ? '—' : formatSize(liq.bid + liq.ask),
    buy100: slipCentsAt(frame, 'buy', '100'),
    sell100: slipCentsAt(frame, 'sell', '100'),
  };
}

function depthDeltaLabel(venueKey: VenueKey): string {
  const frame = frameAt(venueKey, tIndex.value);
  const base = baselineFrameAt(venueKey);
  if (!frame || !base) return 'Δ depth5 vs KO: —';
  const delta =
    frame.depth5_bid + frame.depth5_ask - (base.depth5_bid + base.depth5_ask);
  return `Δ depth5 vs KO: ${formatSigned(delta)}`;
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
    const slipCanvas = canvasEls.value[`${venue.key}-slip`];
    const changeCanvas = canvasEls.value[`${venue.key}-change`];
    const spreadCanvas = canvasEls.value[`${venue.key}-spread`];
    const liqCanvas = canvasEls.value[`${venue.key}-liq`];
    const frame = frameAt(venue.key, tIndex.value);
    if (depthCanvas) drawDepthMap(depthCanvas, frame);
    if (slipCanvas) drawSlippage(slipCanvas, framesFor(venue.key), tIndex.value);
    if (changeCanvas) {
      drawDepthChange(changeCanvas, frame, baselineFrameAt(venue.key));
    }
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
    composite.width = EXPORT_WIDTH;
    composite.height = EXPORT_HEIGHT;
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
  [game, outcome, tIndex, liqLog, spreadCap10, collapsedPanels],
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
      <div class="title-row">
        <h1>Book depth</h1>
        <span class="game-title">
          {{ gameTitle }}
          <span v-if="koUtcLabel">· KO {{ koUtcLabel }}</span>
        </span>
      </div>

      <div class="controls">
        <label for="game-select">
          Game
          <select id="game-select" v-model="slug" aria-label="Game">
            <option
              v-for="g in GAMES"
              :key="g.slug"
              :value="g.slug"
            >
              {{ g.title }}
            </option>
          </select>
        </label>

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

        <button
          type="button"
          :aria-label="playing ? 'Pause' : 'Play'"
          @click="playing = !playing"
        >
          {{ playing ? '❚❚ Pause' : '▶ Play' }}
        </button>

        <label for="speed-select">
          Speed
          <select id="speed-select" v-model="speed" aria-label="Speed">
            <option v-for="s in SPEEDS" :key="s" :value="s">
              {{ s }}×
            </option>
          </select>
        </label>

        <label for="liq-log">
          <input id="liq-log" v-model="liqLog" type="checkbox" />
          Liq log10
        </label>

        <label for="spread-cap10">
          <input id="spread-cap10" v-model="spreadCap10" type="checkbox" />
          Hide spread >10c
        </label>

        <button
          id="collapse-all"
          type="button"
          :aria-pressed="allCollapsed"
          @click="toggleAllPanels"
        >
          {{ allCollapsed ? 'Expand all' : 'Collapse all' }}
        </button>

        <button id="export-video" type="button" :disabled="!game || exporting" @click="exportVideo">{{ exporting ? `Exporting… ${exportPct}%` : 'Export video' }}</button>
        <button v-if="exporting" id="export-cancel" type="button" @click="cancelExport">Cancel export</button>
      </div>

      <div class="scrubber-row">
        <span class="t-label" aria-live="polite">{{ tLabel }}</span>
        <input
          type="range"
          :min="tMin"
          :max="tMax"
          :step="frameStep"
          :value="tSec"
          aria-label="Scrub time"
          @input="onScrub"
        />
        <span class="wall">{{ wallClock }}</span>
      </div>
      <div class="tick-row" aria-hidden="true">
        <span class="tick-min">{{ tMin }}</span>
        <span class="tick-ko">KO</span>
        <span class="tick-max">+{{ tMax }}</span>
      </div>
      <div class="frame-note">5s frame = last book at/before t (hold-last) · no interpolation, no averaging</div>

      <div v-if="loading" class="status">Loading data/{{ slug }}.json…</div>
      <div v-else-if="error" class="status error" role="alert">{{ error }}</div>
      <div v-if="exportError" class="status error" role="alert">{{ exportError }}</div>
    </header>

    <main v-if="game" class="venues">
      <section
        v-for="venue in VENUES"
        :key="venue.key"
        class="venue"
        :aria-label="`${venue.label} ${outcomeLabel}`"
      >
        <h2>{{ venue.short }} — {{ venue.label }} · {{ outcomeLabel }}</h2>

        <div class="readout">
          <span><span class="k">mid</span>{{ readoutFor(venue.key).mid }}</span>
          <span><span class="k">bid</span>{{ readoutFor(venue.key).bid }}</span>
          <span><span class="k">ask</span>{{ readoutFor(venue.key).ask }}</span>
          <span><span class="k">spread</span>{{ readoutFor(venue.key).spread }}</span>
          <span><span class="k">depth5 bid</span>{{ readoutFor(venue.key).depthBid }}</span>
          <span><span class="k">depth5 ask</span>{{ readoutFor(venue.key).depthAsk }}</span>
          <span><span class="k">liq≤5c bid</span>{{ readoutFor(venue.key).liqBid }}</span>
          <span><span class="k">liq≤5c ask</span>{{ readoutFor(venue.key).liqAsk }}</span>
          <span><span class="k">liq≤5c tot</span>{{ readoutFor(venue.key).liqTotal }}</span>
          <span><span class="k">$100 buy</span>{{ readoutFor(venue.key).buy100 }}</span>
          <span><span class="k">$100 sell</span>{{ readoutFor(venue.key).sell100 }}</span>
        </div>

        <figure class="panel">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'depth'))"
              @click="togglePanel(panelKey(venue.key, 'depth'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'depth')) ? '▸' : '▾' }}</span>
              <span>Depth map — cumulative size vs price</span>
            </button>
            <span class="sub">Cum. size outward from best bid/ask · dashed = mid</span>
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
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'slip'))"
              @click="togglePanel(panelKey(venue.key, 'slip'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'slip')) ? '▸' : '▾' }}</span>
              <span>Slippage (cents) — buy solid, sell dashed, by size</span>
            </button>
            <span class="sub">Walk asks (buy) / bids (sell) for $X · slip vs best · ✕ = insufficient depth</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'slip'))"
            :ref="setCanvasRef(`${venue.key}-slip`)"
            class="chart"
            role="img"
            :aria-label="`${venue.short} slippage chart for ${outcomeLabel}`"
          ></canvas>
        </figure>

        <figure class="panel">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'change'))"
              @click="togglePanel(panelKey(venue.key, 'change'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'change')) ? '▸' : '▾' }}</span>
              <span>Depth change since KO (1c bins)</span>
            </button>
            <span class="delta">{{ depthDeltaLabel(venue.key) }}</span>
            <span class="sub">Bin size now − at KO (t=0) · Δdepth5 = ≤5¢-of-mid total Δ</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'change'))"
            :ref="setCanvasRef(`${venue.key}-change`)"
            class="chart change"
            role="img"
            :aria-label="`${venue.short} depth change since kickoff for ${outcomeLabel}`"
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
              <span>Spread (cents) — ask − bid, −600…+600s</span>
            </button>
            <span v-if="spreadCap10" class="delta">off >10c</span>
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

        <figure class="panel">
          <figcaption>
            <button
              type="button"
              class="panel-toggle"
              :aria-expanded="!isCollapsed(panelKey(venue.key, 'liq'))"
              @click="togglePanel(panelKey(venue.key, 'liq'))"
            >
              <span class="chev" aria-hidden="true">{{ isCollapsed(panelKey(venue.key, 'liq')) ? '▸' : '▾' }}</span>
              <span>Liquidity ≤5c of mid — bid/ask size, −600…+600s</span>
            </button>
            <span class="delta">{{ liqLog ? 'log10' : 'linear' }}</span>
            <span class="sub">Σ sizes priced within mid±5¢ · mid=(bid+ask)/2 · shares</span>
          </figcaption>
          <canvas
            v-show="!isCollapsed(panelKey(venue.key, 'liq'))"
            :ref="setCanvasRef(`${venue.key}-liq`)"
            class="chart"
            role="img"
            :aria-label="`${venue.short} liquidity within 5 cents of mid chart for ${outcomeLabel}`"
          ></canvas>
        </figure>
      </section>
    </main>

    <div v-else class="placeholder">
      No game loaded yet. The app fetches
      <code>data/{{ slug }}.json</code> at runtime.
    </div>

    <section class="summary" aria-label="Summary">
      <h2>Summary — {{ gameTitle }}</h2>
      <p class="note">
        Median depth5 total and median $500 buy slip (cents, ok only):
        pre = t in [-600, -60), post = t in (60, 600].
      </p>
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
    </section>

    <footer class="app-footer">
      Data: data/{{ slug }}.json · price 0..1 across all panels
    </footer>
  </div>
</template>
