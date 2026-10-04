import os
import sys
import json
import time
import asyncio
import logging
from typing import Set, Dict, Any, List, Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn
from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(__file__))

load_dotenv()

from instruments_parser import parse_instruments
from cpp_bridge import engine
from upstox_streamer import streamer
from quant.system import quant_system

logger = logging.getLogger("server")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# Global connected WebSockets
connected_clients: Set[WebSocket] = set()

# Pending tick updates buffer
pending_updates: Dict[str, dict] = {}
buffer_lock = asyncio.Lock()

def on_streamer_ticks(snapshots: List[dict]):
    """Thread-safe callback from streamer pushing updates into buffer."""
    for snap in snapshots:
        pending_updates[snap["instrument_key"]] = snap
    # Also forward to quant system for depth and signal processing
    quant_system.on_tick_batch(snapshots)

async def broadcast_quant_update(payload: dict):
    if not connected_clients:
        return
    text = json.dumps(payload)
    dead = set()
    for ws in connected_clients:
        try:
            await ws.send_text(text)
        except Exception:
            dead.add(ws)
    for ws in dead:
        connected_clients.discard(ws)

quant_system.add_broadcast_listener(broadcast_quant_update)

async def broadcast_worker():
    """Background task that broadcasts batched ticks to WebSockets every 80ms."""
    while True:
        try:
            await asyncio.sleep(0.08)
            if not connected_clients or not pending_updates:
                continue

            # Drain pending updates
            batch = list(pending_updates.values())
            pending_updates.clear()

            payload = json.dumps({
                "type": "ticks",
                "data": batch,
                "status": streamer.get_status(),
                "timestamp": int(time.time() * 1000)
            })

            # Broadcast to all clients
            dead_clients = set()
            for ws in connected_clients:
                try:
                    await ws.send_text(payload)
                except Exception:
                    dead_clients.add(ws)

            for ws in dead_clients:
                connected_clients.remove(ws)

        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Error in broadcast loop: {e}")

TOKEN_CACHE_FILE = os.path.join(os.path.dirname(__file__), "data", "upstox_token.json")

def load_persisted_token() -> str:
    try:
        if os.path.exists(TOKEN_CACHE_FILE):
            with open(TOKEN_CACHE_FILE, "r") as f:
                data = json.load(f)
                return data.get("access_token", "").strip()
    except Exception as e:
        logger.warning(f"Error reading persisted token: {e}")
    return ""

def save_persisted_token(token: str):
    try:
        os.makedirs(os.path.dirname(TOKEN_CACHE_FILE), exist_ok=True)
        with open(TOKEN_CACHE_FILE, "w") as f:
            json.dump({"access_token": token, "updated_at": int(time.time())}, f)
        logger.info("Upstox access token persisted for background continuous fetching.")
    except Exception as e:
        logger.warning(f"Error saving persisted token: {e}")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Register streamer listener
    streamer.add_listener(on_streamer_ticks)

    # Start quant system background analysis
    await quant_system.start()

    # Check for token: Priority: 1. Environment variable, 2. Persisted token file
    token_to_use = os.getenv("UPSTOX_ACCESS_TOKEN", "").strip() or load_persisted_token()
    if token_to_use:
        logger.info("Found active Upstox token. Connecting background stream to Upstox WebSocket...")
        streamer.connect_upstox(token_to_use)
    else:
        logger.info("No active token found yet. Ready to receive token via UI (/api/connect) or .env...")

    # Start background broadcaster
    worker_task = asyncio.create_task(broadcast_worker())

    yield

    # Teardown
    worker_task.cancel()
    await quant_system.stop()
    streamer.disconnect_upstox()

app = FastAPI(title="Upstox Continuous Market Feed", lifespan=lifespan)

# Allow CORS for React frontend (Vite dev server default: port 5173, 3000, Vercel, etc.)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ConnectRequest(BaseModel):
    access_token: str
    mode: str = "full"

@app.get("/health")
def health_check():
    """Liveness probe for cloud deployments (Render, Railway, Fly.io, AWS)."""
    return {
        "status": "ok",
        "service": "upstox-market-streamer",
        "timestamp": int(time.time() * 1000),
        "streamer": streamer.get_status()
    }

