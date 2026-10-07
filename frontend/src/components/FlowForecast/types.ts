/**
 * Type contracts for Flow Forecast module.
 */

export interface PriceLevel {
  price: number;
  quantity: number;
  orders?: number;
}

export interface SweepDetails {
  target_quantity: number;
  levels_consumed: number;
  average_fill_price: number;
  slippage_ticks: number;
  post_sweep_price: number;
  side: 'BUY' | 'SELL';
  book_exhausted: boolean;
}

export interface WallInfo {
  price: number;
  quantity: number;
  side: 'BID' | 'ASK';
  first_seen_ts: number;
  last_seen_ts: number;
  lifetime_sec: number;
  is_persistent: boolean;
  spoof_risk_score: number; // 0.0 to 1.0
}

export interface AbsorptionEvent {
  price: number;
  absorbed_volume: number;
  side: string;
  timestamp: number;
  description: string;
}

export interface MetricsResult {
  timestamp: number;
  ltp: number;
  mid_price: number;
  spread_abs: number;
  spread_ticks: number;
  tob_imbalance: number;
  depth_weighted_imbalance: number;
  microprice: number;
  fair_value: number;
  microprice_distance_ticks: number;
  ofi_5s: number;
  ofi_30s: number;
  ofi_2m: number;
  recent_delta: number;
  cumulative_volume_delta: number;
  total_bid_depth_qty: number;
  total_ask_depth_qty: number;
}

export interface HorizonForecast {
  horizon: '10s' | '30s' | '1m';
  p_up: number;
  p_flat: number;
  p_down: number;
  direction: 'UP' | 'FLAT' | 'DOWN';
  expected_move_ticks: number;
  confidence: number;
}

export interface TradeLevelPlan {
  direction: 'BUY' | 'SELL';
  entry_price: number;
  stop_loss: number;
  target_1: number;
  target_2: number;
  risk_reward: number;
  estimated_slippage_ticks: number;
  reason: string;
  strength_score: number;
  is_actionable: boolean;
}

export interface FlowForecastResult {
  instrument_key: string;
  symbol: string;
  timestamp: number;
  ltp: number;
  metrics: MetricsResult;
  sweeps: {
    BUY: SweepDetails[];
    SELL: SweepDetails[];
  };
  walls: WallInfo[];
  absorptions: AbsorptionEvent[];
  forecasts: {
    '10s': HorizonForecast;
    '30s': HorizonForecast;
    '1m': HorizonForecast;
  };
  buy_plan: TradeLevelPlan;
  sell_plan: TradeLevelPlan;
  confidence: number;
  is_stale: boolean;
  is_thin_book: boolean;
}

export interface AccuracySummary {
  total_evaluated: number;
  hit_rate_pct: number;
  sample_size: number;
}

