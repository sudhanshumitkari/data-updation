"""
Configuration for the isolated Flow Forecast module.
All parameters, weights, and thresholds are centrally tuned here.
"""

import os
from typing import Dict, Any

# Master feature flag (Default OFF per Prime Directive)
FLOW_FORECAST_ENABLED: bool = os.getenv("FLOW_FORECAST_ENABLED", "false").lower() in ("true", "1", "yes")

# Default tick size for NSE equity instruments
DEFAULT_TICK_SIZE: float = 0.05

# Buffer capacities and throttling
DEFAULT_SNAPSHOT_BUFFER_SIZE: int = 300
DEFAULT_TRADE_BUFFER_SIZE: int = 500
MAX_UPDATES_PER_SEC: float = 5.0  # Max 5 computes/sec per symbol (200ms throttle)

# Imbalance decay rate: higher means far levels matter less
# weight_i = exp(-decay * distance_i)
IMBALANCE_DECAY_RATE: float = 0.15

# Order Flow Imbalance (OFI) rolling window durations in seconds
OFI_WINDOWS_SEC = {
    "5s": 5.0,
    "30s": 30.0,
    "2m": 120.0,
}

# Wall detection: k multiplier over rolling median level quantity
WALL_MEDIAN_MULTIPLIER: float = 3.5
# Minimum lot quantity to be qualified as a potential wall
WALL_MIN_QUANTITY: int = 500
# Spoof lifetime threshold (seconds): if cancelled before this, deemed high spoof risk
WALL_MIN_PERSISTENT_LIFETIME_SEC: float = 4.0

# Sweep simulation sizing multipliers based on average trade size
SWEEP_MULTIPLIERS = [1.0, 3.0, 10.0]
# Fallback average trade size if history is empty
DEFAULT_AVG_TRADE_SIZE: int = 150

# Horizon forecasting weights for the logistic linear combination
# Features: [decayed_imbalance, ofi_30s_norm, cvd_momentum, microprice_bias, sweep_asymmetry]
FORECAST_FEATURE_WEIGHTS: Dict[str, float] = {
    "decayed_imbalance": 2.2,
    "ofi_30s_norm": 1.8,
    "cvd_momentum": 1.4,
    "microprice_bias": 2.0,
    "sweep_asymmetry": 1.6,
}

# Confidence penalties
SPREAD_TICK_PENALTY_THRESHOLD: float = 4.0  # Spread > 4 ticks penalizes confidence
THIN_BOOK_DEPTH_THRESHOLD: int = 500        # Total top 5 depth qty < 500 penalizes confidence
STALE_FEED_SECONDS_THRESHOLD: float = 10.0  # No ticks for > 10s reduces confidence heavily

# Trade plan thresholds
MIN_RISK_REWARD_RATIO: float = 1.4
MIN_CONFIDENCE_FOR_TRADE: float = 0.52

# Horizons supported (in seconds)
HORIZONS = {
    "10s": 10.0,
    "30s": 30.0,
    "1m": 60.0,
}
