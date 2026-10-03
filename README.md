# Real-Time Stock Order Book Analysis & Trade Signal System

A quantitative algorithmic trading engine and institutional microstructure analysis terminal built with **Python 3.11/3.12 (FastAPI + Asyncio)**, **C++ native processing engine**, and **React 19 + TypeScript**.

Designed for **NSE Equities (09:15 - 15:30 IST)** with sub-second latency, multi-factor scanning, continuous Level 2 depth feature extraction, order book imbalance (OBI) tracking, whale wall & spoof detection, risk-controlled signal generation, trailing stops, backtesting, and paper/live trading modes.

---

## Architecture Overview

```
                                      +-------------------------------+
                                      |   Broker WebSocket (Upstox)   |
                                      |   Level 2 Depth Feed (Protobuf)
                                      +---------------+---------------+
                                                      |
                                                      v
                                        +---------------------------+
                                        |    C++ Engine Bridge      |
                                        | (market_engine.dll / tick)|
                                        +-------------+-------------+
                                                      |
+-----------------------------------------------------+-----------------------------------------------------+
|                                          QUANT ENGINE BACKEND                                             |
|                                                                                                           |
|  +-----------------------+     +--------------------------+     +---------------------------------------+ |
|  |     Data Handler      | --> |      Feature Engine      | --> |                Scanner                | |
|  | - 10-Level Order Book |     | - Spread & Microprice    |     | - Hard Filters (Turnover, RVOL, depth)| |
|  | - Reconstructed Tape  |     | - Top 5/10 OBI & Rolling |     | - Multi-factor 0-100 Scoring          | |
|  | - Stale Watchdog      |     | - RVOL, VWAP, 1m/5m ATR  |     | - Refreshes every 1.5s                | |
|  +-----------------------+     | - Tape Flow Skew         |     +-------------------+-------------------+ |
|                                | - Wall & Spoof Detector  |                         |                     |
|                                +--------------------------+                         v                     |
|                                                                         +-------------------------------+ |
|  +-----------------------+     +--------------------------+             |         Signal Engine         | |
|  |      Backtester       |     |       Risk Manager       | <---------- | - Rule Alignment (OBI, VWAP)  | |
|  | - Tick Depth Replay   |     | - Position Sizing (Risk%)|             | - Targets 1 & 2 + Stop Loss   | |
|  | - Slippage & Fees     |     | - Max Daily Loss Limit   |             | - Trailing Stop after Target 1| |
|  | - Win Rate, R, Max DD |     | - Mode (Signal/Paper/Live|             | - Time & Reversal Exits       | |
|  +-----------------------+     | - Kill Switch            |             +---------------+---------------+ |
|                                +--------------------------+                             |                 |
|                                              |                                          |                 |
|                                              v                                          v                 |
|                                +----------------------------------------------------------------+         |
|                                |                 SQLite Database Logging                        |         |
|                                | (signals, feature_snapshots, trades, order_book_recordings)    |         |
|                                +----------------------------------------------------------------+         |
+-----------------------------------------------------+-----------------------------------------------------+
                                                      |
                                                      v (WebSocket JSON + REST APIs)
+-----------------------------------------------------------------------------------------------------------+
|                                           REACT FRONTEND TERMINAL                                         |
|                                                                                                           |
|  [Mode Switcher: Signal | Paper | Live]   [Kill Switch]   [Tune Config]   [Simulate Depth Feed]           |
|                                                                                                           |
|  +------------------------------------------------------+  +--------------------------------------------+ |
|  | Left: Ranked Scanner & Active Signals                |  | Right: Selected Stock Detail Panel         | |
|  | - Top-N Scored Table with OBI, RVOL, Spread, Tape    |  | - Live 10-level Bid vs Ask Depth Ladder    | |
|  | - Signal Cards: Entry, SL, T1, T2, Trailing Stop, PnL|  | - Visual Imbalance Needle Gauge (-100..100)| |
|  | - Open Positions & Realized Daily P&L Tracker        |  | - Microprice vs Mid Price vs VWAP          | |
|  | - Interactive Backtest Runner (Scenarios & Metrics)  |  | - Detected Large Resting Walls & Spoofs    | |
|  +------------------------------------------------------+  | - Recent Real-Time Trade Tape Stream       | |
|                                                            +--------------------------------------------+ |
+-----------------------------------------------------------------------------------------------------------+
```

