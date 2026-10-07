"""
FastAPI router for isolated Flow Forecast endpoints.
"""

from fastapi import APIRouter, HTTPException, Query
from typing import Dict, Any, List
from .config import FLOW_FORECAST_ENABLED
from .engine import flow_forecast_engine
from .logger import accuracy_logger

router = APIRouter(prefix="/api/flow-forecast", tags=["flow_forecast"])

@router.get("/status")
def get_status() -> Dict[str, Any]:
    return {
        "enabled": FLOW_FORECAST_ENABLED,
        "active_symbols_count": len(flow_forecast_engine.get_available_symbols()),
    }

@router.get("/symbols")
def get_symbols() -> List[Dict[str, Any]]:
    return flow_forecast_engine.get_available_symbols()

@router.get("/accuracy")
def get_accuracy(horizon: str = Query("30s", enum=["10s", "30s", "1m"])) -> Dict[str, Any]:
    return accuracy_logger.get_accuracy_summary(horizon=horizon)

@router.get("/{symbol_or_key:path}")
def get_symbol_forecast(symbol_or_key: str) -> Dict[str, Any]:
    res = flow_forecast_engine.get_forecast(symbol_or_key)
    if not res:
        raise HTTPException(status_code=404, detail=f"No flow forecast data available for '{symbol_or_key}'")
    return res
