"""
Order Book Sweep Simulation:
Walks the resting depth for market buys and market sells of size Q (1x, 3x, 10x avg trade size),
computing levels consumed, average execution price, slippage in ticks, and post-sweep market price.
"""

from typing import List, Dict
from .models import DepthSnapshot, SweepDetails, PriceLevel
from .config import SWEEP_MULTIPLIERS, DEFAULT_AVG_TRADE_SIZE, DEFAULT_TICK_SIZE

def simulate_side_sweep(
    levels: List[PriceLevel],
    target_qty: int,
    side: str,
    base_price: float,
    tick_size: float = DEFAULT_TICK_SIZE
) -> SweepDetails:
    """
    Walks levels on one side of the book to consume target_qty.
    - side == 'BUY': consumes asks (walks ascending prices)
    - side == 'SELL': consumes bids (walks descending prices)
    """
    if not levels or target_qty <= 0:
        return SweepDetails(
            target_quantity=target_qty,
            levels_consumed=0,
            average_fill_price=base_price,
            slippage_ticks=0.0,
            post_sweep_price=base_price,
            side=side,
            book_exhausted=True
        )

    remaining_qty = target_qty
    total_cost = 0.0
    levels_consumed = 0
    post_sweep_price = levels[0].price

    for lvl in levels:
        levels_consumed += 1
        fill_qty = min(remaining_qty, lvl.quantity)
        total_cost += fill_qty * lvl.price
        remaining_qty -= fill_qty
        post_sweep_price = lvl.price

        if remaining_qty <= 0:
            break

    filled_qty = target_qty - remaining_qty
    avg_fill_price = (total_cost / filled_qty) if filled_qty > 0 else base_price

    # Slippage relative to best price
    best_price = levels[0].price
    slippage_abs = abs(avg_fill_price - best_price)
    slippage_ticks = round(slippage_abs / tick_size, 2) if tick_size > 0 else 0.0

    return SweepDetails(
        target_quantity=target_qty,
        levels_consumed=levels_consumed,
        average_fill_price=round(avg_fill_price, 2),
        slippage_ticks=slippage_ticks,
        post_sweep_price=round(post_sweep_price, 2),
        side=side,
        book_exhausted=(remaining_qty > 0)
    )

def simulate_all_sweeps(
    snap: DepthSnapshot,
    avg_trade_size: int = DEFAULT_AVG_TRADE_SIZE,
    tick_size: float = DEFAULT_TICK_SIZE
) -> Dict[str, List[SweepDetails]]:
    """
    Computes sweeps for sizes [1x, 3x, 10x] of avg_trade_size for both BUY and SELL sides.
    """
    base_qty = max(25, avg_trade_size)
    bids = snap.bids
    asks = snap.asks
    ltp = snap.ltp

    buy_sweeps: List[SweepDetails] = []
    sell_sweeps: List[SweepDetails] = []

    for mult in SWEEP_MULTIPLIERS:
        q = int(base_qty * mult)
        # Market BUY eats asks
        buy_res = simulate_side_sweep(asks, q, "BUY", ltp, tick_size)
        buy_sweeps.append(buy_res)
        # Market SELL eats bids
        sell_res = simulate_side_sweep(bids, q, "SELL", ltp, tick_size)
        sell_sweeps.append(sell_res)

    return {
        "BUY": buy_sweeps,
        "SELL": sell_sweeps
    }
