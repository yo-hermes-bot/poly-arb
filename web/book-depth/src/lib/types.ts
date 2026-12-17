export type Outcome = 'home_win' | 'draw' | 'away_win';

export type VenueKey = 'polymarket' | 'hyperliquid';

export type SizeUnit = 'usd' | 'shares';

export interface SlipEntry {
  avg: number | null;
  slip: number | null;
  filled: number;
  ok: boolean;
}

export interface SlipSide {
  buy: Record<string, SlipEntry>;
  sell: Record<string, SlipEntry>;
}

export interface Frame {
  t: number;
  ts_ms: number | null;
  mid: number | null;
  best_bid: number | null;
  best_ask: number | null;
  depth5_bid: number;
  depth5_ask: number;
  bids: Array<[number, number]>;
  asks: Array<[number, number]>;
  slip: SlipSide;
}

export interface Asset {
  asset_id: string | number;
  label: string;
  frames: Frame[];
}

export interface VenueData {
  assets: Record<string, Asset>;
}

export interface GameData {
  slug: string;
  title: string;
  ko_utc: string;
  ko_ms: number;
  frame_step_s: number;
  t_min_s: number;
  t_max_s: number;
  outcomes: Outcome[];
  venues: Record<VenueKey, VenueData>;
}
