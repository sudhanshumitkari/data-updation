"""
Trade Level Generation Engine for Both BUY and SELL Directions:
Computes best entry, stop-loss, Target 1, Target 2, R:R, estimated slippage,
detailed rationale string, and actionability status ("no-trade" if R:R or confidence < threshold).
"""

from typing import List, Optional
from .models import DepthSnapshot, WallInfo, TradeLevelPlan, SweepDetails
from .config import (
    MIN_RISK_REWARD_RATIO,
    MIN_CONFIDENCE_FOR_TRADE,
    DEFAULT_TICK_SIZE,
)

def compute_buy_plan(
    snap: DepthSnapshot,
    walls: List[WallInfo],
    sweeps: List[SweepDetails],
    confidence: float,
    tick_size: float = DEFAULT_TICK_SIZE
) -> TradeLevelPlan:
    """
    Computes actionable BUY setup:
    - Entry: pullback to strongest persistent bid wall or near best bid.
    - Stop-loss: placed 2 ticks below the bid wall / invalidation price.
    - Targets: placed just before large ask walls or at standard multiple.
    """
    ltp = snap.ltp
    bids = snap.bids
    asks = snap.asks

    if not bids or ltp <= 0:
        return TradeLevelPlan(
            direction="BUY",
            entry_price=ltp,
            stop_loss=round(ltp * 0.99, 2),
            target_1=round(ltp * 1.01, 2),
            target_2=round(ltp * 1.02, 2),
            risk_reward=0.0,
            estimated_slippage_ticks=0.0,
            reason="Insufficient bid depth to establish support",
            strength_score=0.1,
            is_actionable=False
        )

    # 1. Identify primary bid support wall
    bid_walls = [w for w in walls if w.side == "BID" and w.price <= ltp]
    if bid_walls:
        best_support = bid_walls[0]
        entry = best_support.price
        wall_reason = f"Support at persistent Bid wall {best_support.quantity:,} lots @ ₹{best_support.price:.2f}"
        strength = max(0.5, 1.0 - best_support.spoof_risk_score)
    else:
        # Fallback to level 1 or 2 bid
        entry = bids[min(1, len(bids) - 1)].price
        wall_reason = f"Pullback entry at top bid support ₹{entry:.2f}"
        strength = 0.55

    # 2. Stop loss: 2 ticks below entry/wall
    stop_ticks = max(3, int(entry * 0.003 / tick_size))
    sl = round(entry - (stop_ticks * tick_size), 2)
    risk = max(0.05, entry - sl)

    # 3. Targets based on overhead ask walls
    ask_walls = [w for w in walls if w.side == "ASK" and w.price > entry]
    if ask_walls:
        # T1 right before closest ask wall (1 tick below)
        t1 = round(ask_walls[0].price - tick_size, 2)
        if len(ask_walls) > 1:
            t2 = round(ask_walls[1].price - tick_size, 2)
        else:
            t2 = round(t1 + (risk * 2.0), 2)
    else:
        # Standard projection based on R:R
        t1 = round(entry + (risk * 1.5), 2)
        t2 = round(entry + (risk * 2.8), 2)

    reward = max(0.05, t1 - entry)
    rr = round(reward / risk, 2) if risk > 0 else 0.0

    # Slippage from 1x sweep
    est_slip = sweeps[0].slippage_ticks if sweeps else 1.0

    # Actionable qualification
    is_actionable = (rr >= MIN_RISK_REWARD_RATIO) and (confidence >= MIN_CONFIDENCE_FOR_TRADE)

    return TradeLevelPlan(
        direction="BUY",
        entry_price=round(entry, 2),
        stop_loss=round(sl, 2),
        target_1=round(t1, 2),
        target_2=round(t2, 2),
        risk_reward=rr,
        estimated_slippage_ticks=est_slip,
        reason=wall_reason,
        strength_score=round(strength, 2),
        is_actionable=is_actionable
    )

def compute_sell_plan(
    snap: DepthSnapshot,
    walls: List[WallInfo],
    sweeps: List[SweepDetails],
    confidence: float,
    tick_size: float = DEFAULT_TICK_SIZE
) -> TradeLevelPlan:
    """
    Computes actionable SELL setup:
    - Entry: rally into strongest persistent ask wall or best ask.
    - Stop-loss: placed 2 ticks above the ask wall invalidation level.
    - Targets: placed just above large resting bid walls.
    """
    ltp = snap.ltp
    bids = snap.bids
    asks = snap.asks

    if not asks or ltp <= 0:
        return TradeLevelPlan(
            direction="SELL",
            entry_price=ltp,
            stop_loss=round(ltp * 1.01, 2),
            target_1=round(ltp * 0.99, 2),
            target_2=round(ltp * 0.98, 2),
            risk_reward=0.0,
            estimated_slippage_ticks=0.0,
            reason="Insufficient ask depth to establish resistance",
            strength_score=0.1,
            is_actionable=False
        )

    # 1. Identify primary ask resistance wall
    ask_walls = [w for w in walls if w.side == "ASK" and w.price >= ltp]
    if ask_walls:
        best_res = ask_walls[0]
        entry = best_res.price
        wall_reason = f"Resistance at persistent Ask wall {best_res.quantity:,} lots @ ₹{best_res.price:.2f}"
        strength = max(0.5, 1.0 - best_res.spoof_risk_score)
    else:
        entry = asks[min(1, len(asks) - 1)].price
        wall_reason = f"Rally entry at top ask resistance ₹{entry:.2f}"
        strength = 0.55

    # 2. Stop loss: 2 ticks above entry/wall
    stop_ticks = max(3, int(entry * 0.003 / tick_size))
    sl = round(entry + (stop_ticks * tick_size), 2)
    risk = max(0.05, sl - entry)

    # 3. Targets based on resting bid support walls
    bid_walls = [w for w in walls if w.side == "BID" and w.price < entry]
    if bid_walls:
        t1 = round(bid_walls[0].price + tick_size, 2)
        if len(bid_walls) > 1:
            t2 = round(bid_walls[1].price + tick_size, 2)
        else:
            t2 = round(t1 - (risk * 2.0), 2)
    else:
        t1 = round(entry - (risk * 1.5), 2)
        t2 = round(entry - (risk * 2.8), 2)

    reward = max(0.05, entry - t1)
    rr = round(reward / risk, 2) if risk > 0 else 0.0

    # Slippage from 1x sweep
    est_slip = sweeps[0].slippage_ticks if sweeps else 1.0

    is_actionable = (rr >= MIN_RISK_REWARD_RATIO) and (confidence >= MIN_CONFIDENCE_FOR_TRADE)

    return TradeLevelPlan(
        direction="SELL",
        entry_price=round(entry, 2),
        stop_loss=round(sl, 2),
        target_1=round(t1, 2),
        target_2=round(t2, 2),
        risk_reward=rr,
        estimated_slippage_ticks=est_slip,
        reason=wall_reason,
        strength_score=round(strength, 2),
        is_actionable=is_actionable
    )
