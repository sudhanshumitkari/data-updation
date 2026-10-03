import time
from dataclasses import dataclass, field, asdict
from typing import List, Optional, Dict, Any

@dataclass
class OrderBookLevel:
    price: float
    quantity: int
    orders: int = 1

    def to_dict(self) -> Dict[str, Any]:
        return {
            "price": round(self.price, 2),
            "quantity": int(self.quantity),
            "orders": int(self.orders),
        }

@dataclass
class OrderBook:
    instrument_key: str
    symbol: str
    timestamp: float
    bids: List[OrderBookLevel] = field(default_factory=list)
    asks: List[OrderBookLevel] = field(default_factory=list)
    ltp: float = 0.0
    volume: int = 0
    total_buy_qty: int = 0
    total_sell_qty: int = 0

    @property
    def total_depth(self) -> int:
        depth = self.total_buy_qty + self.total_sell_qty
        if depth > 0:
            return depth
        return sum(b.quantity for b in self.bids) + sum(a.quantity for a in self.asks)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "instrument_key": self.instrument_key,
            "symbol": self.symbol,
            "timestamp": self.timestamp,
            "ltp": round(self.ltp, 2),
            "volume": int(self.volume),
            "total_buy_qty": int(self.total_buy_qty),
            "total_sell_qty": int(self.total_sell_qty),
            "bids": [b.to_dict() for b in self.bids],
            "asks": [a.to_dict() for a in self.asks],
        }

@dataclass
class TapeTrade:
    price: float
    quantity: int
    timestamp: float
    side: str  # 'BUY' or 'SELL'

    def to_dict(self) -> Dict[str, Any]:
        return {
            "price": round(self.price, 2),
            "quantity": int(self.quantity),
            "timestamp": self.timestamp,
            "side": self.side,
        }

@dataclass
class LargeWall:
    side: str  # 'BID' or 'ASK'
    price: float
    quantity: int
    multiple_of_avg: float
    first_seen: float
    persisted_seconds: float = 0.0
    distance_price: float = 0.0
    distance_pct: float = 0.0
    status: str = 'Stable'  # 'Stable', 'Suspicious', 'Pulled'
    is_spoof: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return {
            "side": self.side,
            "price": round(self.price, 2),
            "quantity": int(self.quantity),
            "multiple_of_avg": round(self.multiple_of_avg, 1),
            "first_seen": self.first_seen,
            "persisted_seconds": round(self.persisted_seconds, 1),
            "distance_price": round(self.distance_price, 2),
            "distance_pct": round(self.distance_pct, 2),
            "status": self.status,
            "is_spoof": self.is_spoof,
        }

