import pytest
import time
from backend.quant.models import OrderBook, OrderBookLevel, TapeTrade
from backend.quant.data_handler import DataHandler
from backend.quant.feature_engine import FeatureEngine

def test_data_handler_basic_and_stale():
    dh = DataHandler(stale_timeout_sec=5.0, depth_levels=10)
    now = 1700000000.0
    book = dh.process_tick(
        instrument_key="NSE_EQ|INE002A01018",
        symbol="RELIANCE",
        ltp=2500.0,
        volume=10000,
        bid_price=2499.5,
        ask_price=2500.5,
        bid_qty=500,
        ask_qty=400,
        timestamp=now
    )

    assert book.symbol == "RELIANCE"
    assert book.ltp == 2500.0
    assert len(book.bids) == 10
    assert len(book.asks) == 10
    assert not dh.is_stale("NSE_EQ|INE002A01018", current_time=now + 2.0)
    assert dh.is_stale("NSE_EQ|INE002A01018", current_time=now + 10.0)

def test_data_handler_tape_inference():
    dh = DataHandler()
    t0 = 1700000000.0

    # Initial tick
    dh.process_tick("KEY1", "SYM1", ltp=100.0, volume=1000, bid_price=99.9, ask_price=100.1, bid_qty=50, ask_qty=50, timestamp=t0)
    # Uptick with volume increase -> Buy trade
    dh.process_tick("KEY1", "SYM1", ltp=100.2, volume=1200, bid_price=100.1, ask_price=100.3, bid_qty=60, ask_qty=40, timestamp=t0 + 1.0)

    tape = dh.get_tape("KEY1")
    assert len(tape) == 1
    assert tape[0].price == 100.2
    assert tape[0].quantity == 200
    assert tape[0].side == "BUY"

def test_feature_engine_calculations():
    fe = FeatureEngine(rolling_obi_seconds=10, wall_threshold_multiple=3.0)
    now = 1700000000.0

    # Create explicit 5 bids and 5 asks
    bids = [
        OrderBookLevel(price=100.0, quantity=500),
        OrderBookLevel(price=99.9, quantity=400),
        OrderBookLevel(price=99.8, quantity=300),
        OrderBookLevel(price=99.7, quantity=200),
        OrderBookLevel(price=99.6, quantity=100),
    ]
    asks = [
        OrderBookLevel(price=100.2, quantity=200),
        OrderBookLevel(price=100.3, quantity=150),
        OrderBookLevel(price=100.4, quantity=100),
        OrderBookLevel(price=100.5, quantity=50),
        OrderBookLevel(price=100.6, quantity=50),
    ]

    book = OrderBook(
        instrument_key="KEY_TEST",
        symbol="TEST",
        timestamp=now,
        bids=bids,
        asks=asks,
        ltp=100.1,
        volume=50000
    )

    tape = [
        TapeTrade(price=100.2, quantity=300, timestamp=now - 5, side="BUY"),
        TapeTrade(price=100.0, quantity=100, timestamp=now - 2, side="SELL"),
    ]

    features = fe.calculate_features(book, recent_tape=tape, now=now)

    # Spread: 100.2 - 100.0 = 0.20
    assert pytest.approx(features.spread, 0.01) == 0.20
    # Mid: (100.0 + 100.2) / 2 = 100.10
    assert pytest.approx(features.mid_price, 0.01) == 100.10
    # Microprice: (ask_q * bid_p + bid_q * ask_p) / (bid_q + ask_q)
    # (200 * 100.0 + 500 * 100.2) / 700 = (20000 + 50100) / 700 = 70100 / 700 = 100.1428
    assert pytest.approx(features.microprice, 0.01) == 100.14

    # Total bid vol top 5 = 1500, ask vol top 5 = 550
    # OBI top 5 = (1500 - 550) / 2050 = 950 / 2050 = ~0.4634
    assert features.obi_top5 > 0.40

    # Tape aggressive ratio: buy=300, sell=100 -> (300 - 100) / 400 = 0.50
    assert pytest.approx(features.tape_aggressive_ratio, 0.01) == 0.50

def test_wall_and_spoof_detection():
    fe = FeatureEngine(wall_threshold_multiple=2.5, wall_persistence_sec=2.0, spoof_cancel_distance_pct=0.5)
    t0 = 1700000000.0

    # Setup normal levels with one massive bid wall
    bids = [
        OrderBookLevel(price=99.9, quantity=100),
        OrderBookLevel(price=99.8, quantity=100),
        OrderBookLevel(price=99.7, quantity=1000),  # Wall: avg is ~300, 1000 > 2.5 * 300
    ]
    asks = [
        OrderBookLevel(price=100.1, quantity=100),
        OrderBookLevel(price=100.2, quantity=100),
    ]

    book1 = OrderBook("SPOOF_KEY", "SPOOF", timestamp=t0, bids=bids, asks=asks, ltp=100.0, volume=1000)
    feat1 = fe.calculate_features(book1, now=t0)
    assert len(feat1.resting_walls) >= 1
    assert feat1.resting_walls[0].side == "BID"
    assert feat1.resting_walls[0].price == 99.7

    # Advance time 3 seconds with wall still present
    book2 = OrderBook("SPOOF_KEY", "SPOOF", timestamp=t0 + 3.0, bids=bids, asks=asks, ltp=99.8, volume=1000)
    feat2 = fe.calculate_features(book2, now=t0 + 3.0)
    assert feat2.resting_walls[0].persisted_seconds >= 3.0

    # Suddenly remove the wall when price is at 99.75 (distance 0.05 / 99.75 = 0.05% <= 0.5%)
    bids_without_wall = [
        OrderBookLevel(price=99.9, quantity=100),
        OrderBookLevel(price=99.8, quantity=100),
        OrderBookLevel(price=99.7, quantity=50),
    ]
    book3 = OrderBook("SPOOF_KEY", "SPOOF", timestamp=t0 + 3.5, bids=bids_without_wall, asks=asks, ltp=99.75, volume=1000)
    feat3 = fe.calculate_features(book3, now=t0 + 3.5)
    assert feat3.spoof_detected is True
