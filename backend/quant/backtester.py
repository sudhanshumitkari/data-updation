import time
import math
import logging
from typing import List, Dict, Optional, Tuple, Any
from .models import OrderBook, OrderBookLevel, TapeTrade, TradeSignal, PerformanceReport
from .data_handler import DataHandler
from .feature_engine import FeatureEngine
from .scanner import Scanner
from .signal_engine import SignalEngine
from .risk_manager import RiskManager
from .database import db

logger = logging.getLogger("quant_backtester")

class Backtester:
    def __init__(
        self,
        initial_capital: float = 1000000.0,
        risk_per_trade_pct: float = 1.0,
        slippage_bps: float = 2.5,
        fee_rate_bps: float = 3.0,
        min_confidence: float = 60.0
    ):
        self.initial_capital = initial_capital
        self.risk_per_trade_pct = risk_per_trade_pct
        self.slippage_bps = slippage_bps
        self.fee_rate_bps = fee_rate_bps
        self.min_confidence = min_confidence

    def run_on_order_books(
        self,
        order_books: List[Dict[str, Any]],
        strategy_name: str = "OBI_VWAP_DEPTH"
    ) -> Tuple[PerformanceReport, List[Dict[str, Any]]]:
        """
        Replays a chronological list of order book snapshots, simulates signal generation,
        position execution, trailing exits, and computes comprehensive quant performance metrics.
        """
        # Isolated test engines
        data_handler = DataHandler()
        feature_engine = FeatureEngine()
        scanner = Scanner()
        sig_engine = SignalEngine({"min_confidence": self.min_confidence})
        risk_mgr = RiskManager({
            "initial_capital": self.initial_capital,
            "risk_per_trade_pct": self.risk_per_trade_pct,
            "slippage_bps": self.slippage_bps,
            "fee_rate_bps": self.fee_rate_bps,
            "default_mode": "paper"
        })

        executed_trades: List[Dict[str, Any]] = []

        # Sort order books by timestamp
        sorted_books = sorted(order_books, key=lambda x: x.get("timestamp", 0))

        for snap in sorted_books:
            key = snap.get("instrument_key", "UNKNOWN")
            symbol = snap.get("symbol", key)
            ltp = float(snap.get("ltp", 0.0))
            vol = int(snap.get("volume", 0))
            ts = float(snap.get("timestamp", time.time()))

            bids_raw = snap.get("bids", [])
            asks_raw = snap.get("asks", [])

            # Feed to data handler
            book = data_handler.process_tick(
                instrument_key=key,
                symbol=symbol,
                ltp=ltp,
                volume=vol,
                bids=bids_raw,
                asks=asks_raw,
                timestamp=ts
            )

            # Tape
            tape = data_handler.get_tape(key)

            # Calculate features
            feat = feature_engine.calculate_features(book, recent_tape=tape, now=ts)
            books_map = {key: book}
            feats_map = {key: feat}

            # 1. Update existing open positions and signals
            sig_engine.update_exits_and_lifecycle(books_map, feats_map, now=ts)
            risk_mgr.update_positions_mtm(books_map, now=ts)

            # Check if any signal closed to close corresponding risk position
            for pos_id, pos in list(risk_mgr.open_positions.items()):
                # Find corresponding signal
                sig = next((s for s in sig_engine.get_all_signals() if s.id == pos.signal_id), None)
                if sig and sig.status in ("TARGET1_HIT", "TARGET2_HIT", "STOPPED_OUT", "EXPIRED", "REVERSED", "CLOSED"):
                    if sig.status in ("TARGET2_HIT", "STOPPED_OUT", "EXPIRED", "REVERSED", "CLOSED"):
                        closed_pos = risk_mgr.close_position(
                            pos_id=pos_id,
                            exit_price=sig.exit_price or ltp,
                            reason=sig.status,
                            now=ts
                        )
                        if closed_pos:
                            executed_trades.append(closed_pos.to_dict())

            # 2. Run scanner
            ranked = scanner.scan(books_map, feats_map, now=ts)

            # 3. Generate signals
            new_sigs = sig_engine.evaluate_candidates(ranked, books_map, feats_map, risk_manager=risk_mgr, now=ts)

            # 4. Execute orders
            for s in new_sigs:
                pos = risk_mgr.execute_signal(s, now=ts)

        # Force close any remaining open positions at final snapshot price
        final_ltp = sorted_books[-1].get("ltp", 0.0) if sorted_books else 0.0
        final_ts = sorted_books[-1].get("timestamp", time.time()) if sorted_books else time.time()
        for pos_id, pos in list(risk_mgr.open_positions.items()):
            closed = risk_mgr.close_position(pos_id, final_ltp, "END_OF_BACKTEST", now=final_ts)
            if closed:
                executed_trades.append(closed.to_dict())

        # Generate Performance Metrics
        report = self._compute_metrics(executed_trades, strategy_name)
        return report, executed_trades

    def _compute_metrics(self, trades: List[Dict[str, Any]], strategy_name: str) -> PerformanceReport:
        if not trades:
            return PerformanceReport(per_strategy={strategy_name: {"trades": 0, "win_rate": 0.0, "pnl": 0.0}})

        total_trades = len(trades)
        winning_trades = sum(1 for t in trades if t.get("realized_pnl", 0) > 0)
        losing_trades = sum(1 for t in trades if t.get("realized_pnl", 0) < 0)
        win_rate = (winning_trades / total_trades * 100.0) if total_trades > 0 else 0.0

        gross_profit = sum(t.get("realized_pnl", 0) for t in trades if t.get("realized_pnl", 0) > 0)
        gross_loss = abs(sum(t.get("realized_pnl", 0) for t in trades if t.get("realized_pnl", 0) < 0))
        profit_factor = (gross_profit / gross_loss) if gross_loss > 0 else (99.0 if gross_profit > 0 else 0.0)

        total_pnl = sum(t.get("realized_pnl", 0) for t in trades)

        # Average R
        r_list = []
        for t in trades:
            pnl = t.get("realized_pnl", 0.0)
            entry = t.get("entry_price", 1.0)
            stop = t.get("stop_loss", 0.9)
            qty = max(1, t.get("quantity", 1))
            risk = abs(entry - stop) * qty
            if risk > 0:
                r_list.append(pnl / risk)

        avg_r = (sum(r_list) / len(r_list)) if r_list else 0.0

        # Max drawdown %
        equity_peak = 0.0
        cum_pnl = 0.0
        max_dd = 0.0
        for t in trades:
            cum_pnl += t.get("realized_pnl", 0.0)
            if cum_pnl > equity_peak:
                equity_peak = cum_pnl
            dd = equity_peak - cum_pnl
            if dd > max_dd:
                max_dd = dd

        max_drawdown_pct = (max_dd / self.initial_capital) * 100.0

        per_strat = {
            strategy_name: {
                "trades": total_trades,
                "wins": winning_trades,
                "win_rate": round(win_rate, 1),
                "profit_factor": round(profit_factor, 2),
                "pnl": round(total_pnl, 2),
            }
        }

        return PerformanceReport(
            total_trades=total_trades,
            winning_trades=winning_trades,
            losing_trades=losing_trades,
            win_rate=round(win_rate, 2),
            profit_factor=round(profit_factor, 2),
            average_r=round(avg_r, 2),
            total_pnl=round(total_pnl, 2),
            max_drawdown_pct=round(max_drawdown_pct, 2),
            per_strategy=per_strat
        )

    @staticmethod
    def generate_synthetic_depth_scenario(
        instrument_key: str = "NSE_EQ|INE002A01018",
        symbol: str = "RELIANCE",
        scenario: str = "BULL_BREAKOUT",
        ticks_count: int = 60
    ) -> List[Dict[str, Any]]:
        """
        Utility generator that creates realistic Level 2 market depth data
        simulating specific microstructure dynamics (e.g. Bullish Breakout,
        Bearish Dump, or Wall Spoof).
        """
        snapshots = []
        base_price = 2500.0
        base_time = 1700000000.0
        cum_volume = 150000

        for i in range(ticks_count):
            now = base_time + (i * 2.0)
            if scenario == "BULL_BREAKOUT":
                # Price rises steadily with persistent bid dominance
                ltp = round(base_price + (i * 0.40) + ((i % 3) * 0.10), 2)
                cum_volume += 500 + (i * 20)
                bid_base_qty = 600 + i * 20
                ask_base_qty = 200
            elif scenario == "BEAR_DUMP":
                # Price falls with heavy ask dominance
                ltp = round(base_price - (i * 0.40) - ((i % 3) * 0.10), 2)
                cum_volume += 500 + (i * 20)
                bid_base_qty = 200
                ask_base_qty = 600 + i * 20
            else:
                # Mean reverting
                ltp = round(base_price + math.sin(i / 5.0) * 2.0, 2)
                cum_volume += 300
                bid_base_qty = 300
                ask_base_qty = 300

            bids = [
                {"price": round(ltp - 0.05 * (j + 1), 2), "quantity": bid_base_qty - j * 15, "orders": 2}
                for j in range(10)
            ]
            asks = [
                {"price": round(ltp + 0.05 * (j + 1), 2), "quantity": ask_base_qty + j * 10, "orders": 2}
                for j in range(10)
            ]

            snapshots.append({
                "instrument_key": instrument_key,
                "symbol": symbol,
                "timestamp": now,
                "ltp": ltp,
                "volume": cum_volume,
                "bids": bids,
                "asks": asks,
            })

        return snapshots

backtester = Backtester()