@dataclass
class OrderBookFeatures:
    instrument_key: str
    symbol: str
    timestamp: float
    mid_price: float
    microprice: float
    spread: float
    spread_pct: float
    obi_top5: float
    obi_top10: float
    obi_top20: float = 0.0
    obi_top30: float = 0.0
    obi_rolling: float = 0.0
    obi_persistence: float = 0.0  # fraction of time OBI has persisted in direction
    depth_slope_bid: float = 0.0
    depth_slope_ask: float = 0.0
    rvol: float = 1.0
    vwap: float = 0.0
    vwap_deviation_pct: float = 0.0
    atr_1m: float = 0.0
    atr_5m: float = 0.0
    realized_volatility: float = 0.0
    momentum_pct: float = 0.0
    tape_buy_vol: int = 0
    tape_sell_vol: int = 0
    tape_aggressive_ratio: float = 0.0
    resting_walls: List[LargeWall] = field(default_factory=list)
    spoof_detected: bool = False
    absorption_detected: bool = False
    absorption_price: Optional[float] = None
    absorption_side: Optional[str] = None
    directional_score: float = 0.0  # -100 to +100
    directional_label: str = 'Neutral'  # 'Strong Upside', 'Mild Upside', 'Neutral', 'Mild Downside', 'Strong Downside'
    directional_confidence: float = 50.0  # 0 to 100%
    key_support_levels: List[float] = field(default_factory=list)
    key_resistance_levels: List[float] = field(default_factory=list)
    directional_reasons: List[str] = field(default_factory=list)
    poc_price: float = 0.0
    value_area_high: float = 0.0
    value_area_low: float = 0.0
    zscore_volume: float = 0.0
    zscore_imbalance: float = 0.0
    biggest_bid_price: float = 0.0
    biggest_bid_qty: int = 0
    biggest_ask_price: float = 0.0
    biggest_ask_qty: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "instrument_key": self.instrument_key,
            "symbol": self.symbol,
            "timestamp": self.timestamp,
            "mid_price": round(self.mid_price, 2),
            "microprice": round(self.microprice, 2),
            "spread": round(self.spread, 2),
            "spread_pct": round(self.spread_pct, 4),
            "obi_top5": round(self.obi_top5, 4),
            "obi_top10": round(self.obi_top10, 4),
            "obi_top20": round(self.obi_top20, 4),
            "obi_top30": round(self.obi_top30, 4),
            "obi_rolling": round(self.obi_rolling, 4),
            "obi_persistence": round(self.obi_persistence, 2),
            "depth_slope_bid": round(self.depth_slope_bid, 4),
            "depth_slope_ask": round(self.depth_slope_ask, 4),
            "rvol": round(self.rvol, 2),
            "vwap": round(self.vwap, 2),
            "vwap_deviation_pct": round(self.vwap_deviation_pct, 2),
            "atr_1m": round(self.atr_1m, 2),
            "atr_5m": round(self.atr_5m, 2),
            "realized_volatility": round(self.realized_volatility, 2),
            "momentum_pct": round(self.momentum_pct, 4),
            "tape_buy_vol": int(self.tape_buy_vol),
            "tape_sell_vol": int(self.tape_sell_vol),
            "tape_aggressive_ratio": round(self.tape_aggressive_ratio, 4),
            "resting_walls": [w.to_dict() for w in self.resting_walls],
            "spoof_detected": self.spoof_detected,
            "absorption_detected": self.absorption_detected,
            "absorption_price": round(self.absorption_price, 2) if self.absorption_price else None,
            "absorption_side": self.absorption_side,
            "directional_score": round(self.directional_score, 1),
            "directional_label": self.directional_label,
            "directional_confidence": round(self.directional_confidence, 1),
            "key_support_levels": [round(p, 2) for p in self.key_support_levels],
            "key_resistance_levels": [round(p, 2) for p in self.key_resistance_levels],
            "directional_reasons": self.directional_reasons,
            "poc_price": round(self.poc_price, 2),
            "value_area_high": round(self.value_area_high, 2),
            "value_area_low": round(self.value_area_low, 2),
            "zscore_volume": round(self.zscore_volume, 2),
            "zscore_imbalance": round(self.zscore_imbalance, 2),
            "biggest_bid_price": round(self.biggest_bid_price, 2),
            "biggest_bid_qty": int(self.biggest_bid_qty),
            "biggest_ask_price": round(self.biggest_ask_price, 2),
            "biggest_ask_qty": int(self.biggest_ask_qty),
        }

@dataclass
class ScannerResult:
    instrument_key: str
    symbol: str
    score: float
    direction: str  # 'BULLISH', 'BEARISH', or 'NEUTRAL'
    ltp: float
    spread_pct: float
    rvol: float
    obi_top5: float
    microprice_diff: float
    tape_ratio: float
    reasons: List[str]
    timestamp: float
    change_pct: float = 0.0
    volume: int = 0
    signal: str = 'WAIT'  # 'BUY', 'SELL', 'WAIT'
    direction_strength: str = 'Neutral'  # 'Strong Up', 'Up', 'Neutral', 'Down', 'Strong Down'
    confidence_pct: float = 50.0
    biggest_bid_price: float = 0.0
    biggest_bid_qty: int = 0
    biggest_ask_price: float = 0.0
    biggest_ask_qty: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "instrument_key": self.instrument_key,
            "symbol": self.symbol,
            "score": round(self.score, 1),
            "direction": self.direction,
            "ltp": round(self.ltp, 2),
            "change_pct": round(self.change_pct, 2),
            "volume": int(self.volume),
            "spread_pct": round(self.spread_pct, 4),
            "rvol": round(self.rvol, 2),
            "obi_top5": round(self.obi_top5, 4),
            "microprice_diff": round(self.microprice_diff, 2),
            "tape_ratio": round(self.tape_ratio, 4),
            "signal": self.signal,
            "direction_strength": self.direction_strength,
            "confidence_pct": round(self.confidence_pct, 1),
            "biggest_bid_price": round(self.biggest_bid_price, 2),
            "biggest_bid_qty": int(self.biggest_bid_qty),
            "biggest_ask_price": round(self.biggest_ask_price, 2),
            "biggest_ask_qty": int(self.biggest_ask_qty),
            "reasons": self.reasons,
            "timestamp": self.timestamp,
        }