@app.get("/api/status")
def get_status():
    return streamer.get_status()

@app.get("/api/instruments")
def get_instruments():
    return streamer.instruments

@app.get("/api/snapshots")
def get_snapshots():
    return engine.get_all_snapshots()

@app.post("/api/connect")
def connect_upstox(req: ConnectRequest):
    token = req.access_token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Access token is required")
    res = streamer.connect_upstox(token, mode=req.mode)
    if res.get("status") == "error":
        raise HTTPException(status_code=400, detail=res.get("message"))
    save_persisted_token(token)
    return res

@app.post("/api/disconnect")
def disconnect_upstox():
    streamer.disconnect_upstox()
    return {"status": "success", "message": "Disconnected from Upstox."}

from orders_manager import orders_manager
from auth_manager import auth_manager

class ChangeModeRequest(BaseModel):
    instrument_keys: List[str]
    mode: str = "full_d30"

@app.post("/api/change_mode")
def change_mode_endpoint(req: ChangeModeRequest):
    streamer.change_mode(req.instrument_keys, mode=req.mode)
    return {"status": "success"}

async def broadcast_order_event(event_type: str, data: Any):
    """Broadcast an order event to all connected WebSocket clients."""
    if not connected_clients:
        return
    payload = json.dumps({
        "type": event_type,
        "data": data,
        "timestamp": int(time.time() * 1000)
    })
    dead = set()
    for ws in connected_clients:
        try:
            await ws.send_text(payload)
        except Exception:
            dead.add(ws)
    for ws in dead:
        connected_clients.remove(ws)

@app.get("/api/orders")
def get_all_orders(email: str = None):
    return orders_manager.get_orders(email)

@app.post("/api/orders")
async def place_order_endpoint(order: Dict[str, Any]):
    saved = orders_manager.add_order(order)
    logger.info(f"New Order Placed: {saved.get('symbol')} {saved.get('side')} by {saved.get('user_email')}")
    await broadcast_order_event("order_placed", saved)
    return {"status": "success", "order": saved}

@app.post("/api/orders/close")
async def close_order_endpoint(req: Dict[str, Any]):
    order_id = req.get("order_id")
    exit_price = float(req.get("exit_price", 0))
    exit_reason = req.get("exit_reason", "MANUAL_EXIT")
    closed = orders_manager.close_order(order_id, exit_price, exit_reason)
    if closed:
        logger.info(f"Order Closed: {closed.get('symbol')} pnl: {closed.get('pnl')}")
        await broadcast_order_event("order_closed", closed)
        return {"status": "success", "order": closed}
    raise HTTPException(status_code=404, detail="Order not found")

@app.post("/api/orders/cancel")
async def cancel_order_endpoint(req: Dict[str, Any]):
    order_id = req.get("order_id")
    canceled = orders_manager.cancel_order(order_id)
    if canceled:
        await broadcast_order_event("order_canceled", canceled)
        return {"status": "success", "order": canceled}
    raise HTTPException(status_code=404, detail="Order not found")

@app.get("/api/account")
def get_user_account_endpoint(email: str):
    acct = orders_manager.get_account(email)
    return acct if acct else {}

@app.post("/api/account/sync")
def sync_user_account_endpoint(req: Dict[str, Any]):
    email = req.get("email")
    account = req.get("account")
    if not email:
        raise HTTPException(status_code=400, detail="User email required")
    orders_manager.save_account(email, account)
    return {"status": "success"}

# --- Quant System Endpoints ---

@app.get("/api/quant/scanner")
def get_quant_scanner():
    return quant_system.get_scanner_results()

@app.get("/api/quant/signals")
def get_quant_signals(status: Optional[str] = None):
    return quant_system.get_signals(status=status)

@app.get("/api/quant/positions")
def get_quant_positions():
    return {
        "positions": quant_system.get_positions(),
        "summary": quant_system.risk_manager.get_summary(),
    }

@app.get("/api/quant/detail")
def get_quant_symbol_detail(instrument_key: str):
    return quant_system.get_symbol_detail(instrument_key)

class ModeRequest(BaseModel):
    mode: str
    confirm_live: bool = False

