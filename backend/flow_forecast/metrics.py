"""
Core order-book quantitative metric computations:
- Top-of-Book and Depth-Weighted Imbalance (with distance decay from mid)
- Microprice & Fair Value
- Multi-horizon Order Flow Imbalance (OFI)
- Aggressor delta and Cumulative Volume Delta (CVD)
"""

import math
from typing import List, Optional
from .models import DepthSnapshot, MetricsResult, TradeTick, PriceLevel
from .config import IMBALANCE_DECAY_RATE, OFI_WINDOWS_SEC, DEFAULT_TICK_SIZE

def compute_book_imbalances(bids: List[PriceLevel], asks: List[PriceLevel], mid: float) -> tuple[float, float, int, int]:
    """
    Computes:
    - Top of book imbalance: (bid0 - ask0) / (bid0 + ask0)
    - Depth-weighted imbalance: (Σw_i*bid_i - Σw_i*ask_i) / (Σw_i*bid_i + Σw_i*ask_i)
      where w_i decays with distance from mid: exp(-decay * distance_i)
    - Total bid depth qty & total ask depth qty
    """
    if not bids and not asks:
        return 0.0, 0.0, 0, 0

    bid0_qty = bids[0].quantity if bids else 0
    ask0_qty = asks[0].quantity if asks else 0
    tob_sum = bid0_qty + ask0_qty
    tob_imb = (bid0_qty - ask0_qty) / tob_sum if tob_sum > 0 else 0.0

    weighted_bid_sum = 0.0
    total_bid_qty = 0
    for level in bids:
        total_bid_qty += level.quantity
        dist = max(0.01, abs(mid - level.price))
        weight = math.exp(-IMBALANCE_DECAY_RATE * dist)
        weighted_bid_sum += level.quantity * weight

    weighted_ask_sum = 0.0
    total_ask_qty = 0
    for level in asks:
        total_ask_qty += level.quantity
        dist = max(0.01, abs(level.price - mid))
        weight = math.exp(-IMBALANCE_DECAY_RATE * dist)
        weighted_ask_sum += level.quantity * weight

    total_weighted = weighted_bid_sum + weighted_ask_sum
    depth_weighted_imb = (weighted_bid_sum - weighted_ask_sum) / total_weighted if total_weighted > 0 else 0.0

    return tob_imb, depth_weighted_imb, total_bid_qty, total_ask_qty

def compute_microprice_and_fair_value(bids: List[PriceLevel], asks: List[PriceLevel], ltp: float, mid: float) -> tuple[float, float]:
    """
    Computes:
    - Microprice: (Ask_price * Bid_qty + Bid_price * Ask_qty) / (Bid_qty + Ask_qty)
    - Fair value: Depth-weighted center of mass across top 5 levels
    """
    if not bids and not asks:
        return ltp, ltp
    if not bids:
        return asks[0].price, asks[0].price
    if not asks:
        return bids[0].price, bids[0].price

    b0 = bids[0]
    a0 = asks[0]
    qty_sum = b0.quantity + a0.quantity

    if qty_sum > 0:
        microprice = (a0.price * b0.quantity + b0.price * a0.quantity) / qty_sum
    else:
        microprice = mid

    # Fair value using top 5 levels center of mass
    sum_px_qty = 0.0
    sum_qty = 0
    for b in bids[:5]:
        sum_px_qty += b.price * b.quantity
        sum_qty += b.quantity
    for a in asks[:5]:
        sum_px_qty += a.price * a.quantity
        sum_qty += a.quantity

    fair_val = (sum_px_qty / sum_qty) if sum_qty > 0 else microprice
    return round(microprice, 4), round(fair_val, 4)

def calculate_single_ofi_delta(prev_snap: DepthSnapshot, curr_snap: DepthSnapshot) -> float:
    """
    Computes single step Order Flow Imbalance (OFI) according to Cont, Kukanov & Stoikov (2014):
    e_n = I(P^b_n >= P^b_{n-1})*q^b_n - I(P^b_n <= P^b_{n-1})*q^b_{n-1}
        - I(P^a_n <= P^a_{n-1})*q^a_n + I(P^a_n >= P^a_{n-1})*q^a_{n-1}
    """
    if not prev_snap.bids or not curr_snap.bids or not prev_snap.asks or not curr_snap.asks:
        return 0.0

    pb_prev, qb_prev = prev_snap.bids[0].price, prev_snap.bids[0].quantity
    pb_curr, qb_curr = curr_snap.bids[0].price, curr_snap.bids[0].quantity
    pa_prev, qa_prev = prev_snap.asks[0].price, prev_snap.asks[0].quantity
    pa_curr, qa_curr = curr_snap.asks[0].price, curr_snap.asks[0].quantity

    # Bid side contribution
    if pb_curr > pb_prev:
        delta_b = qb_curr
    elif pb_curr == pb_prev:
        delta_b = qb_curr - qb_prev
    else:
        delta_b = -qb_prev

    # Ask side contribution
    if pa_curr < pa_prev:
        delta_a = -qa_curr
    elif pa_curr == pa_prev:
        delta_a = -(qa_curr - qa_prev)
    else:
        delta_a = qa_prev

    return float(delta_b + delta_a)

