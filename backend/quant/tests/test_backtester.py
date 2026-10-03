import pytest
from backend.quant.backtester import Backtester

def test_synthetic_depth_scenario_generation():
    snaps = Backtester.generate_synthetic_depth_scenario(
        instrument_key="TEST_KEY",
        symbol="INFY",
        scenario="BULL_BREAKOUT",
        ticks_count=30
    )
    assert len(snaps) == 30
    assert snaps[0]["symbol"] == "INFY"
    assert snaps[-1]["ltp"] > snaps[0]["ltp"]
    assert len(snaps[0]["bids"]) == 10
    assert len(snaps[0]["asks"]) == 10

def test_backtester_execution_and_metrics():
    bt = Backtester(initial_capital=1000000.0, slippage_bps=1.0, fee_rate_bps=2.0)
    # Generate 60 ticks of a strong bullish trend
    snaps = Backtester.generate_synthetic_depth_scenario(
        instrument_key="KEY_RELIANCE",
        symbol="RELIANCE",
        scenario="BULL_BREAKOUT",
        ticks_count=60
    )

    report, trades = bt.run_on_order_books(snaps, strategy_name="OBI_VWAP_DEPTH")
    assert report.total_trades >= 1
    assert "OBI_VWAP_DEPTH" in report.per_strategy
    assert report.profit_factor >= 0.0
    assert isinstance(report.win_rate, float)
    assert len(trades) >= 1
    assert trades[0]["symbol"] == "RELIANCE"
