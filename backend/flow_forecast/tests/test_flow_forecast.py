"""
Unit Tests for the Flow Forecast Module:
Tests metrics, sweep simulation, absorption, forecasts, and edge cases:
- Empty side
- One-level book
- Crossed book
- Zero sizes
- Stale timestamps
- Replay mode with recorded / synthetic ticks
"""

import pytest
import time
from backend.flow_forecast.models import DepthSnapshot, PriceLevel, TradeTick
from backend.flow_forecast.metrics import (
    compute_book_imbalances,
    compute_microprice_and_fair_value,
    calculate_single_ofi_delta,
    calculate_rolling_ofi,
    calculate_delta_and_cvd,
    compute_all_metrics,
)
from backend.flow_forecast.sweep import simulate_side_sweep, simulate_all_sweeps
from backend.flow_forecast.absorption import detect_resting_walls, detect_absorption
from backend.flow_forecast.forecast import generate_all_forecasts, calculate_confidence_score
from backend.flow_forecast.trade_levels import compute_buy_plan, compute_sell_plan
from backend.flow_forecast.engine import FlowForecastEngine

def make_sample_snapshot(
    ltp: float = 1000.0,
    bid_depth: int = 5,
    ask_depth: int = 5,
    bid_qty_scale: int = 200,
    ask_qty_scale: int = 200,
    timestamp: float = 100.0
) -> DepthSnapshot:
    bids = [PriceLevel(price=round(ltp - 0.05 * (i + 1), 2), quantity=bid_qty_scale * (i + 1)) for i in range(bid_depth)]
    asks = [PriceLevel(price=round(ltp + 0.05 * (i + 1), 2), quantity=ask_qty_scale * (i + 1)) for i in range(ask_depth)]
    return DepthSnapshot(
        instrument_key="NSE_EQ|INE002A01018",
        symbol="RELIANCE",
        timestamp=timestamp,
        ltp=ltp,
        bids=bids,
        asks=asks,
        volume=50000,
        total_buy_qty=sum(b.quantity for b in bids),
        total_sell_qty=sum(a.quantity for a in asks),
    )

class TestMetricsAndCalculations:
    def test_imbalance_balanced_book(self):
        snap = make_sample_snapshot()
        mid = 1000.0
        tob_imb, depth_imb, b_qty, a_qty = compute_book_imbalances(snap.bids, snap.asks, mid)
        assert abs(tob_imb) < 0.001
        assert abs(depth_imb) < 0.001
        assert b_qty > 0 and a_qty > 0

    def test_imbalance_bid_heavy(self):
        snap = make_sample_snapshot(bid_qty_scale=1000, ask_qty_scale=100)
        mid = 1000.0
        tob_imb, depth_imb, b_qty, a_qty = compute_book_imbalances(snap.bids, snap.asks, mid)
        assert tob_imb > 0.5
        assert depth_imb > 0.5

    def test_microprice_and_fair_value(self):
        snap = make_sample_snapshot(ltp=500.0)
        mid = 500.0
        micro, fair = compute_microprice_and_fair_value(snap.bids, snap.asks, 500.0, mid)
        assert 495.0 < micro < 505.0
        assert 495.0 < fair < 505.0

    def test_ofi_single_step_delta(self):
        s1 = make_sample_snapshot(ltp=100.0, timestamp=10.0)
        # Price moved up and bid size increased -> positive OFI
        s2 = make_sample_snapshot(ltp=100.1, timestamp=11.0)
        ofi = calculate_single_ofi_delta(s1, s2)
        assert isinstance(ofi, float)

    def test_aggressor_delta_and_cvd(self):
        now = time.time()
        trades = [
            TradeTick(timestamp=now - 5, price=100.0, quantity=50, side="BUY"),
            TradeTick(timestamp=now - 3, price=100.0, quantity=30, side="BUY"),
            TradeTick(timestamp=now - 1, price=99.95, quantity=20, side="SELL"),
        ]
        delta, cvd = calculate_delta_and_cvd(trades, now, window_sec=10.0)
        assert delta == 60.0  # 50 + 30 - 20
        assert cvd == 60.0

