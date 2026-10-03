import time
import uuid
import logging
from typing import List, Dict, Optional, Tuple, Any
from .models import OrderBook, OrderBookFeatures, ScannerResult, TradeSignal
from .config_loader import config
from .database import db

logger = logging.getLogger("quant_signal_engine")

class SignalEngine:
    def __init__(self, cfg: Optional[Dict[str, Any]] = None):
        self.cfg = cfg or config.get("signal_engine", {})
        self.min_confidence = self.cfg.get("min_confidence", 60.0)
        self.obi_threshold = self.cfg.get("obi_threshold", 0.18)
        self.min_rr_ratio = self.cfg.get("min_rr_ratio", 1.5)
        self.atr_target_mult_1 = self.cfg.get("atr_target_multiplier_1", 1.0)
        self.atr_target_mult_2 = self.cfg.get("atr_target_multiplier_2", 2.0)
        self.atr_stop_mult = self.cfg.get("atr_stop_multiplier", 1.0)
        self.signal_expiry_seconds = self.cfg.get("signal_expiry_seconds", 300)
        self.wall_buffer_pct = self.cfg.get("wall_buffer_pct", 0.30)
        self.trailing_stop_atr = self.cfg.get("trailing_stop_atr", 0.50)

        # Active signals stored in-memory: id -> TradeSignal
        self._active_signals: Dict[str, TradeSignal] = {}
        # Completed / historical signals
        self._history_signals: List[TradeSignal] = []

    def evaluate_candidates(
        self,
        ranked_candidates: List[ScannerResult],
        books: Dict[str, OrderBook],
        features_map: Dict[str, OrderBookFeatures],
        risk_manager=None,
        now: Optional[float] = None
    ) -> List[TradeSignal]:
        """
        Evaluates top-ranked scanner candidates and generates high-probability signals.
        """
        current_time = now if now and now > 0 else time.time()
        new_signals: List[TradeSignal] = []

        for candidate in ranked_candidates:
            key = candidate.instrument_key
            book = books.get(key)
            feat = features_map.get(key)
            if not book or not feat:
                continue

            # Check if active signal already exists for this symbol
            existing_active = [
                s for s in self._active_signals.values()
                if s.instrument_key == key and s.status in ("ACTIVE", "TARGET1_HIT")
            ]
            if existing_active:
                continue

            # Confidence check
            if candidate.score < self.min_confidence:
                continue

            atr = max(0.20, feat.atr_1m)

            # 1. Evaluate BUY Signal
            if candidate.direction == "BULLISH":
                # Check rules:
                # 1) OBI persistence
                obi_pass = feat.obi_rolling >= self.obi_threshold and feat.obi_top5 >= 0.10
                # 2) VWAP side
                vwap_pass = book.ltp >= (feat.vwap * 0.999)  # at or above VWAP
                # 3) Trade flow
                tape_pass = feat.tape_aggressive_ratio >= -0.05
                # 4) No opposing sell wall within wall_buffer_pct above LTP
                opposing_wall = any(
                    w.side == "ASK" and w.price > book.ltp and
                    ((w.price - book.ltp) / book.ltp * 100.0) <= self.wall_buffer_pct
                    for w in feat.resting_walls
                )

                if obi_pass and vwap_pass and tape_pass and not opposing_wall:
                    entry = round(book.asks[0].price if book.asks else book.ltp, 2)
                    stop = round(entry - (self.atr_stop_mult * atr), 2)
                    target_1 = round(entry + (self.atr_target_mult_1 * atr), 2)
                    target_2 = round(entry + (self.atr_target_mult_2 * atr), 2)
                    rr = round(abs(target_2 - entry) / max(0.05, abs(entry - stop)), 2)

                    if rr >= self.min_rr_ratio:
                        qty = 100
                        if risk_manager:
                            qty = risk_manager.calculate_position_size(entry, stop)

                        reasons = [
                            f"Persistent Bullish OBI ({feat.obi_rolling:+.2f})",
                            f"Trading Above VWAP (₹{feat.vwap:.2f})",
                            f"Aggressive Buyer Flow ({feat.tape_aggressive_ratio:+.0%})",
                            f"Order Book Path Clear (No Sell Wall < {self.wall_buffer_pct}%)",
                        ]

                        sig = TradeSignal(
                            id=f"SIG-{int(current_time)}-{uuid.uuid4().hex[:6].upper()}",
                            instrument_key=key,
                            symbol=book.symbol,
                            side="BUY",
                            entry_price=entry,
                            stop_loss=stop,
                            target_1=target_1,
                            target_2=target_2,
                            risk_reward=rr,
                            suggested_qty=qty,
                            confidence_score=candidate.score,
                            reasons=reasons,
                            timestamp=current_time,
                            expiry_time=current_time + self.signal_expiry_seconds,
                            status="ACTIVE",
                            trailing_stop=None,
                        )
                        self._active_signals[sig.id] = sig
                        new_signals.append(sig)
                        db.save_signal(sig)
                        logger.info(f"Generated BUY signal: {sig.symbol} @ ₹{sig.entry_price} [Target: {sig.target_1}, SL: {sig.stop_loss}]")

            # 2. Evaluate SELL Signal
            elif candidate.direction == "BEARISH":
                obi_pass = feat.obi_rolling <= -self.obi_threshold and feat.obi_top5 <= -0.10
                vwap_pass = book.ltp <= (feat.vwap * 10.001)  # at or below VWAP
                tape_pass = feat.tape_aggressive_ratio <= 0.05
                # No opposing buy wall within wall_buffer_pct below LTP
                opposing_wall = any(
                    w.side == "BID" and w.price < book.ltp and
                    ((book.ltp - w.price) / book.ltp * 100.0) <= self.wall_buffer_pct
                    for w in feat.resting_walls
                )

                if obi_pass and vwap_pass and tape_pass and not opposing_wall:
                    entry = round(book.bids[0].price if book.bids else book.ltp, 2)
                    stop = round(entry + (self.atr_stop_mult * atr), 2)
                    target_1 = round(entry - (self.atr_target_mult_1 * atr), 2)
                    target_2 = round(entry - (self.atr_target_mult_2 * atr), 2)
                    rr = round(abs(entry - target_2) / max(0.05, abs(stop - entry)), 2)

                    if rr >= self.min_rr_ratio:
                        qty = 100
                        if risk_manager:
                            qty = risk_manager.calculate_position_size(entry, stop)

                        reasons = [
                            f"Persistent Bearish OBI ({feat.obi_rolling:+.2f})",
                            f"Trading Below VWAP (₹{feat.vwap:.2f})",
                            f"Aggressive Seller Flow ({feat.tape_aggressive_ratio:+.0%})",
                            f"Order Book Path Clear (No Buy Wall < {self.wall_buffer_pct}%)",
                        ]

                        sig = TradeSignal(
                            id=f"SIG-{int(current_time)}-{uuid.uuid4().hex[:6].upper()}",
                            instrument_key=key,
                            symbol=book.symbol,
                            side="SELL",
                            entry_price=entry,
                            stop_loss=stop,
                            target_1=target_1,
                            target_2=target_2,
                            risk_reward=rr,
                            suggested_qty=qty,
                            confidence_score=candidate.score,
                            reasons=reasons,
                            timestamp=current_time,
                            expiry_time=current_time + self.signal_expiry_seconds,
                            status="ACTIVE",
                            trailing_stop=None,
                        )
                        self._active_signals[sig.id] = sig
                        new_signals.append(sig)
                        db.save_signal(sig)
                        logger.info(f"Generated SELL signal: {sig.symbol} @ ₹{sig.entry_price} [Target: {sig.target_1}, SL: {sig.stop_loss}]")

        return new_signals

    def update_exits_and_lifecycle(
        self,
        books: Dict[str, OrderBook],
        features_map: Dict[str, OrderBookFeatures],
        now: Optional[float] = None
    ) -> List[TradeSignal]:
        """
        Monitors active signals against real-time prices for stop loss, target 1,
        target 2, trailing stop progression, signal reversals, and expiry.
        """
        current_time = now if now and now > 0 else time.time()
        updated_signals: List[TradeSignal] = []
        to_close_ids: List[str] = []

        for sig_id, sig in list(self._active_signals.items()):
            book = books.get(sig.instrument_key)
            feat = features_map.get(sig.instrument_key)
            if not book or book.ltp <= 0:
                continue

            ltp = book.ltp
            atr = max(0.20, feat.atr_1m if feat else 0.50)

            # Check BUY signal exits
            if sig.side == "BUY":
                effective_stop = sig.trailing_stop if sig.trailing_stop is not None else sig.stop_loss

                # Stop loss hit
                if ltp <= effective_stop:
                    sig.status = "STOPPED_OUT"
                    sig.exit_price = ltp
                    sig.exit_time = current_time
                    sig.realized_pnl = round((ltp - sig.entry_price) * sig.suggested_qty, 2)
                    to_close_ids.append(sig_id)
                    updated_signals.append(sig)
                    logger.info(f"Signal {sig.id} ({sig.symbol}) STOPPED OUT at ₹{ltp}. PnL: ₹{sig.realized_pnl}")

                # Target 2 hit (full win)
                elif ltp >= sig.target_2:
                    sig.status = "TARGET2_HIT"
                    sig.exit_price = ltp
                    sig.exit_time = current_time
                    sig.realized_pnl = round((ltp - sig.entry_price) * sig.suggested_qty, 2)
                    to_close_ids.append(sig_id)
                    updated_signals.append(sig)
                    logger.info(f"Signal {sig.id} ({sig.symbol}) TARGET 2 HIT at ₹{ltp}. PnL: ₹{sig.realized_pnl}")

                # Target 1 hit -> activate trailing stop & secure break-even
                elif ltp >= sig.target_1 and not sig.target_1_hit:
                    sig.target_1_hit = True
                    sig.status = "TARGET1_HIT"
                    # Trail stop by 0.5 ATR below current price, minimum break-even
                    trail_level = max(sig.entry_price, ltp - (self.trailing_stop_atr * atr))
                    sig.trailing_stop = round(trail_level, 2)
                    updated_signals.append(sig)
                    logger.info(f"Signal {sig.id} ({sig.symbol}) TARGET 1 HIT. Trailing stop set to ₹{sig.trailing_stop}")

                # Update trailing stop higher if price keeps advancing
                elif sig.target_1_hit:
                    new_trail = round(ltp - (self.trailing_stop_atr * atr), 2)
                    if sig.trailing_stop is None or new_trail > sig.trailing_stop:
                        sig.trailing_stop = new_trail
                        updated_signals.append(sig)

            # Check SELL signal exits
            elif sig.side == "SELL":
                effective_stop = sig.trailing_stop if sig.trailing_stop is not None else sig.stop_loss

                # Stop loss hit
                if ltp >= effective_stop:
                    sig.status = "STOPPED_OUT"
                    sig.exit_price = ltp
                    sig.exit_time = current_time
                    sig.realized_pnl = round((sig.entry_price - ltp) * sig.suggested_qty, 2)
                    to_close_ids.append(sig_id)
                    updated_signals.append(sig)
                    logger.info(f"Signal {sig.id} ({sig.symbol}) STOPPED OUT at ₹{ltp}. PnL: ₹{sig.realized_pnl}")

                # Target 2 hit
                elif ltp <= sig.target_2:
                    sig.status = "TARGET2_HIT"
                    sig.exit_price = ltp
                    sig.exit_time = current_time
                    sig.realized_pnl = round((sig.entry_price - ltp) * sig.suggested_qty, 2)
                    to_close_ids.append(sig_id)
                    updated_signals.append(sig)
                    logger.info(f"Signal {sig.id} ({sig.symbol}) TARGET 2 HIT at ₹{ltp}. PnL: ₹{sig.realized_pnl}")

                # Target 1 hit
                elif ltp <= sig.target_1 and not sig.target_1_hit:
                    sig.target_1_hit = True
                    sig.status = "TARGET1_HIT"
                    trail_level = min(sig.entry_price, ltp + (self.trailing_stop_atr * atr))
                    sig.trailing_stop = round(trail_level, 2)
                    updated_signals.append(sig)
                    logger.info(f"Signal {sig.id} ({sig.symbol}) TARGET 1 HIT. Trailing stop set to ₹{sig.trailing_stop}")

                # Update trailing stop lower if price drops further
                elif sig.target_1_hit:
                    new_trail = round(ltp + (self.trailing_stop_atr * atr), 2)
                    if sig.trailing_stop is None or new_trail < sig.trailing_stop:
                        sig.trailing_stop = new_trail
                        updated_signals.append(sig)

            # Expiry check
            if sig.status == "ACTIVE" and current_time >= sig.expiry_time:
                sig.status = "EXPIRED"
                sig.exit_price = ltp
                sig.exit_time = current_time
                sig.realized_pnl = 0.0
                to_close_ids.append(sig_id)
                updated_signals.append(sig)
                logger.info(f"Signal {sig.id} ({sig.symbol}) EXPIRED.")

        # Persist and move closed signals
        for cid in to_close_ids:
            closed_sig = self._active_signals.pop(cid, None)
            if closed_sig:
                self._history_signals.append(closed_sig)
                db.save_signal(closed_sig)

        return updated_signals

    def get_active_signals(self) -> List[TradeSignal]:
        return list(self._active_signals.values())

    def get_all_signals(self) -> List[TradeSignal]:
        return list(self._active_signals.values()) + self._history_signals

    def reset(self):
        self._active_signals.clear()
        self._history_signals.clear()

signal_engine = SignalEngine()
