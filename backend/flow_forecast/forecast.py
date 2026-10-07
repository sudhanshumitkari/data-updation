"""
Probabilistic Multi-Horizon Direction Forecast Engine:
Combines order book metrics, OFI, CVD, microprice, and sweep asymmetry
into calibrated probabilities: P(UP), P(FLAT), P(DOWN) over 10s, 30s, and 1m horizons.
"""

import math
from typing import Dict, List
from .models import MetricsResult, HorizonForecast, SweepDetails
from .config import (
    FORECAST_FEATURE_WEIGHTS,
    SPREAD_TICK_PENALTY_THRESHOLD,
    THIN_BOOK_DEPTH_THRESHOLD,
    STALE_FEED_SECONDS_THRESHOLD,
    HORIZONS,
    DEFAULT_TICK_SIZE,
)

def _sigmoid(x: float) -> float:
    """Stable logistic sigmoid function."""
    if x >= 15.0:
        return 1.0
    if x <= -15.0:
        return 0.0
    return 1.0 / (1.0 + math.exp(-x))

def calculate_confidence_score(
    metrics: MetricsResult,
    feed_age_sec: float
) -> float:
    """
    Computes a base confidence score (0.0 to 1.0).
    Penalizes wide spread, thin depth liquidity, and stale timestamps.
    """
    conf = 0.88  # High base confidence for clean active feed

    # 1. Spread penalty: wide spread introduces ambiguity
    if metrics.spread_ticks > SPREAD_TICK_PENALTY_THRESHOLD:
        penalty = min(0.35, (metrics.spread_ticks - SPREAD_TICK_PENALTY_THRESHOLD) * 0.05)
        conf -= penalty

    # 2. Thin book penalty: depth < threshold indicates low institutional commitment
    total_depth = metrics.total_bid_depth_qty + metrics.total_ask_depth_qty
    if total_depth < THIN_BOOK_DEPTH_THRESHOLD:
        ratio = max(0.0, total_depth / THIN_BOOK_DEPTH_THRESHOLD)
        conf -= (1.0 - ratio) * 0.25

    # 3. Stale feed penalty
    if feed_age_sec > STALE_FEED_SECONDS_THRESHOLD:
        stale_factor = min(0.40, (feed_age_sec - STALE_FEED_SECONDS_THRESHOLD) * 0.04)
        conf -= stale_factor

    return max(0.15, min(0.96, round(conf, 2)))

def calculate_horizon_forecast(
    horizon_key: str,
    metrics: MetricsResult,
    buy_sweeps: List[SweepDetails],
    sell_sweeps: List[SweepDetails],
    base_confidence: float,
    tick_size: float = DEFAULT_TICK_SIZE
) -> HorizonForecast:
    """
    Calculates probability distribution and expected ticks move for a specific horizon.
    """
    weights = FORECAST_FEATURE_WEIGHTS

    # 1. Normalized features
    # Imbalance [-1.0, 1.0]
    f_imb = metrics.depth_weighted_imbalance

    # OFI: select appropriate window based on horizon
    if horizon_key == "10s":
        raw_ofi = metrics.ofi_5s
    elif horizon_key == "30s":
        raw_ofi = metrics.ofi_30s
    else:
        raw_ofi = metrics.ofi_2m
    # Normalize OFI with tanh scaling
    f_ofi = math.tanh(raw_ofi / 1500.0)

    # CVD momentum [-1.0, 1.0]
    f_cvd = math.tanh(metrics.recent_delta / 2500.0)

    # Microprice bias relative to LTP in ticks
    f_micro = math.tanh(metrics.microprice_distance_ticks / 3.0)

    # Sweep asymmetry: compare buy sweep post-price move vs sell sweep post-price move
    # If ask side is thin, buy sweep pushes price up more than sell sweep pushes down
    f_sweep = 0.0
    if buy_sweeps and sell_sweeps:
        buy_slip = buy_sweeps[0].slippage_ticks
        sell_slip = sell_sweeps[0].slippage_ticks
        # If sell slippage is higher, bid side is thinner -> downward bias
        f_sweep = math.tanh((buy_slip - sell_slip) / 2.0)

    # Combined linear score Z
    z_score = (
        weights.get("decayed_imbalance", 2.2) * f_imb +
        weights.get("ofi_30s_norm", 1.8) * f_ofi +
        weights.get("cvd_momentum", 1.4) * f_cvd +
        weights.get("microprice_bias", 2.0) * f_micro +
        weights.get("sweep_asymmetry", 1.6) * f_sweep
    )

    # Horizon scaling: longer horizon has slightly higher dispersion
    horizon_scale = 1.0 if horizon_key == "10s" else (1.15 if horizon_key == "30s" else 1.30)
    z_scaled = z_score * horizon_scale

    # Logistic calibration
    # Base probability of UP vs DOWN
    p_up_raw = _sigmoid(z_scaled)
    p_down_raw = 1.0 - p_up_raw

    # Probability of FLAT / chop increases when |z_score| is close to 0
    neutral_pull = math.exp(-abs(z_scaled) * 1.5)
    p_flat = round(0.12 + 0.38 * neutral_pull, 3)

    # Distribute remaining probability between UP and DOWN
    remaining = 1.0 - p_flat
    p_up = round(p_up_raw * remaining, 3)
    p_down = round(p_down_raw * remaining, 3)

    # Ensure sum == 1.0
    total = p_up + p_flat + p_down
    if total > 0:
        p_up = round(p_up / total, 3)
        p_flat = round(p_flat / total, 3)
        p_down = round(1.0 - p_up - p_flat, 3)

    # Determine direction
    if p_up >= max(p_down, p_flat) and (p_up - p_down) > 0.08:
        direction = "UP"
    elif p_down >= max(p_up, p_flat) and (p_down - p_up) > 0.08:
        direction = "DOWN"
    else:
        direction = "FLAT"

    # Expected move in ticks
    net_prob_diff = p_up - p_down
    expected_move_ticks = round(net_prob_diff * (2.5 if horizon_key == "10s" else (4.5 if horizon_key == "30s" else 7.0)), 1)

    return HorizonForecast(
        horizon=horizon_key,
        p_up=p_up,
        p_flat=p_flat,
        p_down=p_down,
        direction=direction,
        expected_move_ticks=expected_move_ticks,
        confidence=base_confidence
    )

def generate_all_forecasts(
    metrics: MetricsResult,
    sweeps: Dict[str, List[SweepDetails]],
    feed_age_sec: float,
    tick_size: float = DEFAULT_TICK_SIZE
) -> tuple[Dict[str, HorizonForecast], float]:
    """Generates forecasts for 10s, 30s, and 1m horizons along with base confidence."""
    confidence = calculate_confidence_score(metrics, feed_age_sec)
    buy_sweeps = sweeps.get("BUY", [])
    sell_sweeps = sweeps.get("SELL", [])

    forecasts: Dict[str, HorizonForecast] = {}
    for h in ("10s", "30s", "1m"):
        forecasts[h] = calculate_horizon_forecast(h, metrics, buy_sweeps, sell_sweeps, confidence, tick_size)

    return forecasts, confidence
