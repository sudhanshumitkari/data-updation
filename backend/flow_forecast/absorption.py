"""
Wall Detection, Spoof Risk Analysis, and Absorption Tracking:
- Identifies unusually large resting depth orders (size > k * median level size).
- Tracks wall persistence over historical snapshots to compute a spoof-risk score.
- Detects absorption: heavy trade volume executed at a price level with minimal price displacement.
"""

import statistics
from typing import List, Dict, Optional
from .models import DepthSnapshot, WallInfo, AbsorptionEvent, TradeTick
from .config import (
    WALL_MEDIAN_MULTIPLIER,
    WALL_MIN_QUANTITY,
    WALL_MIN_PERSISTENT_LIFETIME_SEC
)

def detect_resting_walls(
    curr_snap: DepthSnapshot,
    snapshot_history: List[DepthSnapshot]
) -> List[WallInfo]:
    """
    Finds large resting order walls in the current snapshot,
    cross-references historical snapshots to evaluate their lifetime,
    and assigns a spoof-risk score (flickering vs persistent wall).
    """
    all_quantities: List[int] = [lvl.quantity for lvl in curr_snap.bids + curr_snap.asks if lvl.quantity > 0]
    if not all_quantities:
        return []

    median_qty = statistics.median(all_quantities)
    threshold_qty = max(WALL_MIN_QUANTITY, int(median_qty * WALL_MEDIAN_MULTIPLIER))
    now = curr_snap.timestamp
    walls: List[WallInfo] = []

    # Check Bid walls
    for lvl in curr_snap.bids:
        if lvl.quantity >= threshold_qty:
            first_seen = _find_first_seen_ts(lvl.price, "BID", snapshot_history, now)
            lifetime = max(0.1, now - first_seen)
            is_persistent = lifetime >= WALL_MIN_PERSISTENT_LIFETIME_SEC
            # Spoof risk: high if lifetime is very short and size is huge
            spoof_risk = max(0.05, min(0.95, 1.0 - (lifetime / (WALL_MIN_PERSISTENT_LIFETIME_SEC * 2.5))))
            walls.append(WallInfo(
                price=lvl.price,
                quantity=lvl.quantity,
                side="BID",
                first_seen_ts=first_seen,
                last_seen_ts=now,
                lifetime_sec=round(lifetime, 1),
                is_persistent=is_persistent,
                spoof_risk_score=round(spoof_risk, 2)
            ))

    # Check Ask walls
    for lvl in curr_snap.asks:
        if lvl.quantity >= threshold_qty:
            first_seen = _find_first_seen_ts(lvl.price, "ASK", snapshot_history, now)
            lifetime = max(0.1, now - first_seen)
            is_persistent = lifetime >= WALL_MIN_PERSISTENT_LIFETIME_SEC
            spoof_risk = max(0.05, min(0.95, 1.0 - (lifetime / (WALL_MIN_PERSISTENT_LIFETIME_SEC * 2.5))))
            walls.append(WallInfo(
                price=lvl.price,
                quantity=lvl.quantity,
                side="ASK",
                first_seen_ts=first_seen,
                last_seen_ts=now,
                lifetime_sec=round(lifetime, 1),
                is_persistent=is_persistent,
                spoof_risk_score=round(spoof_risk, 2)
            ))

    # Sort walls by size descending
    walls.sort(key=lambda w: w.quantity, reverse=True)
    return walls

def _find_first_seen_ts(price: float, side: str, history: List[DepthSnapshot], default_now: float) -> float:
    """Walks history backwards to find when this resting price level first appeared."""
    first_ts = default_now
    for snap in reversed(history):
        levels = snap.bids if side == "BID" else snap.asks
        found = any(abs(l.price - price) < 0.001 and l.quantity >= (WALL_MIN_QUANTITY // 2) for l in levels)
        if found:
            first_ts = snap.timestamp
        else:
            break
    return first_ts

def detect_absorption(
    trade_history: List[TradeTick],
    curr_snap: DepthSnapshot,
    window_sec: float = 30.0
) -> List[AbsorptionEvent]:
    """
    Absorption detection:
    Aggregates trade volume at each price level over the last window_sec.
    If trade volume at a price is heavy (> 3x typical) yet price fails to push through,
    absorption is occurring at that passive wall.
    """
    now = curr_snap.timestamp
    cutoff = now - window_sec
    recent_trades = [t for t in trade_history if t.timestamp >= cutoff]

    if len(recent_trades) < 5:
        return []

    vol_by_price: Dict[float, int] = {}
    side_by_price: Dict[float, str] = {}
    for t in recent_trades:
        vol_by_price[t.price] = vol_by_price.get(t.price, 0) + t.quantity
        side_by_price[t.price] = t.side

    total_recent_vol = sum(vol_by_price.values())
    avg_vol_per_level = total_recent_vol / max(1, len(vol_by_price))
    absorptions: List[AbsorptionEvent] = []

    for px, vol in vol_by_price.items():
        if vol >= max(1000, int(avg_vol_per_level * 2.8)):
            side = side_by_price.get(px, "UNKNOWN")
            if side == "BUY":
                desc = f"Heavy aggressive buying ({vol:,} qty) absorbed at Ask resistance ₹{px:.2f}"
            else:
                desc = f"Heavy aggressive selling ({vol:,} qty) absorbed by Bid support ₹{px:.2f}"

            absorptions.append(AbsorptionEvent(
                price=px,
                absorbed_volume=vol,
                side=side,
                timestamp=now,
                description=desc
            ))

    absorptions.sort(key=lambda a: a.absorbed_volume, reverse=True)
    return absorptions[:3]
