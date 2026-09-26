export type OrderSide = 'BUY' | 'SELL';
export type OrderType = 'MARKET' | 'LIMIT';
export type PositionStatus = 'OPEN' | 'CLOSED';
export type LimitOrderStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED';

export interface PaperOrder {
  id: string;
  instrument_key: string;
  symbol: string;
  side: OrderSide;
  order_type: OrderType;
  quantity: number;
  entry_price: number;
  target_price?: number;
  stop_loss?: number;
  created_at: number;
  status: 'PENDING' | 'OPEN' | 'CLOSED' | 'CANCELLED';
  user_email?: string;
  user_name?: string;
  user_picture?: string;
}

export interface PaperPosition {
  id: string;
  instrument_key: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  entry_price: number;
  target_price?: number;
  stop_loss?: number;
  opened_at: number;
  invested_amount: number;
  user_email?: string;
  user_name?: string;
  user_picture?: string;
}

export interface ClosedTrade {
  id: string;
  instrument_key: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  entry_price: number;
  exit_price: number;
  target_price?: number;
  stop_loss?: number;
  pnl: number;
  pnl_pct: number;
  exit_reason: 'TARGET_HIT' | 'STOP_LOSS_HIT' | 'MANUAL_EXIT';
  opened_at: number;
  closed_at: number;
  user_email?: string;
  user_name?: string;
  user_picture?: string;
}

export interface PaperTradingAccount {
  user_email?: string;
  initial_balance: number;
  cash_balance: number;
  realized_pnl: number;
  positions: PaperPosition[];
  pending_orders: PaperOrder[];
  closed_trades: ClosedTrade[];
}
