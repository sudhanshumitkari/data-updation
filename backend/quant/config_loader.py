import os
import yaml
import logging
from typing import Dict, Any

logger = logging.getLogger("config_loader")

DEFAULT_CONFIG: Dict[str, Any] = {
    "market": {
        "exchange": "NSE",
        "trading_hours": {
            "start": "09:15",
            "end": "15:30",
            "timezone": "Asia/Kolkata"
        }
    },
    "data_handler": {
        "depth_levels": 10,
        "tape_maxlen": 500,
        "stale_timeout_sec": 15.0
    },
    "feature_engine": {
        "rolling_obi_seconds": 30,
        "atr_1m_period": 14,
        "atr_5m_period": 14,
        "wall_threshold_multiple": 3.0,
        "wall_persistence_sec": 5.0,
        "spoof_cancel_distance_pct": 0.15
    },
    "scanner": {
        "refresh_interval_sec": 1.5,
        "top_n": 20,
        "hard_filters": {
            "min_traded_value_lakhs": 25.0,
            "max_spread_pct": 0.40,
            "min_rvol": 0.70,
            "min_depth_qty": 300
        },
        "weights": {
            "obi": 0.30,
            "rvol": 0.25,
            "tape_ratio": 0.20,
            "microprice_spread": 0.15,
            "momentum": 0.10
        }
    },
    "signal_engine": {
        "min_confidence": 60.0,
        "obi_threshold": 0.18,
        "min_rr_ratio": 1.5,
        "atr_target_multiplier_1": 1.0,
        "atr_target_multiplier_2": 2.0,
        "atr_stop_multiplier": 1.0,
        "signal_expiry_seconds": 300,
        "wall_buffer_pct": 0.30,
        "trailing_stop_atr": 0.50
    },
    "risk_manager": {
        "initial_capital": 1000000.0,
        "risk_per_trade_pct": 1.0,
        "max_daily_loss": 30000.0,
        "max_open_positions": 5,
        "max_trades_per_symbol": 3,
        "default_mode": "paper",
        "live_mode_enabled": False,
        "slippage_bps": 2.5,
        "fee_rate_bps": 3.0
    },
    "database": {
        "db_path": "backend/data/quant_system.db",
        "record_order_books": True,
        "retention_days": 30
    }
}

class QuantConfig:
    def __init__(self, config_path: str = None):
        if not config_path:
            base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
            config_path = os.path.join(base_dir, "config", "quant_config.yaml")
        self.config_path = config_path
        self.config = self.load()

    def load(self) -> Dict[str, Any]:
        if os.path.exists(self.config_path):
            try:
                with open(self.config_path, "r", encoding="utf-8") as f:
                    loaded = yaml.safe_load(f)
                    if loaded and isinstance(loaded, dict):
                        # Merge with defaults to ensure all keys present
                        merged = self._deep_merge(DEFAULT_CONFIG, loaded)
                        return merged
            except Exception as e:
                logger.error(f"Error reading {self.config_path}: {e}. Using defaults.")
        return DEFAULT_CONFIG.copy()

    def save(self) -> bool:
        try:
            os.makedirs(os.path.dirname(self.config_path), exist_ok=True)
            with open(self.config_path, "w", encoding="utf-8") as f:
                yaml.dump(self.config, f, default_flow_style=False, sort_keys=False)
            return True
        except Exception as e:
            logger.error(f"Error saving config to {self.config_path}: {e}")
            return False

    def update(self, new_config: Dict[str, Any]) -> Dict[str, Any]:
        self.config = self._deep_merge(self.config, new_config)
        self.save()
        return self.config

    def _deep_merge(self, base: dict, override: dict) -> dict:
        result = base.copy()
        for k, v in override.items():
            if k in result and isinstance(result[k], dict) and isinstance(v, dict):
                result[k] = self._deep_merge(result[k], v)
            else:
                result[k] = v
        return result

    def get(self, key: str, default: Any = None) -> Any:
        return self.config.get(key, default)

    def __getitem__(self, item):
        return self.config[item]

config = QuantConfig()