@app.post("/api/quant/mode")
def set_quant_mode(req: ModeRequest):
    try:
        return quant_system.set_mode(req.mode, req.confirm_live)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/quant/kill_switch")
def trigger_quant_kill_switch():
    return quant_system.trigger_kill_switch()

@app.post("/api/quant/reset_kill_switch")
def reset_quant_kill_switch():
    return quant_system.reset_kill_switch()

@app.get("/api/quant/performance")
def get_quant_performance():
    return quant_system.get_performance_report()

class BacktestRequest(BaseModel):
    instrument_key: Optional[str] = None
    scenario: str = "BULL_BREAKOUT"
    ticks_count: int = 60

@app.post("/api/quant/backtest")
def run_quant_backtest(req: BacktestRequest):
    return quant_system.run_backtest(
        instrument_key=req.instrument_key,
        scenario=req.scenario,
        ticks_count=req.ticks_count
    )

@app.get("/api/quant/config")
def get_quant_config():
    return quant_system.config.config

@app.post("/api/quant/config")
def update_quant_config(cfg: Dict[str, Any]):
    return quant_system.config.update(cfg)

@app.post("/api/quant/simulate_feed")
def simulate_quant_feed():
    """Generates synthetic depth updates for top stocks (useful for testing & offline demonstration)."""
    top_symbols = [
        ("NSE_EQ|INE002A01018", "RELIANCE", 2520.0, 180000, 0.40),
        ("NSE_EQ|INE009A01021", "INFY", 1540.0, 120000, 0.35),
        ("NSE_EQ|INE467B01029", "TCS", 3550.0, 95000, 0.28),
        ("NSE_EQ|INE040A01034", "HDFCBANK", 1680.0, 210000, -0.32),
        ("NSE_EQ|INE090A01021", "ICICIBANK", 1120.0, 160000, 0.25),
        ("NSE_EQ|INE238A01034", "AXISBANK", 1080.0, 130000, -0.29),
        ("NSE_EQ|INE062A01020", "SBIN", 780.0, 250000, 0.38),
        ("NSE_EQ|INE752E01010", "POWERGRID", 310.0, 140000, 0.22),
    ]
    snaps = []
    now = time.time()
    for key, sym, base_p, base_v, skew in top_symbols:
        ltp = round(base_p + (now % 10 - 5) * 0.1, 2)
        bids = [
            {"price": round(ltp - 0.05 * (i + 1), 2), "quantity": int(500 * (1 + skew) - i * 20), "orders": 2}
            for i in range(10)
        ]
        asks = [
            {"price": round(ltp + 0.05 * (i + 1), 2), "quantity": int(500 * (1 - skew) + i * 20), "orders": 2}
            for i in range(10)
        ]
        snaps.append({
            "instrument_key": key,
            "symbol": sym,
            "ltp": ltp,
            "volume": base_v + int(now % 100 * 50),
            "bid_price": bids[0]["price"],
            "ask_price": asks[0]["price"],
            "bid_qty": bids[0]["quantity"],
            "ask_qty": asks[0]["quantity"],
            "bids": bids,
            "asks": asks,
        })
    quant_system.on_tick_batch(snaps)
    return {"status": "success", "simulated_count": len(snaps)}

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    connected_clients.add(websocket)
    logger.info(f"Client connected. Total clients: {len(connected_clients)}")

    try:
        # Immediately send initial snapshot of all 831 instruments
        all_snaps = engine.get_all_snapshots()
        init_payload = json.dumps({
            "type": "init",
            "data": all_snaps,
            "status": streamer.get_status(),
            "timestamp": int(time.time() * 1000)
        })
        await websocket.send_text(init_payload)

        # Immediately send initial quant system state
        quant_init_payload = json.dumps({
            "type": "quant_update",
            "timestamp": int(time.time() * 1000),
            "scanner": quant_system.get_scanner_results(),
            "signals": quant_system.get_signals(status="ACTIVE"),
            "positions": quant_system.get_positions(),
            "risk_summary": quant_system.risk_manager.get_summary(),
        })
        await websocket.send_text(quant_init_payload)

        # Keep receiving client pings or commands
        while True:
            text = await websocket.receive_text()
            try:
                msg = json.loads(text)
                if msg.get("action") == "ping":
                    await websocket.send_text(json.dumps({"type": "pong"}))
            except Exception:
                pass

    except WebSocketDisconnect:
        connected_clients.remove(websocket)
        logger.info(f"Client disconnected. Remaining clients: {len(connected_clients)}")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        if websocket in connected_clients:
            connected_clients.remove(websocket)

