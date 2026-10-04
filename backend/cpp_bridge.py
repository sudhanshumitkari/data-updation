import os
import sys
import ctypes
import platform
import logging
from ctypes import (
    Structure,
    c_char,
    c_double,
    c_uint64,
    c_uint32,
    c_int32,
    c_char_p,
    POINTER,
    byref,
)
from typing import List, Dict, Optional, Any

logger = logging.getLogger("cpp_bridge")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# Structure packing = 1 matching #pragma pack(push, 1) in engine.h
class MarketSnapshot(Structure):
    _pack_ = 1
    _fields_ = [
        ("instrument_key", c_char * 64),
        ("symbol", c_char * 32),
        ("ltp", c_double),
        ("prev_close", c_double),
        ("open", c_double),
        ("high", c_double),
        ("low", c_double),
        ("close", c_double),
        ("change", c_double),
        ("change_pct", c_double),
        ("volume", c_uint64),
        ("bid_price", c_double),
        ("ask_price", c_double),
        ("bid_qty", c_uint32),
        ("ask_qty", c_uint32),
        ("last_trade_time", c_uint64),
        ("update_count", c_uint64),
        ("price_direction", c_int32),
    ]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "instrument_key": self.instrument_key.decode("utf-8", errors="ignore").strip("\x00"),
            "symbol": self.symbol.decode("utf-8", errors="ignore").strip("\x00"),
            "ltp": round(self.ltp, 2),
            "prev_close": round(self.prev_close, 2),
            "open": round(self.open, 2),
            "high": round(self.high, 2),
            "low": round(self.low, 2),
            "close": round(self.close, 2),
            "change": round(self.change, 2),
            "change_pct": round(self.change_pct, 2),
            "volume": int(self.volume),
            "bid_price": round(self.bid_price, 2),
            "ask_price": round(self.ask_price, 2),
            "bid_qty": int(self.bid_qty),
            "ask_qty": int(self.ask_qty),
            "last_trade_time": int(self.last_trade_time),
            "update_count": int(self.update_count),
            "price_direction": int(self.price_direction),
        }

class RawTick(Structure):
    _pack_ = 1
    _fields_ = [
        ("instrument_key", c_char_p),
        ("symbol", c_char_p),
        ("ltp", c_double),
        ("prev_close", c_double),
        ("open", c_double),
        ("high", c_double),
        ("low", c_double),
        ("close", c_double),
        ("volume", c_uint64),
        ("bid_price", c_double),
        ("ask_price", c_double),
        ("bid_qty", c_uint32),
        ("ask_qty", c_uint32),
        ("timestamp_ms", c_uint64),
    ]

class CppMarketEngine:
    def __init__(self, dll_path: str):
        self._dll = ctypes.CDLL(dll_path)

        # Declare C API signatures
        self._dll.engine_init.argtypes = []
        self._dll.engine_init.restype = None

        self._dll.engine_register_instrument.argtypes = [c_char_p, c_char_p, c_double]
        self._dll.engine_register_instrument.restype = None

        self._dll.engine_process_tick.argtypes = [POINTER(RawTick)]
        self._dll.engine_process_tick.restype = None

        self._dll.engine_get_snapshot_count.argtypes = []
        self._dll.engine_get_snapshot_count.restype = c_int32

        self._dll.engine_get_all_snapshots.argtypes = [POINTER(MarketSnapshot), c_int32]
        self._dll.engine_get_all_snapshots.restype = c_int32

        self._dll.engine_get_snapshot.argtypes = [c_char_p, POINTER(MarketSnapshot)]
        self._dll.engine_get_snapshot.restype = c_int32

        self._dll.engine_reset.argtypes = []
        self._dll.engine_reset.restype = None

        self._dll.engine_init()

    def register_instrument(self, key: str, symbol: str, prev_close: float = 100.0):
        self._dll.engine_register_instrument(
            key.encode("utf-8"),
            symbol.encode("utf-8"),
            c_double(prev_close),
        )

    def process_tick(
        self,
        instrument_key: str,
        symbol: str = "",
        ltp: float = 0.0,
        prev_close: float = 0.0,
        open_: float = 0.0,
        high: float = 0.0,
        low: float = 0.0,
        close: float = 0.0,
        volume: int = 0,
        bid_price: float = 0.0,
        ask_price: float = 0.0,
        bid_qty: int = 0,
        ask_qty: int = 0,
        timestamp_ms: int = 0,
    ):
        tick = RawTick()
        tick.instrument_key = instrument_key.encode("utf-8")
        tick.symbol = symbol.encode("utf-8") if symbol else b""
        tick.ltp = c_double(ltp)
        tick.prev_close = c_double(prev_close)
        tick.open = c_double(open_)
        tick.high = c_double(high)
        tick.low = c_double(low)
        tick.close = c_double(close)
        tick.volume = c_uint64(volume)
        tick.bid_price = c_double(bid_price)
        tick.ask_price = c_double(ask_price)
        tick.bid_qty = c_uint32(bid_qty)
        tick.ask_qty = c_uint32(ask_qty)
        tick.timestamp_ms = c_uint64(timestamp_ms)

        self._dll.engine_process_tick(byref(tick))

    def get_snapshot_count(self) -> int:
        return self._dll.engine_get_snapshot_count()

    def get_all_snapshots(self) -> List[Dict[str, Any]]:
        count = self._dll.engine_get_snapshot_count()
        if count <= 0:
            return []

        buffer_array = (MarketSnapshot * count)()
        actual_count = self._dll.engine_get_all_snapshots(buffer_array, count)
        return [buffer_array[i].to_dict() for i in range(actual_count)]

    def get_snapshot(self, instrument_key: str) -> Optional[Dict[str, Any]]:
        snap = MarketSnapshot()
        res = self._dll.engine_get_snapshot(instrument_key.encode("utf-8"), byref(snap))
        if res == 1:
            return snap.to_dict()
        return None

    def reset(self):
        self._dll.engine_reset()


