import os
import json
import time
import threading
from typing import List, Dict, Any, Optional

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
ORDERS_FILE = os.path.join(DATA_DIR, "orders.json")
ACCOUNTS_FILE = os.path.join(DATA_DIR, "accounts.json")

class OrdersManager:
    """Thread-safe persistent JSON store for orders and user paper trading accounts."""
    
    def __init__(self):
        self._lock = threading.Lock()
        os.makedirs(DATA_DIR, exist_ok=True)
        self._init_files()

    def _init_files(self):
        if not os.path.exists(ORDERS_FILE):
            with open(ORDERS_FILE, "w", encoding="utf-8") as f:
                json.dump([], f)
        if not os.path.exists(ACCOUNTS_FILE):
            with open(ACCOUNTS_FILE, "w", encoding="utf-8") as f:
                json.dump({}, f)

    def _read_orders(self) -> List[Dict[str, Any]]:
        try:
            with open(ORDERS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return []

    def _write_orders(self, orders: List[Dict[str, Any]]):
        with open(ORDERS_FILE, "w", encoding="utf-8") as f:
            json.dump(orders, f, indent=2)

    def _read_accounts(self) -> Dict[str, Any]:
        try:
            with open(ACCOUNTS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def _write_accounts(self, accounts: Dict[str, Any]):
        with open(ACCOUNTS_FILE, "w", encoding="utf-8") as f:
            json.dump(accounts, f, indent=2)

    def get_orders(self, email: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._lock:
            orders = self._read_orders()
            if email:
                clean_email = email.strip().lower()
                return [o for o in orders if o.get("user_email", "").strip().lower() == clean_email]
            return orders

    def add_order(self, order_data: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            orders = self._read_orders()
            # Ensure id, timestamp, status
            if not order_data.get("id"):
                order_data["id"] = f"ord-{int(time.time() * 1000)}"
            if not order_data.get("created_at"):
                order_data["created_at"] = int(time.time() * 1000)
            if not order_data.get("status"):
                order_data["status"] = "OPEN" if order_data.get("order_type") == "MARKET" else "PENDING"
            
            # Avoid duplicates
            existing_idx = next((i for i, o in enumerate(orders) if o.get("id") == order_data["id"]), None)
            if existing_idx is not None:
                orders[existing_idx] = order_data
            else:
                orders.insert(0, order_data)

            # Limit history to 500 recent orders
            orders = orders[:500]
            self._write_orders(orders)
            return order_data

    def close_order(self, order_id: str, exit_price: float, exit_reason: str = "MANUAL_EXIT") -> Optional[Dict[str, Any]]:
        with self._lock:
            orders = self._read_orders()
            for o in orders:
                if o.get("id") == order_id:
                    o["status"] = "CLOSED"
                    o["exit_price"] = exit_price
                    o["exit_reason"] = exit_reason
                    o["closed_at"] = int(time.time() * 1000)
                    entry = float(o.get("entry_price", 0))
                    qty = float(o.get("quantity", 0))
                    side = o.get("side", "BUY")
                    if side == "BUY":
                        pnl = (exit_price - entry) * qty
                    else:
                        pnl = (entry - exit_price) * qty
                    o["pnl"] = round(pnl, 2)
                    self._write_orders(orders)
                    return o
            return None

    def cancel_order(self, order_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            orders = self._read_orders()
            for o in orders:
                if o.get("id") == order_id:
                    o["status"] = "CANCELLED"
                    o["cancelled_at"] = int(time.time() * 1000)
                    self._write_orders(orders)
                    return o
            return None

    def get_account(self, email: str) -> Optional[Dict[str, Any]]:
        if not email:
            return None
        with self._lock:
            accounts = self._read_accounts()
            return accounts.get(email.strip().lower())

    def check_auto_exits(self, ltp_map: Dict[str, float]) -> List[Dict[str, Any]]:
        """Evaluates all open paper orders against incoming market prices for target and stop-loss hits."""
        closed_trades = []
        with self._lock:
            orders = self._read_orders()
            updated = False
            accounts = self._read_accounts()
            accounts_updated = False

            for o in orders:
                if o.get("status") != "OPEN":
                    continue
                sym = o.get("symbol")
                inst_key = o.get("instrument_key")
                ltp = ltp_map.get(inst_key) or ltp_map.get(sym)
                if not ltp or ltp <= 0:
                    continue

                side = o.get("side", "BUY")
                target = float(o.get("target_price") or 0)
                stop = float(o.get("stop_loss") or 0)
                exit_reason = None

                if side == "BUY":
                    if target > 0 and ltp >= target:
                        exit_reason = "TARGET_HIT"
                    elif stop > 0 and ltp <= stop:
                        exit_reason = "STOP_LOSS_HIT"
                elif side == "SELL":
                    if target > 0 and ltp <= target:
                        exit_reason = "TARGET_HIT"
                    elif stop > 0 and ltp >= stop:
                        exit_reason = "STOP_LOSS_HIT"

                if exit_reason:
                    o["status"] = "CLOSED"
                    o["exit_price"] = ltp
                    o["exit_reason"] = exit_reason
                    o["closed_at"] = int(time.time() * 1000)
                    entry = float(o.get("entry_price", 0))
                    qty = float(o.get("quantity", 0))
                    pnl = (ltp - entry) * qty if side == "BUY" else (entry - ltp) * qty
                    o["pnl"] = round(pnl, 2)
                    closed_trades.append(o)
                    updated = True

                    # Also update user's paper trading account if registered
                    user_email = o.get("user_email", "").strip().lower()
                    if user_email and user_email in accounts:
                        acct = accounts[user_email]
                        acct["positions"] = [p for p in acct.get("positions", []) if p.get("id") != o.get("id")]
                        acct["closed_trades"] = [o] + acct.get("closed_trades", [])
                        acct["balance"] = round(acct.get("balance", 0) + pnl, 2)
                        accounts_updated = True

            if updated:
                self._write_orders(orders)
            if accounts_updated:
                self._write_accounts(accounts)

        return closed_trades

orders_manager = OrdersManager()