# --- Authentication Endpoints ---

class GoogleAuthRequest(BaseModel):
    credential: Optional[str] = None
    profile: Optional[Dict[str, Any]] = None

class LoginRequest(BaseModel):
    email: str
    password: str

class SignupRequest(BaseModel):
    name: str
    email: str
    password: str

class ForgotPasswordRequest(BaseModel):
    email: str

class ResetPasswordRequest(BaseModel):
    token: str
    password: str

@app.post("/api/auth/google")
def auth_google_endpoint(req: GoogleAuthRequest):
    try:
        user, token, expires_at = auth_manager.google_login(req.credential, req.profile)
        return {
            "status": "success",
            "user": user,
            "token": token,
            "expiresAt": expires_at,
            "message": "Signed in successfully with Google."
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Google auth error: {e}")
        raise HTTPException(status_code=500, detail="Failed to authenticate with Google.")

@app.post("/api/auth/signup")
def auth_signup_endpoint(req: SignupRequest):
    try:
        user, token, expires_at = auth_manager.signup(req.name, req.email, req.password)
        return {
            "status": "success",
            "user": user,
            "token": token,
            "expiresAt": expires_at,
            "message": "Account created successfully."
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Signup error: {e}")
        raise HTTPException(status_code=500, detail="Failed to create account.")

@app.post("/api/auth/login")
def auth_login_endpoint(req: LoginRequest):
    try:
        user, token, expires_at = auth_manager.login(req.email, req.password)
        return {
            "status": "success",
            "user": user,
            "token": token,
            "expiresAt": expires_at,
            "message": "Signed in successfully."
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Login error: {e}")
        raise HTTPException(status_code=500, detail="Authentication failed.")

@app.get("/api/auth/me")
def auth_me_endpoint(authorization: Optional[str] = Header(None)):
    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Unauthorized")
    user = auth_manager.get_user_by_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    return {"status": "success", "user": user}

@app.post("/api/auth/forgot-password")
def auth_forgot_password_endpoint(req: ForgotPasswordRequest):
    try:
        token, email = auth_manager.create_password_reset(req.email)
        reset_link = f"/login?reset_token={token}"
        return {
            "status": "success",
            "message": f"Password reset instructions generated for {email}.",
            "reset_token": token,
            "reset_link": reset_link
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Forgot password error: {e}")
        raise HTTPException(status_code=500, detail="Failed to process password reset.")

@app.get("/api/auth/verify-reset-token")
def auth_verify_reset_token_endpoint(token: str):
    valid, email = auth_manager.verify_reset_token(token)
    if not valid:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token.")
    return {"status": "success", "valid": True, "email": email}

@app.post("/api/auth/reset-password")
def auth_reset_password_endpoint(req: ResetPasswordRequest):
    try:
        auth_manager.reset_password(req.token, req.password)
        return {"status": "success", "message": "Password reset successfully. You can now sign in."}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Reset password error: {e}")
        raise HTTPException(status_code=500, detail="Failed to reset password.")

@app.post("/api/auth/logout")
def auth_logout_endpoint(authorization: Optional[str] = Header(None)):
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        auth_manager.revoke_session(token)
    return {"status": "success", "message": "Logged out."}

# Mount frontend production build if available (SPA routing compatible)
frontend_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "dist"))
if os.path.exists(frontend_dist):
    from fastapi.staticfiles import StaticFiles
    from fastapi.responses import FileResponse

    assets_dir = os.path.join(frontend_dist, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="Not Found")
        file_path = os.path.join(frontend_dist, full_path)
        if os.path.isfile(file_path):
            return FileResponse(file_path)
        index_file = os.path.join(frontend_dist, "index.html")
        if os.path.exists(index_file):
            return FileResponse(index_file)
        raise HTTPException(status_code=404, detail="Not Found")
    logger.info(f"Mounted frontend dist SPA from: {frontend_dist}")

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="info")