---

## Key Modules & Features

### 1. Data Handler (`backend/quant/data_handler.py`)
- Maintains in-memory top 10 bid & ask price/quantity/order levels.
- Reconstructs trade tape stream from tick volume delta and price changes using the tick rule.
- Auto-detects stale market data using configurable timeouts (`stale_timeout_sec: 15.0`).
- Timestamps every update with sub-second resolution.

### 2. Feature Engine (`backend/quant/feature_engine.py`)
- **Spread & Spread %**: Absolute spread and percentage of mid price.
- **Microprice**: Volume-weighted top-level price $(q_{ask} \cdot p_{bid} + q_{bid} \cdot p_{ask}) / (q_{bid} + q_{ask})$.
- **Order Book Imbalance (OBI)**: Over top 5 levels and top 10 levels, plus a rolling time-weighted average over the last $N$ seconds ($30\text{s}$).
- **Relative Volume (RVOL)**: Today's cumulative traded volume compared to time-of-day expected intraday volume profile.
- **VWAP & ATR**: Volume-weighted average price plus 1-minute and 5-minute rolling Average True Range from minute bars.
- **Tape Aggressive Flow**: Net aggressive buying vs selling volume ratio over rolling 60-second windows.
- **Wall & Spoof Radar**: Detects resting walls ($>3\times$ average depth) and tracks persistence. Flags spoofing if large wall is canceled without fills when price approaches within $0.15\%$.

### 3. Scanner (`backend/quant/scanner.py`)
- **Hard Filters**:
  - Minimum traded value: $\ge ₹25$ Lakhs
  - Maximum spread %: $\le 0.40\%$
  - Minimum RVOL: $\ge 0.70$
  - Minimum top-10 depth quantity: $\ge 300$ shares
- **Multi-Factor Scoring (0-100)**:
  - OBI weight: 30%
  - RVOL weight: 25%
  - Tape flow weight: 20%
  - Microprice deviation weight: 15%
  - Short-term momentum weight: 10%
- Refreshes ranked top-$N$ candidate list every $1.5$ seconds.

### 4. Signal Engine (`backend/quant/signal_engine.py`)
- **Signal Triggers**: Evaluates directional alignment:
  - **BUY**: Persistent positive OBI ($> +0.18$), trading at or above VWAP, positive tape flow, and no opposing sell walls within $0.30\%$ buffer.
  - **SELL**: Persistent negative OBI ($< -0.18$), trading at or below VWAP, negative tape flow, and no opposing buy walls within $0.30\%$ buffer.
- **Outputs**: Symbol, side, entry price, stop loss, target 1, target 2, risk-reward ratio ($\ge 1.5$), suggested quantity, confidence score, reason list, and expiry time.
- **Dynamic Exit Logic**:
  - Stop loss hit $\rightarrow$ close with loss.
  - Target 1 hit $\rightarrow$ secure break-even and activate trailing stop ($0.5 \times \text{ATR}$).
  - Target 2 hit $\rightarrow$ close full trade.
  - Signal reversal or time-based expiry $\rightarrow$ close position.

### 5. Risk Manager (`backend/quant/risk_manager.py`)
- **Position Sizing**: Computes position shares dynamically based on account capital and risk-per-trade % (default $1\%$).
- **Risk Limits**: Enforces max daily loss (e.g. ₹30,000), max concurrent open positions (default 5), and max trades per symbol.
- **Execution Modes**:
  - `Signal only`: signals generated and displayed, no simulated or real executions.
  - `Paper trading` (default): simulated fills with realistic slippage (2.5 bps) and transaction fees (3.0 bps).
  - `Live mode`: protected by confirmation toggle and kill switch. Disabled by default.
- **Kill Switch**: Immediate one-click emergency kill switch that liquidates open positions and halts new trades.