@dataclass
class TradeSignal:
    id: str
    instrument_key: str
    symbol: str
    side: str  # 'BUY' or 'SELL'
    entry_price: float
    stop_loss: float
    target_1: float
    target_2: float
    risk_reward: float
    suggested_qty: int
    confidence_score: float
    reasons: List[str]
    timestamp: float
    expiry_time: float
    entry_zone_low: float = 0.0
    entry_zone_high: float = 0.0
    user_capital: float = 1000000.0
    risk_pct: float = 1.0
    biggest_bid_price: float = 0.0
    biggest_bid_qty: int = 0
    biggest_ask_price: float = 0.0
    biggest_ask_qty: int = 0
    status: str = 'ACTIVE'  # 'ACTIVE', 'TARGET1_HIT', 'TARGET2_HIT', 'STOPPED_OUT', 'EXPIRED', 'REVERSED', 'CLOSED'
    exit_guidance_status: str = 'MONITORING'  # 'MONITORING', 'TARGET1_HIT', 'TARGET2_HIT', 'STOP_HIT', 'TRAILING_STOP_ACTIVE', 'IMBALANCE_REVERSAL', 'OPPOSING_WALL_ALERT', 'EXPIRED'
    exit_price: Optional[float] = None
    exit_time: Optional[float] = None
    realized_pnl: float = 0.0
    target_1_hit: bool = False
    trailing_stop: Optional[float] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "instrument_key": self.instrument_key,
            "symbol": self.symbol,
            "side": self.side,
            "entry_price": round(self.entry_price, 2),
            "entry_zone_low": round(self.entry_zone_low, 2),
            "entry_zone_high": round(self.entry_zone_high, 2),
            "stop_loss": round(self.stop_loss, 2),
            "target_1": round(self.target_1, 2),
            "target_2": round(self.target_2, 2),
            "risk_reward": round(self.risk_reward, 2),
            "suggested_qty": int(self.suggested_qty),
            "confidence_score": round(self.confidence_score, 1),
            "user_capital": round(self.user_capital, 2),
            "risk_pct": round(self.risk_pct, 2),
            "biggest_bid_price": round(self.biggest_bid_price, 2),
            "biggest_bid_qty": int(self.biggest_bid_qty),
            "biggest_ask_price": round(self.biggest_ask_price, 2),
            "biggest_ask_qty": int(self.biggest_ask_qty),
            "reasons": self.reasons,
            "timestamp": self.timestamp,
            "expiry_time": self.expiry_time,
            "status": self.status,
            "exit_guidance_status": self.exit_guidance_status,
            "exit_price": round(self.exit_price, 2) if self.exit_price is not None else None,
            "exit_time": self.exit_time,
            "realized_pnl": round(self.realized_pnl, 2),
            "target_1_hit": self.target_1_hit,
            "trailing_stop": round(self.trailing_stop, 2) if self.trailing_stop is not None else None,
        }

@dataclass
class Position:
    id: str
    signal_id: str
    instrument_key: str
    symbol: str
    side: str  # 'BUY' or 'SELL'
    entry_price: float
    current_price: float
    quantity: int
    stop_loss: float
    target_1: float
    target_2: float
    trailing_stop: Optional[float]
    target_1_hit: bool
    unrealized_pnl: float
    realized_pnl: float
    entry_time: float
    status: str  # 'OPEN', 'CLOSED'
    mode: str = 'paper'  # 'paper' or 'live'
    exit_price: Optional[float] = None
    exit_time: Optional[float] = None
    exit_reason: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "signal_id": self.signal_id,
            "instrument_key": self.instrument_key,
            "symbol": self.symbol,
            "side": self.side,
            "entry_price": round(self.entry_price, 2),
            "current_price": round(self.current_price, 2),
            "quantity": int(self.quantity),
            "stop_loss": round(self.stop_loss, 2),
            "target_1": round(self.target_1, 2),
            "target_2": round(self.target_2, 2),
            "trailing_stop": round(self.trailing_stop, 2) if self.trailing_stop is not None else None,
            "target_1_hit": self.target_1_hit,
            "unrealized_pnl": round(self.unrealized_pnl, 2),
            "realized_pnl": round(self.realized_pnl, 2),
            "entry_time": self.entry_time,
            "status": self.status,
            "mode": self.mode,
            "exit_price": round(self.exit_price, 2) if self.exit_price is not None else None,
            "exit_time": self.exit_time,
            "exit_reason": self.exit_reason,
        }

@dataclass
class PerformanceReport:
    total_trades: int = 0
    winning_trades: int = 0
    losing_trades: int = 0
    win_rate: float = 0.0
    profit_factor: float = 0.0
    average_r: float = 0.0
    total_pnl: float = 0.0
    max_drawdown_pct: float = 0.0
    per_strategy: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "total_trades": self.total_trades,
            "winning_trades": self.winning_trades,
            "losing_trades": self.losing_trades,
            "win_rate": round(self.win_rate, 2),
            "profit_factor": round(self.profit_factor, 2),
            "average_r": round(self.average_r, 2),
            "total_pnl": round(self.total_pnl, 2),
            "max_drawdown_pct": round(self.max_drawdown_pct, 2),
            "per_strategy": self.per_strategy,
        }
