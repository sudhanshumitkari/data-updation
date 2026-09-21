export interface Instrument {
  instrument_key: string;
  symbol: string;
  name: string;
  exchange: string;
}

export interface DepthQuote {
  bid_price: number;
  bid_qty: number;
  ask_price: number;
  ask_qty: number;
}

export interface MarketSnapshot {
  instrument_key: string;
  symbol: string;
  ltp: number;
  prev_close: number;
  open: number;
  high: number;
  low: number;
  close: number;
  change: number;
  change_pct: number;
  volume: number;
  bid_price: number;
  ask_price: number;
  bid_qty: number;
  ask_qty: number;
  total_buy_qty: number;
  total_sell_qty: number;
  depth?: DepthQuote[];
  last_trade_time: number;
  update_count: number;
  price_direction: number; // 1 = up, -1 = down, 0 = unchanged
}

export interface StreamerStatus {
  is_connected: boolean;
  has_token: boolean;
  total_instruments: number;
  ticks_per_sec: number;
  total_ticks: number;
  error?: string;
}

export type SortField =
  | 'symbol'
  | 'ltp'
  | 'change'
  | 'change_pct'
  | 'volume'
  | 'open'
  | 'high'
  | 'low'
  | 'close'
  | 'bid_price'
  | 'ask_price'
  | 'last_trade_time';

export type SortDirection = 'asc' | 'desc';
export type FilterCategory = 'ALL' | 'GAINERS' | 'LOSERS' | 'ACTIVE';
