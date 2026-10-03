import pytest
import time
from backend.quant.models import OrderBook, OrderBookLevel, OrderBookFeatures, ScannerResult, TradeSignal
from backend.quant.scanner import Scanner
from backend.quant.signal_engine import SignalEngine
from backend.quant.risk_manager import RiskManager

def create_mock_data(symbol="INFY", key="KEY_INFY", ltp=1500.0, obi=0.35, vwap=1498.0, rvol=1.8, spread_pct=0.08):
    bids = [OrderBookLevel(price=ltp - 0.05 * (i + 1), quantity=500 + i * 50) for i in range(10)]
    asks = [OrderBookLevel(price=ltp + 0.05 * (i + 1), quantity=200 + i * 20) for i in range(10)]
    book = OrderBook(
        instrument_key=key,
        symbol=symbol,
        timestamp=time.time(),
        bids=bids,
        asks=asks,
        ltp=ltp,
        volume=100000,
    )
    feat = OrderBookFeatures(
        instrument_key=key,
        symbol=symbol,
        timestamp=time.time(),
        mid_price=ltp,
        microprice=ltp + 0.04,
        spread=0.10,
        spread_pct=spread_pct,
        obi_top5=obi,
        obi_top10=obi,
        obi_rolling=obi,
        rvol=rvol,
        vwap=vwap,
        atr_1m=3.0,
        atr_5m=5.0,
        momentum_pct=0.45,
        tape_buy_vol=5000,
        tape_sell_vol=1000,
        tape_aggressive_ratio=0.66,
        resting_walls=[],
        spoof_detected=False
    )
    return book, feat

def test_scanner_filters_and_ranking():
    scanner = Scanner()
    book1, feat1 = create_mock_data("STRONG_BULL", "KEY_BULL", 1000.0, obi=0.40, rvol=2.0)
    book2, feat2 = create_mock_data("WEAK_STOCK", "KEY_WEAK", 500.0, obi=0.02, rvol=0.50)  # Fails min_rvol filter

    books = {"KEY_BULL": book1, "KEY_WEAK": book2}
    features = {"KEY_BULL": feat1, "KEY_WEAK": feat2}

    results = scanner.scan(books, features)
    assert len(results) == 1
    assert results[0].symbol == "STRONG_BULL"
    assert results[0].direction == "BULLISH"
    assert results[0].score > 60.0

def test_signal_engine_buy_generation_and_targets():
    sig_engine = SignalEngine()
    risk_mgr = RiskManager()
    book, feat = create_mock_data("TCS", "KEY_TCS", 3500.0, obi=0.30, vwap=3495.0, rvol=1.5)

    scanner = Scanner()
    results = scanner.scan({"KEY_TCS": book}, {"KEY_TCS": feat})
    assert len(results) == 1

    signals = sig_engine.evaluate_candidates(results, {"KEY_TCS": book}, {"KEY_TCS": feat}, risk_manager=risk_mgr)
    assert len(signals) == 1
    sig = signals[0]
    assert sig.symbol == "TCS"
    assert sig.side == "BUY"
    assert sig.entry_price > 0
    assert sig.target_1 > sig.entry_price
    assert sig.target_2 > sig.target_1
    assert sig.stop_loss < sig.entry_price
    assert sig.suggested_qty > 0

def test_signal_engine_exit_trailing_stop():
    sig_engine = SignalEngine()
    book, feat = create_mock_data("HDFCBANK", "KEY_HDFC", 1600.0, obi=0.30, vwap=1595.0)

    scanner = Scanner()
    results = scanner.scan({"KEY_HDFC": book}, {"KEY_HDFC": feat})
    signals = sig_engine.evaluate_candidates(results, {"KEY_HDFC": book}, {"KEY_HDFC": feat})
    assert len(signals) == 1
    sig = signals[0]

    # Price moves up to Target 1
    book.ltp = sig.target_1 + 0.50
    updated = sig_engine.update_exits_and_lifecycle({"KEY_HDFC": book}, {"KEY_HDFC": feat})
    assert sig.target_1_hit is True
    assert sig.status == "TARGET1_HIT"
    assert sig.trailing_stop is not None
    assert sig.trailing_stop >= sig.entry_price

def test_risk_manager_position_sizing_and_limits():
    rm = RiskManager()
    rm.capital = 1000000.0
    rm.risk_per_trade_pct = 1.0  # ₹10,000 risk

    entry = 500.0
    stop = 480.0  # ₹20 risk per share
    qty = rm.calculate_position_size(entry, stop)
    # 10,000 / 20 = 500 shares
    assert qty == 500

    # Test kill switch
    rm.trigger_kill_switch({})
    assert rm.kill_switch_active is True
    can_trade, reason = rm.can_open_trade("ANY")
    assert can_trade is False
    assert "Kill switch" in reason
