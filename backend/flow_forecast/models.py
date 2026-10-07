"""
Typed models for the isolated Flow Forecast module.
All data contracts are strictly defined and typed.
"""

from dataclasses import dataclass, field, asdict
from typing import List, Dict, Optional, Any

@dataclass(slots=True)
class PriceLevel:
    price: float
    quantity: int
    orders: int = 1

@dataclass(slots=True)
class DepthSnapshot:
    instrument_key: str
    symbol: str
    timestamp: float
    ltp: float
    bids: List[PriceLevel]
    asks: List[PriceLevel]
    volume: int = 0
    total_buy_qty: int = 0
    total_sell_qty: int = 0

@dataclass(slots=True)
class TradeTick:
    timestamp: float
    price: float
    quantity: int
    side: str  # "BUY", "SELL", or "UNKNOWN"

@dataclass(slots=True)
class SweepDetails:
    target_quantity: int
    levels_consumed: int
    average_fill_price: float
    slippage_ticks: float
    post_sweep_price: float
    side: str  # "BUY" (walks asks) or "SELL" (walks bids)
    book_exhausted: bool = False

@dataclass(slots=True)
class WallInfo:
    price: float
    quantity: int
    side: str  # "BID" or "ASK"
    first_seen_ts: float
    last_seen_ts: float
    lifetime_sec: float
    is_persistent: bool
    spoof_risk_score: float  # 0.0 (very reliable) to 1.0 (high spoof / flickering risk)

@dataclass(slots=True)
class AbsorptionEvent:
    price: float
    absorbed_volume: int
    side: str
    timestamp: float
    description: str

@dataclass(slots=True)
class MetricsResult:
    timestamp: float
    ltp: float
    mid_price: float
    spread_abs: float
    spread_ticks: float
    # 1. Book Imbalances
    tob_imbalance: float  # Top of book: (bid0 - ask0)/(bid0 + ask0) [-1.0, 1.0]
    depth_weighted_imbalance: float  # Distance decayed: (ΣwB - ΣwA)/(ΣwB + ΣwA) [-1.0, 1.0]
    # 2. Microprice & Fair value
    microprice: float
    fair_value: float
    microprice_distance_ticks: float
    # 3. OFI (Order Flow Imbalance) over rolling windows
    ofi_5s: float
    ofi_30s: float
    ofi_2m: float
    # 4. Aggressor Delta & CVD
    recent_delta: float
    cumulative_volume_delta: float
    # 5. Liquidity thickness
    total_bid_depth_qty: int
    total_ask_depth_qty: int

@dataclass(slots=True)
class HorizonForecast:
    horizon: str  # "10s", "30s", "1m"
    p_up: float   # 0.0 to 1.0
    p_flat: float # 0.0 to 1.0
    p_down: float # 0.0 to 1.0
    direction: str  # "UP", "FLAT", "DOWN"
    expected_move_ticks: float
    confidence: float  # 0.0 to 1.0

@dataclass(slots=True)
class TradeLevelPlan:
    direction: str  # "BUY" or "SELL"
    entry_price: float
    stop_loss: float
    target_1: float
    target_2: float
    risk_reward: float
    estimated_slippage_ticks: float
    reason: str
    strength_score: float  # 0.0 to 1.0
    is_actionable: bool  # False if R:R or confidence < threshold ("no-trade")

@dataclass(slots=True)
class FlowForecastResult:
    instrument_key: str
    symbol: str
    timestamp: float
    ltp: float
    metrics: MetricsResult
    sweeps: Dict[str, List[SweepDetails]]  # "BUY": [1x, 3x, 10x], "SELL": [...]
    walls: List[WallInfo]
    absorptions: List[AbsorptionEvent]
    forecasts: Dict[str, HorizonForecast]  # "10s", "30s", "1m"
    buy_plan: TradeLevelPlan
    sell_plan: TradeLevelPlan
    confidence: float
    is_stale: bool = False
    is_thin_book: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)
