# Upstox Real-Time Market Data Streamer

A high-performance market streaming platform designed to fetch, process, and display continuous real-time market data for all 831 instruments in `INSTRUMENTS.csv` from the **authentic Upstox WebSocket Feed** using **C++**, **Python**, **TypeScript**, **JavaScript**, **CSS**, and **React.js**.

---

## Features

- **100% Authentic Upstox Live Data**: No dummy values, no simulations. Data streams directly from Upstox v3 Market Data WebSocket (`MarketDataStreamerV3`).
- **All 831 Instruments in One Continuous View**: Zero pagination, no "Next/Prev" page switching. All 831 stocks are displayed in one continuous scrollable list with sticky headers.
- **C++ Native Processing Engine (`market_engine.dll`)**: Sub-microsecond tick processing, day high/low, % change, and volume calculation.
- **Dynamic Price Flash Animations**: Green on uptick, red on downtick.
- **Complete Columns**:
  1. Symbol & Exchange (`NSE`)
  2. Instrument Key (`NSE_EQ|...`)
  3. LTP (₹)
  4. Change (₹)
  5. % Change
  6. Open (₹)
  7. High (₹)
  8. Low (₹)
  9. Close (₹)
  10. Volume
  11. Bid / Ask Depth
  12. Last Update Time

---

## Quick Start

### 1. Configure Your Upstox Access Token
You can provide your token in one of two ways:
- **Option A**: Directly in the web interface top bar and click **Connect Live**.
- **Option B**: Put it in `.env` in the root directory:
  ```env
  UPSTOX_ACCESS_TOKEN=your_upstox_access_token_here
  ```

### 2. Launch
Double-click `start.bat` or run:
```powershell
.\start.bat
```
This starts the backend server and opens **http://127.0.0.1:8000** in your browser.