def calculate_rolling_ofi(snapshot_history: List[DepthSnapshot], now: float) -> tuple[float, float, float]:
    """
    Computes rolling accumulated OFI for windows 5s, 30s, 2m.
    """
    if len(snapshot_history) < 2:
        return 0.0, 0.0, 0.0

    ofi_5s = 0.0
    ofi_30s = 0.0
    ofi_2m = 0.0

    cutoff_5s = now - OFI_WINDOWS_SEC["5s"]
    cutoff_30s = now - OFI_WINDOWS_SEC["30s"]
    cutoff_2m = now - OFI_WINDOWS_SEC["2m"]

    for i in range(1, len(snapshot_history)):
        curr = snapshot_history[i]
        prev = snapshot_history[i - 1]
        t = curr.timestamp

        if t < cutoff_2m:
            continue

        step_ofi = calculate_single_ofi_delta(prev, curr)
        ofi_2m += step_ofi
        if t >= cutoff_30s:
            ofi_30s += step_ofi
        if t >= cutoff_5s:
            ofi_5s += step_ofi

    return ofi_5s, ofi_30s, ofi_2m

def calculate_delta_and_cvd(trade_history: List[TradeTick], now: float, window_sec: float = 60.0) -> tuple[float, float]:
    """
    Computes recent aggressor delta (over window_sec) and all-time Cumulative Volume Delta (CVD).
    """
    if not trade_history:
        return 0.0, 0.0

    cvd = 0.0
    recent_delta = 0.0
    cutoff = now - window_sec

    for trade in trade_history:
        signed_qty = trade.quantity if trade.side == "BUY" else (-trade.quantity if trade.side == "SELL" else 0.0)
        cvd += signed_qty
        if trade.timestamp >= cutoff:
            recent_delta += signed_qty

    return float(recent_delta), float(cvd)

def compute_all_metrics(
    curr_snap: DepthSnapshot,
    snapshot_history: List[DepthSnapshot],
    trade_history: List[TradeTick],
    tick_size: float = DEFAULT_TICK_SIZE,
) -> MetricsResult:
    """Master evaluator assembling all quantitative features for the current snapshot."""
    bids = curr_snap.bids
    asks = curr_snap.asks
    ltp = curr_snap.ltp
    now = curr_snap.timestamp

    # Best bid and ask
    b0 = bids[0].price if bids else ltp
    a0 = asks[0].price if asks else ltp

    # Mid and spread
    if bids and asks:
        mid = round((b0 + a0) / 2.0, 4)
        spread_abs = max(0.0, round(a0 - b0, 4))
    else:
        mid = ltp
        spread_abs = 0.0
    spread_ticks = round(spread_abs / tick_size, 2) if tick_size > 0 else 0.0

    # 1. Book imbalances
    tob_imb, depth_weighted_imb, total_b_qty, total_a_qty = compute_book_imbalances(bids, asks, mid)

    # 2. Microprice & Fair value
    microprice, fair_val = compute_microprice_and_fair_value(bids, asks, ltp, mid)
    microprice_dist_ticks = round((microprice - ltp) / tick_size, 2) if tick_size > 0 else 0.0

    # 3. Rolling OFI
    ofi_5s, ofi_30s, ofi_2m = calculate_rolling_ofi(snapshot_history, now)

    # 4. Aggressor delta and CVD
    recent_delta, cvd = calculate_delta_and_cvd(trade_history, now)

    return MetricsResult(
        timestamp=now,
        ltp=ltp,
        mid_price=mid,
        spread_abs=spread_abs,
        spread_ticks=spread_ticks,
        tob_imbalance=round(tob_imb, 4),
        depth_weighted_imbalance=round(depth_weighted_imb, 4),
        microprice=microprice,
        fair_value=fair_val,
        microprice_distance_ticks=microprice_dist_ticks,
        ofi_5s=round(ofi_5s, 1),
        ofi_30s=round(ofi_30s, 1),
        ofi_2m=round(ofi_2m, 1),
        recent_delta=recent_delta,
        cumulative_volume_delta=cvd,
        total_bid_depth_qty=total_b_qty,
        total_ask_depth_qty=total_a_qty,
    )
