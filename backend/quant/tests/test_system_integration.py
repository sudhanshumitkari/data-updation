import pytest
from fastapi.testclient import TestClient
from backend.server import app
from backend.quant.system import quant_system

client = TestClient(app)

def test_quant_simulate_and_scanner_endpoint():
    # 1. Trigger simulation feed
    res_sim = client.post("/api/quant/simulate_feed")
    assert res_sim.status_code == 200
    assert res_sim.json()["simulated_count"] > 0

    # 2. Check scanner endpoint
    # Run scanner directly on current books
    books = quant_system.data_handler.get_all_order_books()
    ranked = quant_system.scanner.scan(books, quant_system.latest_features)
    quant_system.latest_scanner_results = ranked

    res_scan = client.get("/api/quant/scanner")
    assert res_scan.status_code == 200
    data = res_scan.json()
    assert isinstance(data, list)
    if data:
        assert "symbol" in data[0]
        assert "score" in data[0]
        assert "direction" in data[0]

def test_quant_signals_and_positions_endpoint():
    res_sig = client.get("/api/quant/signals")
    assert res_sig.status_code == 200
    assert isinstance(res_sig.json(), list)

    res_pos = client.get("/api/quant/positions")
    assert res_pos.status_code == 200
    data = res_pos.json()
    assert "positions" in data
    assert "summary" in data

def test_quant_symbol_detail_endpoint():
    res_det = client.get("/api/quant/detail?instrument_key=NSE_EQ|INE002A01018")
    assert res_det.status_code == 200
    data = res_det.json()
    assert "order_book" in data
    assert "features" in data
    assert "tape" in data

def test_quant_mode_and_kill_switch():
    # Set paper mode
    res_mode = client.post("/api/quant/mode", json={"mode": "paper", "confirm_live": False})
    assert res_mode.status_code == 200
    assert res_mode.json()["mode"] == "paper"

    # Set live mode without confirmation -> should fail
    res_live_fail = client.post("/api/quant/mode", json={"mode": "live", "confirm_live": False})
    assert res_live_fail.status_code == 400

    # Set live mode with confirmation
    res_live_ok = client.post("/api/quant/mode", json={"mode": "live", "confirm_live": True})
    assert res_live_ok.status_code == 200
    assert res_live_ok.json()["live_mode_confirmed"] is True

    # Reset back to paper
    client.post("/api/quant/mode", json={"mode": "paper", "confirm_live": False})

    # Kill switch
    res_ks = client.post("/api/quant/kill_switch")
    assert res_ks.status_code == 200
    assert res_ks.json()["summary"]["kill_switch_active"] is True

    # Reset kill switch
    res_rks = client.post("/api/quant/reset_kill_switch")
    assert res_rks.status_code == 200
    assert res_rks.json()["summary"]["kill_switch_active"] is False

def test_quant_backtest_endpoint():
    res_bt = client.post("/api/quant/backtest", json={
        "scenario": "BULL_BREAKOUT",
        "ticks_count": 30
    })
    assert res_bt.status_code == 200
    data = res_bt.json()
    assert "report" in data
    assert "trades" in data
    assert data["report"]["win_rate"] >= 0.0

def test_quant_config_endpoints():
    res_get = client.get("/api/quant/config")
    assert res_get.status_code == 200
    cfg = res_get.json()
    assert "scanner" in cfg
    assert "signal_engine" in cfg

    # Update config
    res_post = client.post("/api/quant/config", json={
        "signal_engine": {"min_confidence": 62.0}
    })
    assert res_post.status_code == 200
    assert res_post.json()["signal_engine"]["min_confidence"] == 62.0