class TestEdgeCases:
    def test_empty_side(self):
        # Empty asks
        snap = DepthSnapshot(
            instrument_key="TEST",
            symbol="TEST",
            timestamp=100.0,
            ltp=100.0,
            bids=[PriceLevel(price=99.95, quantity=100)],
            asks=[],
        )
        tob, depth_imb, _, _ = compute_book_imbalances(snap.bids, snap.asks, 100.0)
        assert tob == 1.0
        assert depth_imb == 1.0

        # Empty bids
        snap2 = DepthSnapshot(
            instrument_key="TEST",
            symbol="TEST",
            timestamp=100.0,
            ltp=100.0,
            bids=[],
            asks=[PriceLevel(price=100.05, quantity=100)],
        )
        tob2, depth_imb2, _, _ = compute_book_imbalances(snap2.bids, snap2.asks, 100.0)
        assert tob2 == -1.0
        assert depth_imb2 == -1.0

    def test_one_level_book(self):
        snap = DepthSnapshot(
            instrument_key="TEST",
            symbol="TEST",
            timestamp=100.0,
            ltp=100.0,
            bids=[PriceLevel(price=99.95, quantity=500)],
            asks=[PriceLevel(price=100.05, quantity=500)],
        )
        metrics = compute_all_metrics(snap, [snap], [])
        assert metrics.spread_abs == 0.10
        assert abs(metrics.tob_imbalance) < 0.01

    def test_crossed_book(self):
        # Best bid > best ask (crossed / disordered book)
        bids = [PriceLevel(price=100.10, quantity=100)]
        asks = [PriceLevel(price=100.00, quantity=100)]
        snap = DepthSnapshot(
            instrument_key="CROSSED",
            symbol="CROSSED",
            timestamp=100.0,
            ltp=100.05,
            bids=bids,
            asks=asks,
        )
        metrics = compute_all_metrics(snap, [snap], [])
        assert metrics.mid_price > 0

    def test_zero_sizes(self):
        snap = DepthSnapshot(
            instrument_key="ZERO",
            symbol="ZERO",
            timestamp=100.0,
            ltp=100.0,
            bids=[PriceLevel(price=99.0, quantity=0)],
            asks=[PriceLevel(price=101.0, quantity=0)],
        )
        metrics = compute_all_metrics(snap, [snap], [])
        assert metrics.tob_imbalance == 0.0

    def test_stale_timestamps(self):
        old_time = time.time() - 30.0  # 30 seconds old
        snap = make_sample_snapshot(timestamp=old_time)
        metrics = compute_all_metrics(snap, [snap], [])
        conf = calculate_confidence_score(metrics, feed_age_sec=30.0)
        # Confidence must be heavily penalized for stale feed
        assert conf < 0.60

class TestSweepSimulation:
    def test_sweep_consuming_levels(self):
        levels = [
            PriceLevel(price=100.05, quantity=100),
            PriceLevel(price=100.10, quantity=200),
            PriceLevel(price=100.15, quantity=300),
        ]
        # Target 250 qty -> fills 100 @ 100.05 + 150 @ 100.10
        sweep = simulate_side_sweep(levels, target_qty=250, side="BUY", base_price=100.0)
        assert sweep.levels_consumed == 2
        assert sweep.book_exhausted is False
        assert 100.05 < sweep.average_fill_price <= 100.10
        assert sweep.post_sweep_price == 100.10

    def test_sweep_exhausting_book(self):
        levels = [PriceLevel(price=100.05, quantity=50)]
        sweep = simulate_side_sweep(levels, target_qty=500, side="BUY", base_price=100.0)
        assert sweep.book_exhausted is True
        assert sweep.levels_consumed == 1

class TestAbsorptionAndWalls:
    def test_resting_wall_detection(self):
        bids = [
            PriceLevel(price=99.95, quantity=50),
            PriceLevel(price=99.90, quantity=50),
            PriceLevel(price=99.85, quantity=3000),  # Heavy wall
        ]
        asks = [PriceLevel(price=100.05, quantity=50)]
        snap = DepthSnapshot(
            instrument_key="WALL",
            symbol="WALL",
            timestamp=time.time(),
            ltp=100.0,
            bids=bids,
            asks=asks,
        )
        walls = detect_resting_walls(snap, [snap])
        assert len(walls) >= 1
        assert walls[0].side == "BID"
        assert walls[0].price == 99.85
        assert walls[0].quantity == 3000

class TestForecastAndTradePlans:
    def test_forecast_bullish_bias(self):
        snap = make_sample_snapshot(bid_qty_scale=1500, ask_qty_scale=50)
        metrics = compute_all_metrics(snap, [snap], [])
        sweeps = simulate_all_sweeps(snap)
        forecasts, conf = generate_all_forecasts(metrics, sweeps, feed_age_sec=0.5)
        assert "30s" in forecasts
        assert forecasts["30s"].p_up > forecasts["30s"].p_down

    def test_trade_level_plans(self):
        snap = make_sample_snapshot()
        walls = [PriceLevel(price=99.80, quantity=2500)]
        sweeps = simulate_all_sweeps(snap)
        buy_plan = compute_buy_plan(snap, [], sweeps.get("BUY", []), confidence=0.8)
        sell_plan = compute_sell_plan(snap, [], sweeps.get("SELL", []), confidence=0.8)
        assert buy_plan.entry_price > 0
        assert buy_plan.stop_loss < buy_plan.entry_price
        assert buy_plan.target_1 > buy_plan.entry_price
        assert sell_plan.stop_loss > sell_plan.entry_price
        assert sell_plan.target_1 < sell_plan.entry_price

class TestDeterministicReplay:
    def test_replay_feed(self):
        engine = FlowForecastEngine()
        # Feed 10 synthetic consecutive ticks simulating institutional accumulation
        for step in range(10):
            ts = 1000.0 + step * 0.5
            snap_dict = {
                "instrument_key": "NSE_EQ|INE002A01018",
                "symbol": "RELIANCE",
                "ltp": 1250.0 + step * 0.1,
                "volume": 10000 + step * 1000,
                "bids": [{"price": 1250.0, "quantity": 1000 + step * 200, "orders": 10}],
                "asks": [{"price": 1250.1, "quantity": 300, "orders": 3}],
            }
            engine.on_ticks([snap_dict], force_compute=True)

        res = engine.get_forecast("NSE_EQ|INE002A01018")
        assert res is not None
        assert res["symbol"] == "RELIANCE"
        assert res["ltp"] > 1250.0
        assert "forecasts" in res
        assert "buy_plan" in res
        assert "sell_plan" in res