### 6. Backtester & Replay (`backend/quant/backtester.py`)
- Replays recorded raw order book snapshots or synthetic microstructure scenarios (`BULL_BREAKOUT`, `BEAR_DUMP`, `MEAN_REVERT`).
- Generates institutional performance report:
  - Total trades, winning trades, losing trades
  - Win rate (%)
  - Profit factor
  - Average R multiple
  - Total realized P&L
  - Max drawdown (%)
  - Per-strategy metrics and chronological execution logs.

---

## Configuration (`backend/config/quant_config.yaml`)

All parameters are externalized in `backend/config/quant_config.yaml` and can also be adjusted dynamically from the UI **Tune Config** modal:

```yaml
market:
  exchange: "NSE"
  trading_hours:
    start: "09:15"
    end: "15:30"
    timezone: "Asia/Kolkata"

data_handler:
  depth_levels: 10
  tape_maxlen: 500
  stale_timeout_sec: 15.0

feature_engine:
  rolling_obi_seconds: 30
  atr_1m_period: 14
  atr_5m_period: 14
  wall_threshold_multiple: 3.0
  wall_persistence_sec: 5.0
  spoof_cancel_distance_pct: 0.15

scanner:
  refresh_interval_sec: 1.5
  top_n: 20
  hard_filters:
    min_traded_value_lakhs: 25.0
    max_spread_pct: 0.40
    min_rvol: 0.70
    min_depth_qty: 300
  weights:
    obi: 0.30
    rvol: 0.25
    tape_ratio: 0.20
    microprice_spread: 0.15
    momentum: 0.10

signal_engine:
  min_confidence: 60.0
  obi_threshold: 0.18
  min_rr_ratio: 1.5
  atr_target_multiplier_1: 1.0
  atr_target_multiplier_2: 2.0
  atr_stop_multiplier: 1.0
  signal_expiry_seconds: 300
  wall_buffer_pct: 0.30
  trailing_stop_atr: 0.50

risk_manager:
  initial_capital: 1000000.0
  risk_per_trade_pct: 1.0
  max_daily_loss: 30000.0
  max_open_positions: 5
  max_trades_per_symbol: 3
  default_mode: "paper"
  live_mode_enabled: false
  slippage_bps: 2.5
  fee_rate_bps: 3.0

database:
  db_path: "backend/data/quant_system.db"
  record_order_books: true
  retention_days: 30
```

---

## Quick Start & Run Instructions

### 1. Requirements
- Python 3.11+
- Node.js 20+

### 2. Configure Broker Token (Optional)
Put your Upstox access token in `.env` in the root folder:
```env
UPSTOX_ACCESS_TOKEN=your_token_here
```
*(If no token is supplied, the system defaults to paper mode and you can click **Simulate Feed** or run the Backtester with full synthetic depth.)*

### 3. Launch the Application
Run:
```powershell
.\start.bat
```
Or start manually:
```powershell
# Terminal 1 - Backend
python backend/server.py

# Terminal 2 - Frontend
cd frontend
npm run dev
```

Open your browser at **http://127.0.0.1:8000** (or **http://localhost:5173** for Vite dev server).
Navigate to the **Signals** tab in the top navigation bar.

---

## Running Unit & Integration Tests

The test suite covers feature calculation formulas (spread, microprice, top 5/10 OBI, tape flow, walls, spoofing), scanner filters, signal generation, trailing stop transitions, risk sizing, backtest execution, and FastAPI integration endpoints.

Run all tests from the repository root:
```powershell
python -m pytest backend/quant/tests
```

Expected output:
```
============================= test session starts =============================
collected 16 items

backend\quant\tests\test_backtester.py ..                                [ 12%]
backend\quant\tests\test_features.py ....                                [ 37%]
backend\quant\tests\test_scanner_signals.py ....                         [ 62%]
backend\quant\tests\test_system_integration.py ......                    [100%]

======================= 16 passed, 2 warnings in 3.28s ========================
```

---

## Important Regulatory & Risk Disclaimer

> **DISCLAIMER**:
> This software is provided for educational, research, and technical evaluation purposes only. No trading strategy, quantitative model, or algorithmic signal generated by this system guarantees future profits. Trading equities, derivatives, and volatile financial instruments carries substantial risk of loss. Always trade responsibly and thoroughly backtest strategies before using real capital. The system defaults to Paper Trading mode until explicitly enabled by the user.