class PythonMarketEngine:
    """High-performance in-memory pure Python engine used on Linux/Cloud hosts or when C++ binary is absent."""
    def __init__(self):
        self.snapshots: Dict[str, Dict[str, Any]] = {}

    def register_instrument(self, key: str, symbol: str, prev_close: float = 100.0):
        if key not in self.snapshots:
            self.snapshots[key] = {
                "instrument_key": key,
                "symbol": symbol,
                "ltp": 0.0,
                "prev_close": round(float(prev_close), 2),
                "open": 0.0,
                "high": 0.0,
                "low": 0.0,
                "close": 0.0,
                "change": 0.0,
                "change_pct": 0.0,
                "volume": 0,
                "bid_price": 0.0,
                "ask_price": 0.0,
                "bid_qty": 0,
                "ask_qty": 0,
                "last_trade_time": 0,
                "update_count": 0,
                "price_direction": 0,
            }

    def process_tick(
        self,
        instrument_key: str,
        symbol: str = "",
        ltp: float = 0.0,
        prev_close: float = 0.0,
        open_: float = 0.0,
        high: float = 0.0,
        low: float = 0.0,
        close: float = 0.0,
        volume: int = 0,
        bid_price: float = 0.0,
        ask_price: float = 0.0,
        bid_qty: int = 0,
        ask_qty: int = 0,
        timestamp_ms: int = 0,
    ):
        snap = self.snapshots.get(instrument_key)
        if not snap:
            self.register_instrument(instrument_key, symbol, prev_close)
            snap = self.snapshots[instrument_key]

        prev_ltp = snap["ltp"]
        if symbol:
            snap["symbol"] = symbol
        if ltp > 0:
            snap["ltp"] = round(float(ltp), 2)
            if prev_ltp > 0:
                if ltp > prev_ltp:
                    snap["price_direction"] = 1
                elif ltp < prev_ltp:
                    snap["price_direction"] = -1
                else:
                    snap["price_direction"] = 0

        if prev_close > 0:
            snap["prev_close"] = round(float(prev_close), 2)
        if open_ > 0:
            snap["open"] = round(float(open_), 2)
        if high > 0:
            snap["high"] = round(float(high), 2)
        if low > 0:
            snap["low"] = round(float(low), 2)
        if close > 0:
            snap["close"] = round(float(close), 2)
        if volume > 0:
            snap["volume"] = int(volume)
        if bid_price > 0:
            snap["bid_price"] = round(float(bid_price), 2)
        if ask_price > 0:
            snap["ask_price"] = round(float(ask_price), 2)
        if bid_qty > 0:
            snap["bid_qty"] = int(bid_qty)
        if ask_qty > 0:
            snap["ask_qty"] = int(ask_qty)
        if timestamp_ms > 0:
            snap["last_trade_time"] = int(timestamp_ms)

        pc = snap["prev_close"]
        curr_ltp = snap["ltp"]
        if pc > 0 and curr_ltp > 0:
            chg = round(curr_ltp - pc, 2)
            snap["change"] = chg
            snap["change_pct"] = round((chg / pc) * 100.0, 2)

        snap["update_count"] += 1

    def get_snapshot_count(self) -> int:
        return len(self.snapshots)

    def get_all_snapshots(self) -> List[Dict[str, Any]]:
        return list(self.snapshots.values())

    def get_snapshot(self, instrument_key: str) -> Optional[Dict[str, Any]]:
        return self.snapshots.get(instrument_key)

    def reset(self):
        self.snapshots.clear()


def create_market_engine():
    """Dynamically loads C++ engine if available on Windows or Linux; falls back gracefully to pure Python engine."""
    system = platform.system().lower()
    base_dir = os.path.dirname(__file__)

    if system == "windows":
        dll_path = os.path.abspath(os.path.join(base_dir, "..", "cpp_engine", "market_engine.dll"))
        if os.path.exists(dll_path):
            try:
                eng = CppMarketEngine(dll_path)
                logger.info(f"Loaded Native C++ Market Engine DLL: {dll_path}")
                return eng
            except Exception as e:
                logger.warning(f"Could not load native Windows DLL ({e}). Using Python engine.")
    elif system == "linux":
        candidates = [
            os.path.abspath(os.path.join(base_dir, "..", "cpp_engine", "market_engine.so")),
            os.path.abspath(os.path.join(base_dir, "..", "cpp_engine", "libmarket_engine.so")),
        ]
        for path in candidates:
            if os.path.exists(path):
                try:
                    eng = CppMarketEngine(path)
                    logger.info(f"Loaded Native Linux Shared Library: {path}")
                    return eng
                except Exception as e:
                    logger.warning(f"Could not load native Linux binary at {path} ({e}).")

    logger.info("Using Pure Python High-Speed In-Memory Market Engine (Cross-Platform / Cloud Ready).")
    return PythonMarketEngine()


# Singleton engine instance
engine = create_market_engine()
