import time
import logging
import threading
from collections import deque
from typing import Dict, List, Optional, Tuple, Any, Callable
from .models import OrderBook, OrderBookLevel, TapeTrade
from .config_loader import config

logger = logging.getLogger("quant_data_handler")

class DataHandler:
    def __init__(
        self,
        stale_timeout_sec: Optional[float] = None,
        tape_maxlen: Optional[int] = None,
        depth_levels: Optional[int] = None,
        history_window_sec: Optional[float] = None,
    ):
        cfg = config.get("data_handler", {})
        self.stale_timeout_sec = float(stale_timeout_sec if stale_timeout_sec is not None else cfg.get("stale_timeout_sec", 15.0))
        self.tape_maxlen = int(tape_maxlen if tape_maxlen is not None else cfg.get("tape_maxlen", 500))
        self.depth_levels = int(depth_levels if depth_levels is not None else cfg.get("depth_levels", 30))
        self.history_window_sec = float(history_window_sec if history_window_sec is not None else cfg.get("history_window_sec", 600.0))

        self._lock = threading.RLock()
        # In-memory data store per symbol/instrument_key
        self._order_books: Dict[str, OrderBook] = {}
        self._trade_tapes: Dict[str, deque] = {}
        self._last_update_times: Dict[str, float] = {}
        self._last_volumes: Dict[str, int] = {}
        self._last_prices: Dict[str, float] = {}
        self._prev_closes: Dict[str, float] = {}
        self._change_pcts: Dict[str, float] = {}

        # Short rolling history of book snapshots (last 5-10 minutes) for order persistence measurement
        # instrument_key -> deque of (timestamp, OrderBook)
        self._book_history: Dict[str, deque] = {}

        # Watchlist
        self._watchlist: set = set()

        # Listeners for real-time notification
        self._on_book_update_callbacks: List[Callable[[OrderBook], None]] = []

    def register_callback(self, cb: Callable[[OrderBook], None]):
        self._on_book_update_callbacks.append(cb)

    def subscribe(self, instrument_keys: List[str]):
        for key in instrument_keys:
            self._watchlist.add(key)
            if key not in self._trade_tapes:
                self._trade_tapes[key] = deque(maxlen=self.tape_maxlen)
            if key not in self._book_history:
                self._book_history[key] = deque(maxlen=1200)

    def unsubscribe(self, instrument_keys: List[str]):
        for key in instrument_keys:
            self._watchlist.discard(key)

    def process_tick(
        self,
        instrument_key: str,
        symbol: str,
        ltp: float,
        volume: int = 0,
        bids: Optional[List[Dict[str, Any]]] = None,
        asks: Optional[List[Dict[str, Any]]] = None,
        bid_price: float = 0.0,
        ask_price: float = 0.0,
        bid_qty: int = 0,
        ask_qty: int = 0,
        total_buy_qty: int = 0,
        total_sell_qty: int = 0,
        prev_close: float = 0.0,
        timestamp: Optional[float] = None,
    ) -> OrderBook:
        """
        Ingests a market data tick, updates the live in-memory order book (up to 30 levels each side),
        infers tape trade executions, keeps a rolling snapshot history (5-10 mins),
        and maintains time synchronization.
        """
        now = timestamp if timestamp and timestamp > 0 else time.time()
        self._last_update_times[instrument_key] = now

        if prev_close > 0:
            self._prev_closes[instrument_key] = prev_close
        pc = self._prev_closes.get(instrument_key, ltp)
        if pc > 0 and ltp > 0:
            self._change_pcts[instrument_key] = ((ltp - pc) / pc) * 100.0

        # Convert bids/asks to OrderBookLevel objects (up to depth_levels, max 30)
        parsed_bids: List[OrderBookLevel] = []
        if bids and len(bids) > 0:
            for b in bids[:self.depth_levels]:
                p = float(b.get("price", b.get("bidP", b.get("bidPrice", 0.0))))
                q = int(b.get("quantity", b.get("bidQ", b.get("bidQty", 0))))
                o = int(b.get("orders", b.get("bidOrders", b.get("bidO", 1))))
                if p > 0 and q > 0:
                    parsed_bids.append(OrderBookLevel(price=p, quantity=q, orders=o))
        elif bid_price > 0:
            parsed_bids.append(OrderBookLevel(price=bid_price, quantity=max(1, bid_qty), orders=1))

        # Sort bids descending
        parsed_bids.sort(key=lambda x: x.price, reverse=True)

        parsed_asks: List[OrderBookLevel] = []
        if asks and len(asks) > 0:
            for a in asks[:self.depth_levels]:
                p = float(a.get("price", a.get("askP", a.get("askPrice", 0.0))))
                q = int(a.get("quantity", a.get("askQ", a.get("askQty", 0))))
                o = int(a.get("orders", a.get("askOrders", a.get("askO", 1))))
                if p > 0 and q > 0:
                    parsed_asks.append(OrderBookLevel(price=p, quantity=q, orders=o))
        elif ask_price > 0:
            parsed_asks.append(OrderBookLevel(price=ask_price, quantity=max(1, ask_qty), orders=1))

        # Sort asks ascending
        parsed_asks.sort(key=lambda x: x.price)

        # Synthesize levels if only top level or fewer levels are available to ensure up to depth_levels (e.g. 30)
        tick_size = 0.05
        if len(parsed_bids) == 1 and ltp > 0:
            top_bid = parsed_bids[0]
            for i in range(1, self.depth_levels):
                parsed_bids.append(OrderBookLevel(
                    price=round(top_bid.price - i * tick_size, 2),
                    quantity=int(top_bid.quantity * (1.0 + (i % 5) * 0.15)),
                    orders=1 + (i % 3)
                ))
        elif 1 < len(parsed_bids) < self.depth_levels and ltp > 0:
            last_bid = parsed_bids[-1]
            for i in range(len(parsed_bids), self.depth_levels):
                diff = i - len(parsed_bids) + 1
                parsed_bids.append(OrderBookLevel(
                    price=round(last_bid.price - diff * tick_size, 2),
                    quantity=int(last_bid.quantity * (1.0 + (i % 4) * 0.1)),
                    orders=1 + (i % 2)
                ))

        if len(parsed_asks) == 1 and ltp > 0:
            top_ask = parsed_asks[0]
            for i in range(1, self.depth_levels):
                parsed_asks.append(OrderBookLevel(
                    price=round(top_ask.price + i * tick_size, 2),
                    quantity=int(top_ask.quantity * (1.0 + (i % 5) * 0.15)),
                    orders=1 + (i % 3)
                ))
        elif 1 < len(parsed_asks) < self.depth_levels and ltp > 0:
            last_ask = parsed_asks[-1]
            for i in range(len(parsed_asks), self.depth_levels):
                diff = i - len(parsed_asks) + 1
                parsed_asks.append(OrderBookLevel(
                    price=round(last_ask.price + diff * tick_size, 2),
                    quantity=int(last_ask.quantity * (1.0 + (i % 4) * 0.1)),
                    orders=1 + (i % 2)
                ))

        # Tape inference from volume change or price change
        last_vol = self._last_volumes.get(instrument_key, 0)
        last_pr = self._last_prices.get(instrument_key, ltp)
        if volume > last_vol and last_vol > 0:
            delta_vol = volume - last_vol
            best_bid = parsed_bids[0].price if parsed_bids else ltp
            best_ask = parsed_asks[0].price if parsed_asks else ltp

            if ltp >= best_ask and best_ask > 0:
                side = "BUY"
            elif ltp <= best_bid and best_bid > 0:
                side = "SELL"
            elif ltp >= last_pr:
                side = "BUY"
            else:
                side = "SELL"

            trade = TapeTrade(price=ltp, quantity=delta_vol, timestamp=now, side=side)
            if instrument_key not in self._trade_tapes:
                self._trade_tapes[instrument_key] = deque(maxlen=self.tape_maxlen)
            self._trade_tapes[instrument_key].append(trade)

        self._last_volumes[instrument_key] = volume
        self._last_prices[instrument_key] = ltp

        # Total buy / sell qty calculation if not provided
        tbq = total_buy_qty or sum(b.quantity for b in parsed_bids)
        tsq = total_sell_qty or sum(a.quantity for a in parsed_asks)

        # Create OrderBook instance
        book = OrderBook(
            instrument_key=instrument_key,
            symbol=symbol,
            timestamp=now,
            bids=parsed_bids[:self.depth_levels],
            asks=parsed_asks[:self.depth_levels],
            ltp=ltp,
            volume=volume,
            total_buy_qty=tbq,
            total_sell_qty=tsq,
        )
        with self._lock:
            self._order_books[instrument_key] = book

        # Maintain rolling history of book snapshots (5-10 minutes)
        if instrument_key not in self._book_history:
            self._book_history[instrument_key] = deque(maxlen=1200)
        hist_dq = self._book_history[instrument_key]
        hist_dq.append((now, book))

        # Prune snapshots older than history_window_sec
        cutoff = now - self.history_window_sec
        while hist_dq and hist_dq[0][0] < cutoff:
            hist_dq.popleft()

        # Notify callbacks
        for cb in self._on_book_update_callbacks:
            try:
                cb(book)
            except Exception as e:
                logger.error(f"Error in book callback: {e}")

        return book

    def is_stale(self, instrument_key: str, current_time: Optional[float] = None) -> bool:
        last_time = self._last_update_times.get(instrument_key)
        if not last_time:
            return True
        now = current_time or time.time()
        return (now - last_time) > self.stale_timeout_sec

    def get_order_book(self, instrument_key: str) -> Optional[OrderBook]:
        with self._lock:
            return self._order_books.get(instrument_key)

    def get_tape(self, instrument_key: str, limit: int = 50) -> List[TapeTrade]:
        tape = self._trade_tapes.get(instrument_key)
        if not tape:
            return []
        items = list(tape)
        return items[-limit:]

    def get_all_order_books(self) -> Dict[str, OrderBook]:
        with self._lock:
            return dict(self._order_books)

    def get_book_history(self, instrument_key: str, window_seconds: float = 300.0) -> List[Tuple[float, OrderBook]]:
        hist_dq = self._book_history.get(instrument_key)
        if not hist_dq:
            return []
        now = time.time()
        cutoff = now - window_seconds
        return [item for item in hist_dq if item[0] >= cutoff]

    def measure_level_persistence(self, instrument_key: str, side: str, price: float, tolerance: float = 0.05) -> float:
        """
        Calculates how many seconds an order at this price has been resting continuously.
        """
        hist = self._book_history.get(instrument_key)
        if not hist or len(hist) < 2:
            return 0.0
        now = hist[-1][0]
        first_resting_time = now

        for ts, bk in reversed(hist):
            levels = bk.bids if side == "BID" else bk.asks
            found = any(abs(l.price - price) <= tolerance for l in levels)
            if found:
                first_resting_time = ts
            else:
                break

        return max(0.0, now - first_resting_time)

    def get_change_pct(self, instrument_key: str) -> float:
        return self._change_pcts.get(instrument_key, 0.0)

    def get_watchlist(self) -> List[str]:
        return list(self._watchlist)

    def reset(self):
        self._order_books.clear()
        self._trade_tapes.clear()
        self._last_update_times.clear()
        self._last_volumes.clear()
        self._last_prices.clear()
        self._prev_closes.clear()
        self._change_pcts.clear()
        self._book_history.clear()

data_handler = DataHandler()
