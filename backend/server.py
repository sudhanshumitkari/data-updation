import os
import sys
import json
import time
import asyncio
import logging
from typing import Set, Dict, Any, List
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn
from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(__file__))

load_dotenv()

from instruments_parser import parse_instruments
from cpp_bridge import engine
from upstox_streamer import streamer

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

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Register streamer listener
    streamer.add_listener(on_streamer_ticks)

    # Check .env for UPSTOX_ACCESS_TOKEN
    env_token = os.getenv("UPSTOX_ACCESS_TOKEN", "").strip()
    if env_token:
        logger.info("Found UPSTOX_ACCESS_TOKEN in .env, connecting to Upstox WebSocket...")
        streamer.connect_upstox(env_token)
    else:
        logger.info("No UPSTOX_ACCESS_TOKEN found in .env. Waiting for access token via UI or .env...")

    # Start background broadcaster
    worker_task = asyncio.create_task(broadcast_worker())

    yield

    # Teardown
    worker_task.cancel()
    streamer.disconnect_upstox()

app = FastAPI(title="Upstox Continuous Market Feed", lifespan=lifespan)

# Allow CORS for React frontend (Vite dev server default: port 5173, 3000, etc.)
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
    return res

@app.post("/api/disconnect")
def disconnect_upstox():
    streamer.disconnect_upstox()
    return {"status": "success", "message": "Disconnected from Upstox."}

class ChangeModeRequest(BaseModel):
    instrument_keys: List[str]
    mode: str = "full_d30"

@app.post("/api/change_mode")
def change_mode_endpoint(req: ChangeModeRequest):
    streamer.change_mode(req.instrument_keys, mode=req.mode)
    return {"status": "success"}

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

# Mount frontend production build if available
frontend_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "dist"))
if os.path.exists(frontend_dist):
    from fastapi.staticfiles import StaticFiles
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
    logger.info(f"Mounted frontend dist from: {frontend_dist}")

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="info")
