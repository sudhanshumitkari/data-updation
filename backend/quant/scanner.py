import time
import logging
from typing import List, Dict, Optional, Tuple, Any
from .models import OrderBook, OrderBookFeatures, ScannerResult
from .config_loader import config

logger = logging.getLogger("quant_scanner")

class Scanner:
    def __init__(self, cfg: Optional[Dict[str, Any]] = None):
        self.cfg = cfg or config.get("scanner", {})
        self.hard_filters = self.cfg.get("hard_filters", {
            "min_traded_value_lakhs": 25.0,
            "max_spread_pct": 0.40,
            "min_rvol": 0.70,
            "min_depth_qty": 300,
        })
        self.weights = self.cfg.get("weights", {
            "obi": 0.30,
            "rvol": 0.25,
            "tape_ratio": 0.20,
            "microprice_spread": 0.15,
            "momentum": 0.10,
        })
        self.top_n = self.cfg.get("top_n", 20)
        self.last_scan_results: List[ScannerResult] = []
        self.last_scan_time: float = 0.0

    def scan(
        self,
        books: Dict[str, OrderBook],
        features_map: Dict[str, OrderBookFeatures],
        now: Optional[float] = None
    ) -> List[ScannerResult]:
        """
        Runs hard filters and multi-factor scoring across all available instruments.
        Returns top-N ranked ScannerResult items.
        """
        current_time = now if now and now > 0 else time.time()
        scored_candidates: List[ScannerResult] = []

        for key, book in list(books.items()):
            feat = features_map.get(key)
            if not feat or book.ltp <= 0:
                continue

            # Hard filter 1: Min traded turnover in Lakhs (₹ Lakhs = ltp * volume / 100,000)
            traded_value_lakhs = (book.ltp * book.volume) / 100000.0
            if traded_value_lakhs < self.hard_filters.get("min_traded_value_lakhs", 25.0):
                continue

            # Hard filter 2: Max Spread %
            if feat.spread_pct > self.hard_filters.get("max_spread_pct", 0.40):
                continue

            # Hard filter 3: Min RVOL
            if feat.rvol < self.hard_filters.get("min_rvol", 0.70):
                continue

            # Hard filter 4: Min Depth Quantity (Top 10 total)
            total_depth_qty = sum(b.quantity for b in book.bids) + sum(a.quantity for a in book.asks)
            if total_depth_qty < self.hard_filters.get("min_depth_qty", 300):
                continue

            # Multi-factor scoring (0 to 100)
            obi_score = min(100.0, (abs(feat.obi_top5) / 0.50) * 100.0)
            rvol_score = min(100.0, (feat.rvol / 2.0) * 100.0)
            tape_score = min(100.0, (abs(feat.tape_aggressive_ratio) / 0.70) * 100.0)

            micro_diff = feat.microprice - feat.mid_price
            micro_score = min(100.0, (abs(micro_diff) / max(0.05, feat.spread)) * 100.0) if feat.spread > 0 else 50.0
            momentum_score = min(100.0, (abs(feat.momentum_pct) / 0.50) * 100.0)

            total_weight = sum(self.weights.values()) or 1.0
            score = (
                self.weights.get("obi", 0.30) * obi_score +
                self.weights.get("rvol", 0.25) * rvol_score +
                self.weights.get("tape_ratio", 0.20) * tape_score +
                self.weights.get("microprice_spread", 0.15) * micro_score +
                self.weights.get("momentum", 0.10) * momentum_score
            ) / total_weight

            # Direction classification
            if feat.obi_top5 > 0.08 and feat.tape_aggressive_ratio >= -0.10:
                direction = "BULLISH"
            elif feat.obi_top5 < -0.08 and feat.tape_aggressive_ratio <= 0.10:
                direction = "BEARISH"
            else:
                direction = "NEUTRAL"

            # Reason generation
            reasons: List[str] = []
            if abs(feat.obi_top5) > 0.20:
                reasons.append(f"OBI {feat.obi_top5:+.2f}")
            if feat.rvol >= 1.2:
                reasons.append(f"RVOL {feat.rvol:.1f}x")
            if abs(feat.tape_aggressive_ratio) >= 0.25:
                side_tag = "Buy" if feat.tape_aggressive_ratio > 0 else "Sell"
                reasons.append(f"Aggressive {side_tag} Flow ({abs(feat.tape_aggressive_ratio):.0%})")
            if abs(micro_diff) >= 0.05:
                bias_tag = "Premium" if micro_diff > 0 else "Discount"
                reasons.append(f"Microprice {bias_tag} ({micro_diff:+.2f})")
            if abs(feat.momentum_pct) >= 0.20:
                reasons.append(f"Mom {feat.momentum_pct:+.2f}%")
            if feat.spoof_detected:
                reasons.append("Spoof Activity Detected")

            if not reasons:
                reasons.append("Balanced Book Liquidity")

            candidate = ScannerResult(
                instrument_key=key,
                symbol=book.symbol,
                score=round(score, 1),
                direction=direction,
                ltp=book.ltp,
                spread_pct=feat.spread_pct,
                rvol=feat.rvol,
                obi_top5=feat.obi_top5,
                microprice_diff=round(micro_diff, 2),
                tape_ratio=feat.tape_aggressive_ratio,
                reasons=reasons,
                timestamp=current_time,
            )
            scored_candidates.append(candidate)

        # Sort descending by score
        scored_candidates.sort(key=lambda x: x.score, reverse=True)
        top_ranked = scored_candidates[:self.top_n]

        self.last_scan_results = top_ranked
        self.last_scan_time = current_time
        return top_ranked

scanner = Scanner()
