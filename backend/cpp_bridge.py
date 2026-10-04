import os
import ctypes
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

# Locate market_engine.dll
DLL_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "cpp_engine", "market_engine.dll")
)

if not os.path.exists(DLL_PATH):
    raise FileNotFoundError(f"market_engine.dll not found at: {DLL_PATH}")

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
    def __init__(self, dll_path: str = DLL_PATH):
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

# Singleton engine instance
engine = CppMarketEngine()

if __name__ == "__main__":
    print("Testing C++ Engine Bridge...")
    engine.register_instrument("NSE_EQ|INE785M01021", "PCJEWELLER", 150.0)
    print("Initial:", engine.get_snapshot("NSE_EQ|INE785M01021"))

    # Send a tick
    engine.process_tick(
        instrument_key="NSE_EQ|INE785M01021",
        symbol="PCJEWELLER",
        ltp=157.5,
        prev_close=150.0,
        volume=1250000,
        bid_price=157.45,
        ask_price=157.55,
    )
    snap = engine.get_snapshot("NSE_EQ|INE785M01021")
    print("After Tick:", snap)
    assert snap["change"] == 7.5
    assert snap["change_pct"] == 5.0
    assert snap["price_direction"] == 1
    print("[SUCCESS] C++ Market Engine Bridge verified perfectly!")

