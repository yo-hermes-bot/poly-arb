<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Frame, GameData, Outcome, VenueKey } from './lib/types';
import {
  formatUsd,
  liquidityUsd,
  renderDepthMap,
  renderLiquidity,
  renderSlippage,
  renderSpread,
  slipCents,
  spreadCents,
} from './lib/charts';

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
  { key: 'hyperliquid', short: 'HL', label: 'Hyperliquid — Outcomes' },
];

const SPEEDS = [0.5, 1, 2, 4, 10, 20, 50, 100];

type Theme = 'light' | 'dark';

const THEMES: Array<{ key: Theme; label: string }> = [
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];

const THEME_KEY = 'book-depth-theme';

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
const theme = ref<Theme>(
  document.documentElement.classList.contains('dark') ? 'dark' : 'light',
);

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function applyTheme(next: Theme, persist: boolean): void {
  theme.value = next;
  document.documentElement.classList.toggle('dark', next === 'dark');
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage unavailable (private mode); class still applies */
    }
  }
}

function setTheme(next: Theme): void {
  if (next !== theme.value) applyTheme(next, true);
}

let colorSchemeQuery: MediaQueryList | null = null;

function onColorSchemeChange(event: MediaQueryListEvent): void {
  if (storedTheme() !== null) return;
  applyTheme(event.matches ? 'dark' : 'light', false);
}

const chartHosts = ref<Record<string, HTMLElement | null>>({});

function setChartRef(key: string): (el: Element | null) => void {
  return (el: Element | null): void => {
    chartHosts.value[key] = el instanceof HTMLElement ? el : null;
  };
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

const koShortLabel = computed<string>(() => {
  const raw = koUtcLabel.value;
  if (raw.length >= 16) return `${raw.slice(0, 10)} ${raw.slice(11, 16)} UTC`;
  return raw;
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

function slipCentsAt(frame: Frame | null, side: 'buy' | 'sell', size: string): string {
  if (!frame) return '—';
  const entry = frame.slip?.[side]?.[size];
  const cents = slipCents(entry, side, frame.mid);
  if (cents === null) return '—';
  const text = `${cents.toFixed(2)}c`;
  return entry?.ok ? text : `${text} ✕`;
}

interface Readout {
  mid: string;
  bid: string;
  ask: string;
  spread: string;
  liqBid: string;
  liqAsk: string;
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
      liqBid: '—',
      liqAsk: '—',
      buy100: '—',
      sell100: '—',
    };
  }
  const liq = liquidityUsd(frame);
  return {
    mid: fmtPrice(frame.mid),
    bid: fmtPrice(frame.best_bid),
    ask: fmtPrice(frame.best_ask),
    spread: fmtCents(spreadCents(frame)),
    liqBid: liq === null ? '—' : formatUsd(liq.bid),
    liqAsk: liq === null ? '—' : formatUsd(liq.ask),
    buy100: slipCentsAt(frame, 'buy', '100'),
    sell100: slipCentsAt(frame, 'sell', '100'),
  };
}

function drawAll(): void {
  for (const venue of VENUES) {
    const frames = framesFor(venue.key);
    const depthHost = chartHosts.value[`${venue.key}-depth`] ?? null;
    const slipBuyHost = chartHosts.value[`${venue.key}-slip-buy`] ?? null;
    const slipSellHost = chartHosts.value[`${venue.key}-slip-sell`] ?? null;
    const spreadHost = chartHosts.value[`${venue.key}-spread`] ?? null;
    const liqHost = chartHosts.value[`${venue.key}-liq`] ?? null;
    if (depthHost) renderDepthMap(depthHost, frameAt(venue.key, tIndex.value));
    if (slipBuyHost) renderSlippage(slipBuyHost, frames, tIndex.value, 'buy');
    if (slipSellHost) renderSlippage(slipSellHost, frames, tIndex.value, 'sell');
    if (spreadHost) {
      renderSpread(spreadHost, frames, tIndex.value, spreadCap10.value ? 10 : null);
    }
    if (liqHost) renderLiquidity(liqHost, frames, tIndex.value, liqLog.value);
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

watch([game, outcome, tIndex, liqLog, spreadCap10, theme], () => {
  void nextTick(drawAll);
});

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
  if (storedTheme() === null) {
    colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    colorSchemeQuery.addEventListener('change', onColorSchemeChange);
  }
  void loadGame(slug.value);
});

onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  colorSchemeQuery?.removeEventListener('change', onColorSchemeChange);
  stopTimer();
  playing.value = false;
});
</script>

