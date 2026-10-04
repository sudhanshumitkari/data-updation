import os
import sys
import time
import json
import uuid
import ssl
import logging
import threading
import requests
from typing import List, Dict, Optional, Callable, Any

sys.path.insert(0, os.path.dirname(__file__))

import websocket
from google.protobuf import json_format
import upstox_client.feeder.proto.MarketDataFeedV3_pb2 as pb_v3

from instruments_parser import parse_instruments
from cpp_bridge import engine

logger = logging.getLogger("upstox_streamer")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

CHUNK_SIZE = 100  # Subscribe in batches of 100 instruments to respect socket limits

class UpstoxMarketStreamer:
    def __init__(self):
        self.access_token: str = ""
        self.ws: Optional[websocket.WebSocketApp] = None
        self.ws_thread: Optional[threading.Thread] = None
        self.is_connected: bool = False
        self.connection_error: str = ""
        self.listeners: List[Callable[[List[dict]], None]] = []
        self._reconnect_enabled: bool = True
        self._current_mode: str = "full"

        # Ticks counter
        self.tick_count = 0
        self.ticks_per_sec = 0
        self._last_tick_sec = time.time()
        self._ticks_in_sec = 0

        # Load instruments from INSTRUMENTS.csv
        self.instruments = parse_instruments()
        self.instruments_map: Dict[str, dict] = {
            item["instrument_key"]: item for item in self.instruments
        }

        # Initialize instruments in C++ engine with 0.0 baseline (only authentic data)
        self._init_cpp_engine()

    def _init_cpp_engine(self):
        logger.info(f"Registering {len(self.instruments)} instruments into C++ engine...")
        engine.reset()
        for item in self.instruments:
            engine.register_instrument(
                item["instrument_key"],
                item["symbol"],
                0.0
            )
        logger.info("C++ engine initialized with all instruments (awaiting live Upstox ticks).")

    def add_listener(self, callback: Callable[[List[dict]], None]):
        self.listeners.append(callback)

    def remove_listener(self, callback: Callable[[List[dict]], None]):
        if callback in self.listeners:
            self.listeners.remove(callback)

    def _notify_listeners(self, snapshots: List[dict]):
        self.tick_count += len(snapshots)
        self._ticks_in_sec += len(snapshots)
        now = time.time()
        if now - self._last_tick_sec >= 1.0:
            self.ticks_per_sec = self._ticks_in_sec
            self._ticks_in_sec = 0
            self._last_tick_sec = now

        for cb in self.listeners:
            try:
                cb(snapshots)
            except Exception as e:
                logger.error(f"Error in listener callback: {e}")

    # ==========================================
    # Token Sanitizer & Type Checker
    # ==========================================
    @staticmethod
    def sanitize_token(token: str) -> str:
        t = (token or "").strip().strip('"').strip("'")
        if t.lower().startswith("bearer "):
            t = t[7:].strip()
        return t

    # ==========================================
    # Upstox WebSocket Feed Authorization & Connect
    # ==========================================
    def connect_upstox(self, raw_token: str, mode: str = "full") -> Dict[str, Any]:
        token = self.sanitize_token(raw_token)
        if not token:
            self.connection_error = "Access Token is empty. Please enter your Upstox Access Token."
            return {"status": "error", "message": self.connection_error}

        # Check for common mistake: user entering API Key / Client ID instead of OAuth Access Token
        if not token.startswith("eyJ") and len(token) < 100:
            self.connection_error = (
                "The key entered looks like an Upstox API Key / Client ID (UUID), NOT an OAuth Access Token. "
                "Upstox WebSocket requires a daily OAuth Access Token (a long string starting with 'eyJ...'). "
                "Please generate today's Access Token from the Upstox Developer Portal."
            )
            logger.warning(self.connection_error)
            return {"status": "error", "message": self.connection_error}

        # Disconnect existing connection
        self.disconnect_upstox()

        self.access_token = token
        self.connection_error = ""
        self._reconnect_enabled = True
        self._current_mode = mode

        # Step 1: Authorize with Upstox API to obtain authorizedRedirectUri
        logger.info("Authorizing market data feed with Upstox API...")
        auth_url = "https://api.upstox.com/v3/feed/market-data-feed/authorize"
        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json"
        }

        try:
            resp = requests.get(auth_url, headers=headers, timeout=10)
            if resp.status_code != 200:
                # Try v2 fallback
                auth_url_v2 = "https://api.upstox.com/v2/feed/market-data-feed/authorize"
                resp = requests.get(auth_url_v2, headers=headers, timeout=10)

            if resp.status_code == 401:
                try:
                    err_json = resp.json()
                    err_msgs = [e.get("message", "") for e in err_json.get("errors", [])]
                    detail = " - ".join(filter(None, err_msgs))
                except Exception:
                    detail = resp.text

                self.connection_error = (
                    f"Upstox 401 Unauthorized: {detail or 'Invalid or expired token'}. "
                    "Note: Upstox access tokens expire daily. Please generate a fresh Access Token "
                    "from https://account.upstox.com/developer/apps"
                )
                logger.error(self.connection_error)
                return {"status": "error", "message": self.connection_error}

            if resp.status_code != 200:
                self.connection_error = f"Upstox API Error (HTTP {resp.status_code}): {resp.text}"
                logger.error(self.connection_error)
                return {"status": "error", "message": self.connection_error}

            data = resp.json().get("data", {})
            redirect_uri = data.get("authorizedRedirectUri")
            if not redirect_uri:
                self.connection_error = "Upstox response did not contain authorizedRedirectUri"
                logger.error(self.connection_error)
                return {"status": "error", "message": self.connection_error}

            logger.info("Received authorized WebSocket redirect URI. Connecting WebSocket...")

            # Step 2: Connect WebSocketApp to authorizedRedirectUri
            def _on_open(ws):
                logger.info("Upstox WebSocket connected successfully!")
                self.is_connected = True
                self.connection_error = ""

                # Subscribe to all 831 instruments in chunks of 100
                all_keys = [inst["instrument_key"] for inst in self.instruments]
                for i in range(0, len(all_keys), CHUNK_SIZE):
                    chunk = all_keys[i:i + CHUNK_SIZE]
                    sub_payload = {
                        "guid": str(uuid.uuid4()),
                        "method": "sub",
                        "data": {
                            "instrumentKeys": chunk,
                            "mode": mode.lower()
                        }
                    }
                    try:
                        time.sleep(0.04)
                        ws.send(json.dumps(sub_payload).encode('utf-8'), opcode=websocket.ABNF.OPCODE_BINARY)
                        logger.info(f"Subscribed chunk of {len(chunk)} instruments ({i + len(chunk)}/{len(all_keys)})")
                    except Exception as sub_err:
                        logger.warning(f"Error sending subscription chunk: {sub_err}")

            def _on_message(ws, message):
                self._handle_raw_feed_message(message)

            def _on_error(ws, error):
                err_str = str(error)
                logger.error(f"Upstox WebSocket error: {err_str}")
                self.connection_error = err_str

            def _on_close(ws, close_status_code, close_msg):
                logger.info(f"Upstox WebSocket closed: code={close_status_code}, msg={close_msg}")
                self.is_connected = False
                if self._reconnect_enabled and self.access_token:
                    logger.info("Upstox connection closed unexpectedly. Scheduling auto-reconnection in 5 seconds...")
                    reconnect_timer = threading.Timer(5.0, self._reconnect)
                    reconnect_timer.daemon = True
                    reconnect_timer.start()

            sslopt = {
                "cert_reqs": ssl.CERT_NONE,
                "check_hostname": False,
            }

            self.ws = websocket.WebSocketApp(
                redirect_uri,
                on_open=_on_open,
                on_message=_on_message,
                on_error=_on_error,
                on_close=_on_close,
            )

            self.ws_thread = threading.Thread(
                target=self.ws.run_forever,
                kwargs={"sslopt": sslopt},
                daemon=True
            )
            self.ws_thread.start()
            self.is_connected = True
            return {"status": "success", "message": "Upstox WebSocket connected successfully!"}

        except Exception as e:
            err_msg = str(e)
            logger.error(f"Error during Upstox connection setup: {err_msg}")
            self.is_connected = False
            self.connection_error = err_msg
            return {"status": "error", "message": err_msg}

    def change_mode(self, instrument_keys: List[str], mode: str = "full_d30"):
        """Dynamically updates the subscription mode for given instruments (e.g. to full_d30 for deep depth)."""
        if not self.ws or not self.is_connected or not instrument_keys:
            return
        payload = {
            "guid": str(uuid.uuid4()),
            "method": "change_mode",
            "data": {
                "instrumentKeys": instrument_keys,
                "mode": mode.lower()
            }
        }
        try:
            self.ws.send(json.dumps(payload).encode('utf-8'), opcode=websocket.ABNF.OPCODE_BINARY)
            logger.info(f"Sent change_mode ({mode}) for {len(instrument_keys)} instruments")
        except Exception as e:
            logger.warning(f"Error sending change_mode: {e}")

    def _handle_raw_feed_message(self, message):
        """Decodes Protobuf binary frame and updates C++ engine."""
        try:
            feed_response = pb_v3.FeedResponse()
            feed_response.ParseFromString(message)
            data_dict = json_format.MessageToDict(feed_response)

            feeds = data_dict.get("feeds", {})
            if not feeds:
                return

            updated_snapshots = []
            now_ms = int(time.time() * 1000)

            for key, feed_data in feeds.items():
                inst_meta = self.instruments_map.get(key, {})
                symbol = inst_meta.get("symbol", key)

                ltp = 0.0
                prev_close = 0.0
                open_ = 0.0
                high = 0.0
                low = 0.0
                close = 0.0
                volume = 0
                bid_price = 0.0
                ask_price = 0.0
                bid_qty = 0
                ask_qty = 0
                timestamp_ms = now_ms

                # LTPC mode
                if "ltpc" in feed_data:
                    ltpc = feed_data["ltpc"]
                    ltp = float(ltpc.get("ltp", 0.0))
                    close = float(ltpc.get("cp", 0.0))
                    prev_close = close
                    timestamp_ms = int(ltpc.get("ltt", timestamp_ms))

                # FullFeed mode
                if "fullFeed" in feed_data:
                    ff = feed_data["fullFeed"]
                    mff = ff.get("marketFF", {})
                    if mff:
                        ltpc = mff.get("ltpc", {})
                        if ltpc:
                            ltp = float(ltpc.get("ltp", ltp))
                            close = float(ltpc.get("cp", close))
                            prev_close = close
                            timestamp_ms = int(ltpc.get("ltt", timestamp_ms))

                        volume = int(mff.get("vtt", 0))

                        # OHLC
                        ohlc_list = mff.get("marketOHLC", {}).get("ohlc", [])
                        if ohlc_list:
                            daily = ohlc_list[0]
                            open_ = float(daily.get("open", 0.0))
                            high = float(daily.get("high", 0.0))
                            low = float(daily.get("low", 0.0))
                            close = float(daily.get("close", close))

                        # Market depth
                        quotes = mff.get("marketLevel", {}).get("bidAskQuote", [])
                        if quotes:
                            best = quotes[0]
                            bid_price = float(best.get("bidP", best.get("bidPrice", 0.0)))
                            ask_price = float(best.get("askP", best.get("askPrice", 0.0)))
                            bid_qty = int(best.get("bidQ", best.get("bidQty", 0)))
                            ask_qty = int(best.get("askQ", best.get("askQty", 0)))

                # FirstLevelWithGreeks fallback
                if "firstLevelWithGreeks" in feed_data:
                    fl = feed_data["firstLevelWithGreeks"]
                    if "firstDepth" in fl:
                        fd = fl["firstDepth"]
                        bid_price = float(fd.get("bidP", fd.get("bidPrice", bid_price)))
                        ask_price = float(fd.get("askP", fd.get("askPrice", ask_price)))
                        bid_qty = int(fd.get("bidQ", fd.get("bidQty", bid_qty)))
                        ask_qty = int(fd.get("askQ", fd.get("askQty", ask_qty)))

                # Process through C++ engine
                engine.process_tick(
                    instrument_key=key,
                    symbol=symbol,
                    ltp=ltp,
                    prev_close=prev_close,
                    open_=open_,
                    high=high,
                    low=low,
                    close=close,
                    volume=volume,
                    bid_price=bid_price,
                    ask_price=ask_price,
                    bid_qty=bid_qty,
                    ask_qty=ask_qty,
                    timestamp_ms=timestamp_ms,
                )

                snap = engine.get_snapshot(key)
                if snap:
                    if quotes:
                        snap["depth"] = quotes
                    updated_snapshots.append(snap)

            if updated_snapshots:
                self._notify_listeners(updated_snapshots)

        except Exception as e:
            logger.error(f"Error handling Upstox Protobuf frame: {e}")

    def _reconnect(self):
        if self._reconnect_enabled and self.access_token and not self.is_connected:
            logger.info("Auto-reconnecting to Upstox market stream...")
            self.connect_upstox(self.access_token, mode=self._current_mode)

    def disconnect_upstox(self):
        self._reconnect_enabled = False
        if self.ws:
            try:
                self.ws.close()
            except Exception as e:
                logger.warning(f"Error closing WebSocket: {e}")
            self.ws = None
        self.is_connected = False

    def get_status(self) -> Dict[str, Any]:
        return {
            "is_connected": self.is_connected,
            "has_token": bool(self.access_token),
            "total_instruments": len(self.instruments),
            "ticks_per_sec": self.ticks_per_sec,
            "total_ticks": self.tick_count,
            "error": self.connection_error,
        }

# Global singleton
streamer = UpstoxMarketStreamer()
