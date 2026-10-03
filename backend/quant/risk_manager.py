import time
import uuid
import logging
from typing import Dict, List, Optional, Tuple, Any
from .models import TradeSignal, Position, OrderBook
from .config_loader import config
from .database import db

logger = logging.getLogger("quant_risk_manager")

class RiskManager:
    def __init__(self, cfg: Optional[Dict[str, Any]] = None):
        self.cfg = cfg or config.get("risk_manager", {})
        self.initial_capital = float(self.cfg.get("initial_capital", 1000000.0))
        self.capital = self.initial_capital
        self.risk_per_trade_pct = float(self.cfg.get("risk_per_trade_pct", 1.0))
        self.max_daily_loss = float(self.cfg.get("max_daily_loss", 30000.0))
        self.max_open_positions = int(self.cfg.get("max_open_positions", 5))
        self.max_trades_per_symbol = int(self.cfg.get("max_trades_per_symbol", 3))
        self.mode = str(self.cfg.get("default_mode", "paper"))  # "signal_only", "paper", "live"
        self.live_mode_confirmed = bool(self.cfg.get("live_mode_enabled", False))
        self.slippage_bps = float(self.cfg.get("slippage_bps", 2.5))
        self.fee_rate_bps = float(self.cfg.get("fee_rate_bps", 3.0))

        self.kill_switch_active = False
        self.current_daily_pnl = 0.0
        self.open_positions: Dict[str, Position] = {}
        self.closed_positions: List[Position] = []
        self.trades_count_per_symbol: Dict[str, int] = {}

    def calculate_position_size(self, entry: float, stop_loss: float) -> int:
        if entry <= 0:
            return 1
        risk_capital = self.capital * (self.risk_per_trade_pct / 100.0)
        per_share_risk = max(0.10, abs(entry - stop_loss))
        qty = int(risk_capital / per_share_risk)
        # Cap position value to 25% of overall capital
        max_qty_by_cap = int((self.capital * 0.25) / entry)
        final_qty = max(1, min(qty, max_qty_by_cap))
        return final_qty

    def can_open_trade(self, instrument_key: str) -> Tuple[bool, str]:
        if self.kill_switch_active:
            return False, "Kill switch is active. All new trades blocked."

        if self.mode == "signal_only":
            return False, "Operating in Signal Only mode. No orders executed."

        if self.mode == "live" and not self.live_mode_confirmed:
            return False, "Live mode requires explicit user confirmation toggle."

        if self.current_daily_pnl <= -self.max_daily_loss:
            return False, f"Max daily loss reached (₹{abs(self.current_daily_pnl):.2f} >= ₹{self.max_daily_loss:.2f})."

        if len(self.open_positions) >= self.max_open_positions:
            return False, f"Max open positions limit ({self.max_open_positions}) reached."

        symbol_count = self.trades_count_per_symbol.get(instrument_key, 0)
        if symbol_count >= self.max_trades_per_symbol:
            return False, f"Max trades per symbol ({self.max_trades_per_symbol}) reached for {instrument_key}."

        return True, "Risk checks passed."

    def execute_signal(self, sig: TradeSignal, now: Optional[float] = None) -> Optional[Position]:
        allowed, reason = self.can_open_trade(sig.instrument_key)
        if not allowed:
            logger.info(f"Signal {sig.id} not executed: {reason}")
            return None

        current_time = now if now and now > 0 else time.time()

        # Calculate fill price including slippage
        # e.g. 2.5 bps slippage = entry * (1 + 0.00025) for BUY, (1 - 0.00025) for SELL
        slippage_mult = (self.slippage_bps / 10000.0)
        if sig.side == "BUY":
            fill_price = round(sig.entry_price * (1.0 + slippage_mult), 2)
        else:
            fill_price = round(sig.entry_price * (1.0 - slippage_mult), 2)

        pos_id = f"POS-{uuid.uuid4().hex[:8].upper()}"
        pos = Position(
            id=pos_id,
            signal_id=sig.id,
            instrument_key=sig.instrument_key,
            symbol=sig.symbol,
            side=sig.side,
            entry_price=fill_price,
            current_price=fill_price,
            quantity=sig.suggested_qty,
            stop_loss=sig.stop_loss,
            target_1=sig.target_1,
            target_2=sig.target_2,
            trailing_stop=sig.trailing_stop,
            target_1_hit=sig.target_1_hit,
            unrealized_pnl=0.0,
            realized_pnl=0.0,
            entry_time=current_time,
            status="OPEN",
            mode=self.mode,
        )

        self.open_positions[pos_id] = pos
        self.trades_count_per_symbol[sig.instrument_key] = (
            self.trades_count_per_symbol.get(sig.instrument_key, 0) + 1
        )
        sig.status = "FILLED"
        logger.info(f"Executed {self.mode.upper()} position {pos.id} for {pos.symbol} {pos.side} x {pos.quantity} @ ₹{fill_price}")
        return pos

    def update_positions_mtm(
        self,
        books: Dict[str, OrderBook],
        now: Optional[float] = None
    ) -> List[Position]:
        current_time = now if now and now > 0 else time.time()
        closed_now: List[Position] = []

        for pos_id, pos in list(self.open_positions.items()):
            book = books.get(pos.instrument_key)
            if not book or book.ltp <= 0:
                continue

            pos.current_price = book.ltp

            # Calculate fees (entry + exit estimate)
            fee_factor = (self.fee_rate_bps / 10000.0)
            trade_value = pos.current_price * pos.quantity
            estimated_fees = trade_value * fee_factor * 2.0

            if pos.side == "BUY":
                gross_pnl = (book.ltp - pos.entry_price) * pos.quantity
            else:
                gross_pnl = (pos.entry_price - book.ltp) * pos.quantity

            pos.unrealized_pnl = round(gross_pnl - estimated_fees, 2)

        return list(self.open_positions.values())

    def close_position(
        self,
        pos_id: str,
        exit_price: float,
        reason: str,
        now: Optional[float] = None
    ) -> Optional[Position]:
        pos = self.open_positions.pop(pos_id, None)
        if not pos:
            return None

        current_time = now if now and now > 0 else time.time()
        slippage_mult = (self.slippage_bps / 10000.0)
        # Apply slippage on exit
        if pos.side == "BUY":
            real_exit = round(exit_price * (1.0 - slippage_mult), 2)
            gross = (real_exit - pos.entry_price) * pos.quantity
        else:
            real_exit = round(exit_price * (1.0 + slippage_mult), 2)
            gross = (pos.entry_price - real_exit) * pos.quantity

        fee_factor = (self.fee_rate_bps / 10000.0)
        total_fees = (pos.entry_price * pos.quantity + real_exit * pos.quantity) * fee_factor
        net_pnl = round(gross - total_fees, 2)

        pos.exit_price = real_exit
        pos.exit_time = current_time
        pos.exit_reason = reason
        pos.status = "CLOSED"
        pos.realized_pnl = net_pnl
        pos.unrealized_pnl = 0.0

        # R-Multiple calculation
        risk_per_share = abs(pos.entry_price - pos.stop_loss)
        r_multiple = round(net_pnl / (risk_per_share * pos.quantity), 2) if (risk_per_share * pos.quantity) > 0 else 0.0

        self.current_daily_pnl += net_pnl
        self.capital += net_pnl
        self.closed_positions.append(pos)

        # Record trade in DB
        db.save_trade({
            "id": pos.id,
            "signal_id": pos.signal_id,
            "instrument_key": pos.instrument_key,
            "symbol": pos.symbol,
            "side": pos.side,
            "entry_price": pos.entry_price,
            "exit_price": pos.exit_price,
            "quantity": pos.quantity,
            "realized_pnl": pos.realized_pnl,
            "r_multiple": r_multiple,
            "entry_time": pos.entry_time,
            "exit_time": pos.exit_time,
            "exit_reason": reason,
            "mode": pos.mode,
            "strategy": "OBI_VWAP_DEPTH"
        })

        logger.info(f"Closed Position {pos.id} ({pos.symbol}): PnL ₹{net_pnl:.2f} (R: {r_multiple:+.2f}R), Exit: {reason}")
        return pos

    def trigger_kill_switch(self, books: Dict[str, OrderBook]) -> List[Position]:
        self.kill_switch_active = True
        logger.warning("KILL SWITCH ACTIVATED! Liquidating all open positions immediately.")
        closed = []
        for pos_id, pos in list(self.open_positions.items()):
            book = books.get(pos.instrument_key)
            exit_p = book.ltp if book and book.ltp > 0 else pos.current_price
            c = self.close_position(pos_id, exit_p, "KILL_SWITCH_EMERGENCY")
            if c:
                closed.append(c)
        return closed

    def set_mode(self, mode: str, confirm_live: bool = False):
        if mode not in ("signal_only", "paper", "live"):
            raise ValueError(f"Invalid mode {mode}")
        if mode == "live" and not confirm_live:
            raise ValueError("Live trading requires explicit confirmation.")
        self.mode = mode
        self.live_mode_confirmed = (mode == "live" and confirm_live)
        logger.info(f"Trading mode updated to: {mode} (Live confirmed: {self.live_mode_confirmed})")

    def get_summary(self) -> Dict[str, Any]:
        unrealized = sum(p.unrealized_pnl for p in self.open_positions.values())
        return {
            "mode": self.mode,
            "live_mode_confirmed": self.live_mode_confirmed,
            "kill_switch_active": self.kill_switch_active,
            "initial_capital": self.initial_capital,
            "current_capital": round(self.capital, 2),
            "realized_daily_pnl": round(self.current_daily_pnl, 2),
            "unrealized_pnl": round(unrealized, 2),
            "total_pnl": round(self.current_daily_pnl + unrealized, 2),
            "open_positions_count": len(self.open_positions),
            "max_open_positions": self.max_open_positions,
            "max_daily_loss": self.max_daily_loss,
            "risk_per_trade_pct": self.risk_per_trade_pct,
        }

risk_manager = RiskManager()