<template>
  <div class="shell">
    <header class="topnav" aria-label="Match">
      <h1 class="nav-brand">Book depth</h1>
      <div class="nav-match">
        <p class="game-title">{{ gameTitle }}</p>
        <p class="game-sub">
          <span v-if="koUtcLabel">Kick-off {{ koShortLabel }}</span>
          <span v-else>Loading game…</span>
        </p>
      </div>
      <label class="field nav-game" for="game-select">
        Game
        <select id="game-select" v-model="slug" aria-label="Game">
          <option v-for="g in GAMES" :key="g.slug" :value="g.slug">{{ g.title }}</option>
        </select>
      </label>
    </header>

    <div class="layout">
    <aside class="col-info" aria-label="Game information and controls">
      <div class="field">
        <span class="field-label" id="outcome-label">Outcome</span>
        <div class="segmented" role="group" aria-labelledby="outcome-label">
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
      </div>

      <div class="field inline">
        <span class="field-label" id="theme-label">Theme</span>
        <div class="segmented" role="group" aria-labelledby="theme-label">
          <button
            v-for="t in THEMES"
            :key="t.key"
            type="button"
            :class="{ active: theme === t.key }"
            :aria-pressed="theme === t.key"
            :aria-label="`Theme ${t.label}`"
            @click="setTheme(t.key)"
          >
            {{ t.label }}
          </button>
        </div>
      </div>

      <div class="transport">
        <button
          type="button"
          class="play"
          :aria-label="playing ? 'Pause' : 'Play'"
          @click="playing = !playing"
        >
          {{ playing ? '❚❚ Pause' : '▶ Play' }}
        </button>
        <label class="field inline" for="speed-select">
          Speed
          <select id="speed-select" v-model="speed" aria-label="Speed">
            <option v-for="s in SPEEDS" :key="s" :value="s">{{ s }}×</option>
          </select>
        </label>
      </div>

      <div class="scrubber">
        <div class="scrubber-head">
          <span class="t-label" aria-live="polite">{{ tLabel }}</span>
          <span class="wall">{{ wallClock }}</span>
        </div>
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
          <span>{{ tMin }}</span>
          <span class="tick-ko">KO</span>
          <span>+{{ tMax }}</span>
        </div>
      </div>

      <div class="toggles">
        <label for="liq-log">
          <input id="liq-log" v-model="liqLog" type="checkbox" />
          Liquidity log10
        </label>
        <label for="spread-cap10">
          <input id="spread-cap10" v-model="spreadCap10" type="checkbox" />
          Hide spread &gt;10c
        </label>
      </div>

      <div v-if="loading" class="status">Loading data/{{ slug }}.json…</div>
      <div v-else-if="error" class="status error" role="alert">{{ error }}</div>

      <section
        v-for="venue in VENUES"
        :key="venue.key"
        class="readout-block"
        :aria-label="`${venue.label} ${outcomeLabel} readout`"
      >
        <h2>{{ venue.short }} · {{ venue.label }}</h2>
        <dl class="readout">
          <div><dt>mid</dt><dd>{{ readoutFor(venue.key).mid }}</dd></div>
          <div><dt>bid</dt><dd>{{ readoutFor(venue.key).bid }}</dd></div>
          <div><dt>ask</dt><dd>{{ readoutFor(venue.key).ask }}</dd></div>
          <div><dt>spread</dt><dd>{{ readoutFor(venue.key).spread }}</dd></div>
          <div><dt>liq bid</dt><dd>{{ readoutFor(venue.key).liqBid }}</dd></div>
          <div><dt>liq ask</dt><dd>{{ readoutFor(venue.key).liqAsk }}</dd></div>
          <div><dt>$100 buy</dt><dd>{{ readoutFor(venue.key).buy100 }}</dd></div>
          <div><dt>$100 sell</dt><dd>{{ readoutFor(venue.key).sell100 }}</dd></div>
        </dl>
      </section>

      <p class="frame-note">
        5s frame = last book at/before t (hold-last) · depth &amp; liquidity in USD
        (Σ price×size within mid±5c) · data/{{ slug }}.json
      </p>
    </aside>

    <section
      v-for="venue in VENUES"
      :key="venue.key"
      class="col-venue"
      :aria-label="`${venue.label} ${outcomeLabel}`"
    >
      <header class="venue-head">
        <h2>{{ venue.label }} <span class="venue-outcome">· {{ outcomeLabel }}</span></h2>
        <span class="venue-mid">mid {{ readoutFor(venue.key).mid }}</span>
      </header>

      <div class="chart-grid">
        <figure class="panel panel-depth">
          <figcaption>
            <span class="panel-title">Depth map <span class="panel-unit">USD</span></span>
            <span class="panel-sub">cumulative outward from best bid/ask</span>
          </figcaption>
          <div
            :ref="setChartRef(`${venue.key}-depth`)"
            class="chart-host"
            role="img"
            :aria-label="`${venue.short} depth map in USD for ${outcomeLabel}`"
          ></div>
        </figure>

        <figure class="panel">
          <figcaption>
            <span class="panel-title">Slippage — buy</span>
            <span class="panel-sub">cents by size</span>
          </figcaption>
          <div
            :ref="setChartRef(`${venue.key}-slip-buy`)"
            class="chart-host"
            role="img"
            :aria-label="`${venue.short} buy slippage chart for ${outcomeLabel}`"
          ></div>
        </figure>

        <figure class="panel">
          <figcaption>
            <span class="panel-title">Slippage — sell</span>
            <span class="panel-sub">cents by size</span>
          </figcaption>
          <div
            :ref="setChartRef(`${venue.key}-slip-sell`)"
            class="chart-host"
            role="img"
            :aria-label="`${venue.short} sell slippage chart for ${outcomeLabel}`"
          ></div>
        </figure>

        <figure class="panel">
          <figcaption>
            <span class="panel-title">Spread</span>
            <span class="panel-sub">ask − bid, cents</span>
          </figcaption>
          <div
            :ref="setChartRef(`${venue.key}-spread`)"
            class="chart-host"
            role="img"
            :aria-label="`${venue.short} spread chart for ${outcomeLabel}`"
          ></div>
        </figure>

        <figure class="panel">
          <figcaption>
            <span class="panel-title">Liquidity ≤5c <span class="panel-unit">USD</span></span>
            <span class="panel-sub">bid/ask within mid±5c</span>
          </figcaption>
          <div
            :ref="setChartRef(`${venue.key}-liq`)"
            class="chart-host"
            role="img"
            :aria-label="`${venue.short} liquidity within 5 cents of mid in USD for ${outcomeLabel}`"
          ></div>
        </figure>
      </div>
    </section>
  </div>
  </div>
</template>
