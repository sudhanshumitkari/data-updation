"""
Isolated Flow Forecast Processing Engine:
- Ingests ticks read-only into per-symbol ring buffers.
- Computes metrics, sweeps, absorption, forecasts, and trade levels with throttling.
- Runs completely isolated with zero exceptions leaking to the main app.
"""

import time
import logging
import threading
from typing import Dict, List, Optional, Any
from .config import (
    DEFAULT_SNAPSHOT_BUFFER_SIZE,
    DEFAULT_TRADE_BUFFER_SIZE,
    MAX_UPDATES_PER_SEC,
    DEFAULT_TICK_SIZE,
)
from .models import (
    DepthSnapshot,
    TradeTick,
    PriceLevel,
    FlowForecastResult,
)
from .ring_buffer import RingBuffer
from .metrics import compute_all_metrics
from .sweep import simulate_all_sweeps
from .absorption import detect_resting_walls, detect_absorption
from .forecast import generate_all_forecasts
from .trade_levels import compute_buy_plan, compute_sell_plan
from .logger import accuracy_logger

logger = logging.getLogger("flow_forecast_engine")

class FlowForecastEngine:
    def __init__(self):
        self._lock = threading.RLock()
        self._snapshot_buffers: Dict[str, RingBuffer[DepthSnapshot]] = {}
        self._trade_buffers: Dict[str, RingBuffer[TradeTick]] = {}
        self._last_compute_ts: Dict[str, float] = {}
        self._cached_results: Dict[str, FlowForecastResult] = {}
        self._min_compute_interval = 1.0 / max(1.0, MAX_UPDATES_PER_SEC)
        self._last_eval_check = time.time()

    def on_ticks(self, snapshots: List[dict], force_compute: bool = False) -> None:
        """
        Read-only observer callback receiving tick batches from UpstoxStreamer.
        Must never throw or interfere with existing operations.
        """
        try:
            now = time.time()
            ltp_map = {}

            for snap in snapshots:
                key = snap.get("instrument_key")
                sym = snap.get("symbol", "")
                ltp = float(snap.get("ltp") or 0.0)
                if not key or ltp <= 0:
                    continue

                ltp_map[sym] = ltp

                # Parse bids and asks
                bids: List[PriceLevel] = []
                for b in snap.get("bids", []):
                    p = float(b.get("price") or 0.0)
                    q = int(b.get("quantity") or 0)
                    o = int(b.get("orders") or 1)
                    if p > 0 and q > 0:
                        bids.append(PriceLevel(price=p, quantity=q, orders=o))

                asks: List[PriceLevel] = []
                for a in snap.get("asks", []):
                    p = float(a.get("price") or 0.0)
                    q = int(a.get("quantity") or 0)
                    o = int(a.get("orders") or 1)
                    if p > 0 and q > 0:
                        asks.append(PriceLevel(price=p, quantity=q, orders=o))

                depth_snap = DepthSnapshot(
                    instrument_key=key,
                    symbol=sym,
                    timestamp=now,
                    ltp=ltp,
                    bids=bids,
                    asks=asks,
                    volume=int(snap.get("volume") or 0),
                    total_buy_qty=int(snap.get("total_buy_qty") or 0),
                    total_sell_qty=int(snap.get("total_sell_qty") or 0),
                )

                # Append to per-symbol ring buffer
                with self._lock:
                    if key not in self._snapshot_buffers:
                        self._snapshot_buffers[key] = RingBuffer[DepthSnapshot](DEFAULT_SNAPSHOT_BUFFER_SIZE)
                        self._trade_buffers[key] = RingBuffer[TradeTick](DEFAULT_TRADE_BUFFER_SIZE)
                    snap_buf = self._snapshot_buffers[key]
                    trade_buf = self._trade_buffers[key]

                # Infer trade tick if volume incremented
                prev = snap_buf.get_latest()
                if prev and depth_snap.volume > prev.volume:
                    delta_vol = depth_snap.volume - prev.volume
                    best_bid = bids[0].price if bids else ltp
                    best_ask = asks[0].price if asks else ltp
                    side = "BUY" if ltp >= best_ask else ("SELL" if ltp <= best_bid else "BUY")
                    trade_buf.append(TradeTick(timestamp=now, price=ltp, quantity=delta_vol, side=side))

                snap_buf.append(depth_snap)

                # Check throttle rate
                last_t = self._last_compute_ts.get(key, 0.0)
                if force_compute or (now - last_t) >= self._min_compute_interval:
                    self._last_compute_ts[key] = now
                    # Perform calculation
                    res = self._compute_single_symbol(key, depth_snap, snap_buf.to_list(), trade_buf.to_list())
                    if res:
                        with self._lock:
                            self._cached_results[key] = res
                            # Log for accuracy evaluation periodically
                            if (now - last_t) > 3.0:
                                accuracy_logger.record_forecast(res)

            # Periodically evaluate realized accuracy outcomes
            if (now - self._last_eval_check) >= 4.0:
                self._last_eval_check = now
                accuracy_logger.evaluate_pending(ltp_map)

        except Exception as e:
            logger.warning(f"Error in FlowForecastEngine observer: {e}")

    def _compute_single_symbol(
        self,
        instrument_key: str,
        curr_snap: DepthSnapshot,
        snapshot_history: List[DepthSnapshot],
        trade_history: List[TradeTick]
    ) -> Optional[FlowForecastResult]:
        """Runs the complete suite of computations for one symbol within the performance budget (< 5ms)."""
        try:
            now = curr_snap.timestamp
            feed_age = max(0.0, time.time() - now)

            # 1. Metrics
            metrics = compute_all_metrics(curr_snap, snapshot_history, trade_history, DEFAULT_TICK_SIZE)

            # 2. Sweeps
            sweeps = simulate_all_sweeps(curr_snap, avg_trade_size=150, tick_size=DEFAULT_TICK_SIZE)

            # 3. Walls & Absorption
            walls = detect_resting_walls(curr_snap, snapshot_history)
            absorptions = detect_absorption(trade_history, curr_snap)

            # 4. Multi-horizon Forecasts & Confidence
            forecasts, confidence = generate_all_forecasts(metrics, sweeps, feed_age, DEFAULT_TICK_SIZE)

            # 5. Dual Direction Trade Plans
            buy_plan = compute_buy_plan(curr_snap, walls, sweeps.get("BUY", []), confidence, DEFAULT_TICK_SIZE)
            sell_plan = compute_sell_plan(curr_snap, walls, sweeps.get("SELL", []), confidence, DEFAULT_TICK_SIZE)

            total_depth = metrics.total_bid_depth_qty + metrics.total_ask_depth_qty
            is_thin = total_depth < 400
            is_stale = feed_age > 10.0

            return FlowForecastResult(
                instrument_key=instrument_key,
                symbol=curr_snap.symbol,
                timestamp=now,
                ltp=curr_snap.ltp,
                metrics=metrics,
                sweeps=sweeps,
                walls=walls,
                absorptions=absorptions,
                forecasts=forecasts,
                buy_plan=buy_plan,
                sell_plan=sell_plan,
                confidence=confidence,
                is_stale=is_stale,
                is_thin_book=is_thin,
            )
        except Exception as err:
            logger.warning(f"Error evaluating forecast for {instrument_key}: {err}")
            return None

    def get_forecast(self, instrument_key_or_symbol: str) -> Optional[Dict[str, Any]]:
        """Returns the latest cached forecast result for a symbol as a JSON-serializable dict."""
        with self._lock:
            # Match by instrument_key or symbol
            res = self._cached_results.get(instrument_key_or_symbol)
            if not res:
                for k, v in self._cached_results.items():
                    if v.symbol.upper() == instrument_key_or_symbol.upper():
                        res = v
                        break
            return res.to_dict() if res else None

    def get_available_symbols(self) -> List[Dict[str, Any]]:
        """Returns list of active symbols with basic status."""
        with self._lock:
            return [
                {
                    "instrument_key": k,
                    "symbol": v.symbol,
                    "ltp": v.ltp,
                    "direction_30s": v.forecasts.get("30s", {}).direction if hasattr(v.forecasts.get("30s"), "direction") else "FLAT",
                    "confidence": v.confidence
                }
                for k, v in self._cached_results.items()
            ]

flow_forecast_engine = FlowForecastEngine()
