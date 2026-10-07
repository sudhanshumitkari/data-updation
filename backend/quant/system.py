import time
import asyncio
import logging
from typing import Dict, List, Optional, Any, Callable
from .models import OrderBook, OrderBookFeatures, ScannerResult, TradeSignal, Position, PerformanceReport
from .config_loader import config
from .data_handler import data_handler
from .feature_engine import feature_engine
from .scanner import scanner
from .signal_engine import signal_engine
from .risk_manager import risk_manager
from .backtester import backtester
from .database import db

logger = logging.getLogger("quant_system")

class QuantSystem:
    def __init__(self):
        self.data_handler = data_handler
        self.feature_engine = feature_engine
        self.scanner = scanner
        self.signal_engine = signal_engine
        self.risk_manager = risk_manager
        self.backtester = backtester
        self.db = db
        self.config = config

        self._running = False
        self._loop_task: Optional[asyncio.Task] = None
        self._listeners: List[Callable[[Dict[str, Any]], Any]] = []

        # Cache of latest computed features
        self.latest_features: Dict[str, OrderBookFeatures] = {}
        self.latest_scanner_results: List[ScannerResult] = []

    def add_broadcast_listener(self, listener: Callable[[Dict[str, Any]], Any]):
        self._listeners.append(listener)

    def on_tick_batch(self, snapshots: List[Dict[str, Any]]):
        """
        Receives real-time snapshots from Upstox streamer or C++ engine.
        Updates data_handler and re-calculates features.
        """
        now = time.time()
        for snap in snapshots:
            key = snap.get("instrument_key")
            symbol = snap.get("symbol", key)
            ltp = float(snap.get("ltp", 0.0))
            vol = int(snap.get("volume", 0))

            if ltp <= 0:
                continue

            book = self.data_handler.process_tick(
                instrument_key=key,
                symbol=symbol,
                ltp=ltp,
                volume=vol,
                bids=snap.get("bids") or snap.get("depth", []),
                asks=snap.get("asks") or snap.get("depth", []),
                bid_price=float(snap.get("bid_price", 0.0)),
                ask_price=float(snap.get("ask_price", 0.0)),
                bid_qty=int(snap.get("bid_qty", 0)),
                ask_qty=int(snap.get("ask_qty", 0)),
                total_buy_qty=int(snap.get("total_buy_qty", 0)),
                total_sell_qty=int(snap.get("total_sell_qty", 0)),
                timestamp=now,
            )

            # Record raw order book if enabled
            if self.config.get("database", {}).get("record_order_books", True):
                # Sample 1 out of 20 ticks to avoid overwhelming disk
                if book.volume % 20 == 0:
                    self.db.record_order_book(book)

            # Compute features
            tape = self.data_handler.get_tape(key)
            feat = self.feature_engine.calculate_features(book, recent_tape=tape, now=now)
            self.latest_features[key] = feat

    async def start(self):
        if self._running:
            return
        self._running = True
        logger.info("Starting Quant Analysis and Signal Engine background loop...")
        self._loop_task = asyncio.create_task(self._engine_loop())

    async def stop(self):
        self._running = False
        if self._loop_task:
            self._loop_task.cancel()
            try:
                await self._loop_task
            except asyncio.CancelledError:
                pass
        logger.info("Quant Analysis Engine stopped.")

    async def _engine_loop(self):
        refresh_sec = float(self.config.get("scanner", {}).get("refresh_interval_sec", 1.5))
        while self._running:
            try:
                await asyncio.sleep(refresh_sec)
                now = time.time()
                books = self.data_handler.get_all_order_books()
                features = dict(self.latest_features)

                if not books or not features:
                    continue

                # 1. Update exits for active signals (targets, stop losses, trailing stop)
                updated_signals = self.signal_engine.update_exits_and_lifecycle(
                    books=books,
                    features_map=features,
                    now=now
                )

                # 2. Update mark-to-market for open positions
                open_positions = self.risk_manager.update_positions_mtm(books=books, now=now)

                # Close positions whose signals were completed/exited
                for pos_id, pos in list(self.risk_manager.open_positions.items()):
                    sig = next((s for s in self.signal_engine.get_all_signals() if s.id == pos.signal_id), None)
                    if sig and sig.status in ("TARGET2_HIT", "STOPPED_OUT", "EXPIRED", "REVERSED"):
                        book = books.get(pos.instrument_key)
                        exit_price = sig.exit_price or (book.ltp if book else pos.current_price)
                        self.risk_manager.close_position(pos_id, exit_price, sig.status, now=now)

                # 3. Run scanner to find top-N ranked symbols
                ranked = self.scanner.scan(
                    books=books,
                    features_map=features,
                    now=now
                )
                self.latest_scanner_results = ranked

                # 4. Generate new signals for qualified stocks
                new_signals = self.signal_engine.evaluate_candidates(
                    ranked_candidates=ranked,
                    books=books,
                    features_map=features,
                    risk_manager=self.risk_manager,
                    now=now
                )

                # 5. Execute new signals in Paper or Live mode
                for sig in new_signals:
                    self.risk_manager.execute_signal(sig, now=now)

                # 6. Broadcast payload to WebSocket clients
                payload = {
                    "type": "quant_update",
                    "timestamp": int(now * 1000),
                    "scanner": [r.to_dict() for r in self.latest_scanner_results],
                    "signals": [s.to_dict() for s in self.signal_engine.get_active_signals()],
                    "positions": [p.to_dict() for p in self.risk_manager.open_positions.values()],
                    "risk_summary": self.risk_manager.get_summary(),
                }

                for listener in self._listeners:
                    try:
                        res = listener(payload)
                        if asyncio.iscoroutine(res):
                            await res
                    except Exception as err:
                        logger.error(f"Error in quant broadcast listener: {err}")

            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Error in quant engine loop: {e}", exc_info=True)

    def get_scanner_results(self) -> List[Dict[str, Any]]:
        return [r.to_dict() for r in self.latest_scanner_results]

    def get_signals(self, status: Optional[str] = None) -> List[Dict[str, Any]]:
        if status == "ACTIVE":
            return [s.to_dict() for s in self.signal_engine.get_active_signals()]
        return [s.to_dict() for s in self.signal_engine.get_all_signals()]

    def get_positions(self) -> List[Dict[str, Any]]:
        return [p.to_dict() for p in self.risk_manager.open_positions.values()]

    def get_symbol_detail(self, instrument_key: str) -> Dict[str, Any]:
        book = self.data_handler.get_order_book(instrument_key)
        feat = self.latest_features.get(instrument_key)
        tape = self.data_handler.get_tape(instrument_key, limit=30)

        return {
            "order_book": book.to_dict() if book else None,
            "features": feat.to_dict() if feat else None,
            "tape": [t.to_dict() for t in tape],
        }

    def set_mode(self, mode: str, confirm_live: bool = False) -> Dict[str, Any]:
        self.risk_manager.set_mode(mode, confirm_live=confirm_live)
        return self.risk_manager.get_summary()

    def trigger_kill_switch(self) -> Dict[str, Any]:
        books = self.data_handler.get_all_order_books()
        closed = self.risk_manager.trigger_kill_switch(books)
        return {
            "status": "success",
            "message": "Kill switch triggered! All positions liquidated.",
            "closed_count": len(closed),
            "summary": self.risk_manager.get_summary(),
        }

    def reset_kill_switch(self) -> Dict[str, Any]:
        self.risk_manager.kill_switch_active = False
        return {
            "status": "success",
            "message": "Kill switch reset. Trading re-enabled.",
            "summary": self.risk_manager.get_summary(),
        }

    def get_performance_report(self) -> Dict[str, Any]:
        rep = self.db.compute_performance_report()
        return rep.to_dict()

    def run_backtest(self, instrument_key: str = None, scenario: str = "BULL_BREAKOUT", ticks_count: int = 60) -> Dict[str, Any]:
        # Check if recordings exist in DB
        db_recordings = self.db.get_recorded_order_books(instrument_key) if instrument_key else []
        if db_recordings and len(db_recordings) >= 10:
            snaps = db_recordings
            source = "RECORDED_DATA"
        else:
            snaps = self.backtester.generate_synthetic_depth_scenario(
                instrument_key=instrument_key or "NSE_EQ|INE002A01018",
                symbol="RELIANCE",
                scenario=scenario,
                ticks_count=ticks_count
            )
            source = "SYNTHETIC_SCENARIO"

        report, trades = self.backtester.run_on_order_books(snaps, strategy_name=f"OBI_VWAP_{scenario}")
        return {
            "source": source,
            "scenario": scenario,
            "snapshots_processed": len(snaps),
            "report": report.to_dict(),
            "trades": trades,
        }

quant_system = QuantSystem()
