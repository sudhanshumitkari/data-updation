import time
import math
import logging
from collections import deque
from typing import Dict, List, Optional, Tuple, Any
from .models import OrderBook, OrderBookLevel, TapeTrade, LargeWall, OrderBookFeatures
from .config_loader import config

logger = logging.getLogger("quant_feature_engine")

class MinuteBar:
    def __init__(self, timestamp_minute: int, open_price: float):
        self.timestamp = timestamp_minute
        self.open = open_price
        self.high = open_price
        self.low = open_price
        self.close = open_price
        self.volume = 0

    def update(self, price: float, volume: int):
        if price > self.high:
            self.high = price
        if price < self.low:
            self.low = price
        self.close = price
        self.volume += volume

class FeatureEngine:
    def __init__(
        self,
        rolling_obi_seconds: int = 30,
        wall_threshold_multiple: float = 3.0,
        wall_persistence_sec: float = 5.0,
        spoof_cancel_distance_pct: float = 0.15,
        atr_1m_period: int = 14,
        atr_5m_period: int = 14,
    ):
        self.rolling_obi_seconds = rolling_obi_seconds
        self.wall_threshold_multiple = wall_threshold_multiple
        self.wall_persistence_sec = wall_persistence_sec
        self.spoof_cancel_distance_pct = spoof_cancel_distance_pct
        self.atr_1m_period = atr_1m_period
        self.atr_5m_period = atr_5m_period

        # Rolling state per instrument_key
        # OBI history: deque of (timestamp, obi_top5)
        self._obi_history: Dict[str, deque] = {}
        # Price history: deque of (timestamp, price)
        self._price_history: Dict[str, deque] = {}
        # Cumulative turnover & volume for VWAP: (turnover, volume)
        self._vwap_accum: Dict[str, Tuple[float, int]] = {}
        # 1-min and 5-min bars: deque of MinuteBar
        self._bars_1m: Dict[str, deque] = {}
        self._bars_5m: Dict[str, deque] = {}
        # Active walls tracking: key -> dict of (side, price) -> LargeWall
        self._active_walls: Dict[str, Dict[Tuple[str, float], LargeWall]] = {}
        # Spoofing flags: key -> (timestamp, message)
        self._spoof_events: Dict[str, float] = {}

        # Baseline average daily volumes (can be pre-loaded from instruments)
        self._baseline_daily_vol: Dict[str, int] = {}

    def set_baseline_volume(self, instrument_key: str, avg_daily_vol: int):
        self._baseline_daily_vol[instrument_key] = max(1000, avg_daily_vol)

    def calculate_features(
        self,
        book: OrderBook,
        recent_tape: Optional[List[TapeTrade]] = None,
        now: Optional[float] = None
    ) -> OrderBookFeatures:
        current_time = now if now and now > 0 else book.timestamp
        key = book.instrument_key
        bids = book.bids
        asks = book.asks

        # 1. Best Bid, Best Ask, Mid Price, Spread, Spread %
        best_bid = bids[0].price if bids else book.ltp
        best_ask = asks[0].price if asks else book.ltp
        bid_qty_1 = bids[0].quantity if bids else 0
        ask_qty_1 = asks[0].quantity if asks else 0

        mid_price = (best_bid + best_ask) / 2.0 if (best_bid > 0 and best_ask > 0) else book.ltp
        spread = max(0.0, best_ask - best_bid) if (best_bid > 0 and best_ask > 0) else 0.0
        spread_pct = (spread / mid_price * 100.0) if mid_price > 0 else 0.0

        # 2. Microprice (volume-weighted top-level price)
        if (bid_qty_1 + ask_qty_1) > 0 and best_bid > 0 and best_ask > 0:
            microprice = (ask_qty_1 * best_bid + bid_qty_1 * best_ask) / (bid_qty_1 + ask_qty_1)
        else:
            microprice = mid_price

        # 3. Order Book Imbalance (OBI) Top 5 and Top 10
        bid_vol_5 = sum(b.quantity for b in bids[:5])
        ask_vol_5 = sum(a.quantity for a in asks[:5])
        total_vol_5 = bid_vol_5 + ask_vol_5
        obi_top5 = (bid_vol_5 - ask_vol_5) / total_vol_5 if total_vol_5 > 0 else 0.0

        bid_vol_10 = sum(b.quantity for b in bids[:10])
        ask_vol_10 = sum(a.quantity for a in asks[:10])
        total_vol_10 = bid_vol_10 + ask_vol_10
        obi_top10 = (bid_vol_10 - ask_vol_10) / total_vol_10 if total_vol_10 > 0 else 0.0

        # Rolling OBI over last N seconds
        if key not in self._obi_history:
            self._obi_history[key] = deque(maxlen=300)
        obi_dq = self._obi_history[key]
        obi_dq.append((current_time, obi_top5))

        # Evict older than rolling_obi_seconds
        cutoff = current_time - self.rolling_obi_seconds
        while obi_dq and obi_dq[0][0] < cutoff:
            obi_dq.popleft()

        obi_rolling = sum(item[1] for item in obi_dq) / len(obi_dq) if obi_dq else obi_top5

        # 4. Relative Volume (RVOL)
        # Trading hours 09:15 to 15:30 IST (375 minutes = 22500 seconds)
        # Compute intraday fraction elapsed
        t_struct = time.localtime(current_time)
        minute_of_day = t_struct.tm_hour * 60 + t_struct.tm_min
        market_start_minute = 9 * 60 + 15
        market_end_minute = 15 * 60 + 30
        total_market_minutes = market_end_minute - market_start_minute

        if minute_of_day < market_start_minute:
            fraction_elapsed = 0.05
        elif minute_of_day > market_end_minute:
            fraction_elapsed = 1.0
        else:
            fraction_elapsed = max(0.05, (minute_of_day - market_start_minute) / total_market_minutes)

        baseline_vol = self._baseline_daily_vol.get(key, 250000)
        expected_vol = max(100, baseline_vol * fraction_elapsed)
        rvol = max(0.05, book.volume / expected_vol) if expected_vol > 0 else 1.0

        # 5. VWAP
        # Update VWAP accumulation with book volume or recent trades
        if key not in self._vwap_accum:
            self._vwap_accum[key] = (book.ltp * max(1, book.volume), max(1, book.volume))
        else:
            cum_turnover, cum_vol = self._vwap_accum[key]
            if book.volume > cum_vol:
                delta_vol = book.volume - cum_vol
                cum_turnover += book.ltp * delta_vol
                cum_vol = book.volume
                self._vwap_accum[key] = (cum_turnover, cum_vol)

        cum_turnover, cum_vol = self._vwap_accum[key]
        vwap = (cum_turnover / cum_vol) if cum_vol > 0 else book.ltp

        # 6. Bars & ATR (1-minute and 5-minute)
        self._update_bars(key, book.ltp, book.volume, current_time)
        atr_1m = self._calculate_atr(self._bars_1m.get(key, deque()), self.atr_1m_period, book.ltp)
        atr_5m = self._calculate_atr(self._bars_5m.get(key, deque()), self.atr_5m_period, book.ltp)

        # 7. Short-Term Momentum (e.g. % change over 60 seconds)
        if key not in self._price_history:
            self._price_history[key] = deque(maxlen=600)
        price_dq = self._price_history[key]
        price_dq.append((current_time, book.ltp))

        cutoff_mom = current_time - 60.0
        while price_dq and price_dq[0][0] < cutoff_mom:
            price_dq.popleft()

        base_price = price_dq[0][1] if price_dq else book.ltp
        momentum_pct = ((book.ltp - base_price) / base_price * 100.0) if base_price > 0 else 0.0

        # 8. Aggressive Buy vs. Sell Volume from Tape
        tape_buy_vol = 0
        tape_sell_vol = 0
        if recent_tape:
            tape_cutoff = current_time - 60.0
            for trade in recent_tape:
                if trade.timestamp >= tape_cutoff:
                    if trade.side == "BUY":
                        tape_buy_vol += trade.quantity
                    else:
                        tape_sell_vol += trade.quantity

        total_tape_vol = tape_buy_vol + tape_sell_vol
        tape_aggressive_ratio = (
            (tape_buy_vol - tape_sell_vol) / total_tape_vol if total_tape_vol > 0 else 0.0
        )

        # 9. Large Resting Orders (Walls) & Spoofing Detection
        resting_walls, spoof_detected = self._detect_walls_and_spoofs(
            key=key,
            bids=bids,
            asks=asks,
            ltp=book.ltp,
            now=current_time
        )

        # 10. Biggest Bid and Biggest Ask price and quantity
        biggest_bid_price = 0.0
        biggest_bid_qty = 0
        if bids:
            max_b = max(bids, key=lambda b: b.quantity)
            biggest_bid_price = max_b.price
            biggest_bid_qty = max_b.quantity

        biggest_ask_price = 0.0
        biggest_ask_qty = 0
        if asks:
            max_a = max(asks, key=lambda a: a.quantity)
            biggest_ask_price = max_a.price
            biggest_ask_qty = max_a.quantity

        # 11. Top 20 and 30 OBI
        bid_vol_20 = sum(b.quantity for b in bids[:20])
        ask_vol_20 = sum(a.quantity for a in asks[:20])
        total_vol_20 = bid_vol_20 + ask_vol_20
        obi_top20 = (bid_vol_20 - ask_vol_20) / total_vol_20 if total_vol_20 > 0 else 0.0

        bid_vol_30 = sum(b.quantity for b in bids[:30])
        ask_vol_30 = sum(a.quantity for a in asks[:30])
        total_vol_30 = bid_vol_30 + ask_vol_30
        obi_top30 = (bid_vol_30 - ask_vol_30) / total_vol_30 if total_vol_30 > 0 else 0.0

        # OBI persistence
        pos_obi = sum(1 for item in obi_dq if item[1] > 0.05)
        neg_obi = sum(1 for item in obi_dq if item[1] < -0.05)
        obi_persistence = max(pos_obi, neg_obi) / len(obi_dq) if obi_dq else 0.5

        # VWAP deviation %
        vwap_dev = ((book.ltp - vwap) / vwap * 100.0) if vwap > 0 else 0.0

        # Directional synthesis
        dir_score = round(
            (obi_top5 * 35.0) +
            (tape_aggressive_ratio * 30.0) +
            (min(30.0, max(-30.0, vwap_dev * 15.0))) +
            (10.0 if obi_rolling > 0.15 else (-10.0 if obi_rolling < -0.15 else 0.0)),
            1
        )
        if dir_score >= 35:
            dir_label = "Strong Upside"
            conf = min(95.0, 50.0 + dir_score * 0.45)
        elif dir_score >= 12:
            dir_label = "Mild Upside"
            conf = min(80.0, 50.0 + dir_score * 0.45)
        elif dir_score <= -35:
            dir_label = "Strong Downside"
            conf = min(95.0, 50.0 + abs(dir_score) * 0.45)
        elif dir_score <= -12:
            dir_label = "Mild Downside"
            conf = min(80.0, 50.0 + abs(dir_score) * 0.45)
        else:
            dir_label = "Neutral"
            conf = 50.0

        key_supports = [w.price for w in resting_walls if w.side == "BID"]
        if not key_supports and bids:
            key_supports = [bids[0].price]
        if biggest_bid_price > 0 and biggest_bid_price not in key_supports:
            key_supports.insert(0, biggest_bid_price)

        key_resists = [w.price for w in resting_walls if w.side == "ASK"]
        if not key_resists and asks:
            key_resists = [asks[0].price]
        if biggest_ask_price > 0 and biggest_ask_price not in key_resists:
            key_resists.insert(0, biggest_ask_price)

        reasons = []
        if obi_rolling > 0.1:
            reasons.append(f"Bullish Depth Imbalance ({obi_rolling:+.2f})")
        elif obi_rolling < -0.1:
            reasons.append(f"Bearish Depth Imbalance ({obi_rolling:+.2f})")
        if vwap_dev > 0:
            reasons.append(f"Above VWAP (+{vwap_dev:.2f}%)")
        elif vwap_dev < 0:
            reasons.append(f"Below VWAP ({vwap_dev:.2f}%)")
        if biggest_bid_price > 0:
            reasons.append(f"Max Bid Wall at ₹{biggest_bid_price:.2f} ({biggest_bid_qty} qty)")
        if biggest_ask_price > 0:
            reasons.append(f"Max Ask Wall at ₹{biggest_ask_price:.2f} ({biggest_ask_qty} qty)")

        return OrderBookFeatures(
            instrument_key=key,
            symbol=book.symbol,
            timestamp=current_time,
            mid_price=mid_price,
            microprice=microprice,
            spread=spread,
            spread_pct=spread_pct,
            obi_top5=obi_top5,
            obi_top10=obi_top10,
            obi_top20=obi_top20,
            obi_top30=obi_top30,
            obi_rolling=obi_rolling,
            obi_persistence=obi_persistence,
            rvol=rvol,
            vwap=vwap,
            vwap_deviation_pct=vwap_dev,
            atr_1m=atr_1m,
            atr_5m=atr_5m,
            momentum_pct=momentum_pct,
            tape_buy_vol=tape_buy_vol,
            tape_sell_vol=tape_sell_vol,
            tape_aggressive_ratio=tape_aggressive_ratio,
            resting_walls=resting_walls,
            spoof_detected=spoof_detected,
            directional_score=dir_score,
            directional_label=dir_label,
            directional_confidence=conf,
            key_support_levels=key_supports[:3],
            key_resistance_levels=key_resists[:3],
            directional_reasons=reasons,
            biggest_bid_price=biggest_bid_price,
            biggest_bid_qty=biggest_bid_qty,
            biggest_ask_price=biggest_ask_price,
            biggest_ask_qty=biggest_ask_qty,
        )

    def _update_bars(self, key: str, price: float, volume: int, now: float):
        if price <= 0:
            return

        min_1_ts = int(now // 60) * 60
        min_5_ts = int(now // 300) * 300

        # 1-min bar
        if key not in self._bars_1m:
            self._bars_1m[key] = deque(maxlen=100)
        bars1 = self._bars_1m[key]
        if not bars1 or bars1[-1].timestamp != min_1_ts:
            bars1.append(MinuteBar(min_1_ts, price))
        else:
            bars1[-1].update(price, volume)

        # 5-min bar
        if key not in self._bars_5m:
            self._bars_5m[key] = deque(maxlen=50)
        bars5 = self._bars_5m[key]
        if not bars5 or bars5[-1].timestamp != min_5_ts:
            bars5.append(MinuteBar(min_5_ts, price))
        else:
            bars5[-1].update(price, volume)

    def _calculate_atr(self, bars: deque, period: int, fallback_price: float) -> float:
        if len(bars) < 2:
            return max(0.20, fallback_price * 0.003)  # 0.3% fallback ATR

        tr_values: List[float] = []
        bar_list = list(bars)
        for i in range(1, len(bar_list)):
            curr = bar_list[i]
            prev = bar_list[i - 1]
            tr = max(
                curr.high - curr.low,
                abs(curr.high - prev.close),
                abs(curr.low - prev.close)
            )
            tr_values.append(tr)

        if not tr_values:
            return max(0.20, fallback_price * 0.003)

        sample = tr_values[-period:]
        return sum(sample) / len(sample)

    def _detect_walls_and_spoofs(
        self,
        key: str,
        bids: List[OrderBookLevel],
        asks: List[OrderBookLevel],
        ltp: float,
        now: float
    ) -> Tuple[List[LargeWall], bool]:
        if key not in self._active_walls:
            self._active_walls[key] = {}

        current_active = self._active_walls[key]
        new_active: Dict[Tuple[str, float], LargeWall] = {}
        detected_walls: List[LargeWall] = []
        spoof_detected = False

        # Calculate average depth per side
        avg_bid_qty = (sum(b.quantity for b in bids) / len(bids)) if bids else 1.0
        avg_ask_qty = (sum(a.quantity for a in asks) / len(asks)) if asks else 1.0

        # Scan bids for walls
        for b in bids:
            if b.quantity >= self.wall_threshold_multiple * avg_bid_qty and b.quantity > 100:
                wall_id = ("BID", round(b.price, 2))
                existing = current_active.get(wall_id)
                first_seen = existing.first_seen if existing else now
                persisted = now - first_seen
                multiple = b.quantity / max(1.0, avg_bid_qty)

                wall = LargeWall(
                    side="BID",
                    price=b.price,
                    quantity=b.quantity,
                    multiple_of_avg=multiple,
                    first_seen=first_seen,
                    persisted_seconds=persisted,
                    is_spoof=False,
                )
                new_active[wall_id] = wall
                detected_walls.append(wall)

        # Scan asks for walls
        for a in asks:
            if a.quantity >= self.wall_threshold_multiple * avg_ask_qty and a.quantity > 100:
                wall_id = ("ASK", round(a.price, 2))
                existing = current_active.get(wall_id)
                first_seen = existing.first_seen if existing else now
                persisted = now - first_seen
                multiple = a.quantity / max(1.0, avg_ask_qty)

                wall = LargeWall(
                    side="ASK",
                    price=a.price,
                    quantity=a.quantity,
                    multiple_of_avg=multiple,
                    first_seen=first_seen,
                    persisted_seconds=persisted,
                    is_spoof=False,
                )
                new_active[wall_id] = wall
                detected_walls.append(wall)

        # Check for spoofing:
        # A wall existed for >= wall_persistence_sec, but suddenly vanished
        # when price got within spoof_cancel_distance_pct of wall price.
        for wall_id, old_wall in current_active.items():
            if wall_id not in new_active:
                # Wall disappeared! Check conditions:
                distance_pct = abs(ltp - old_wall.price) / ltp * 100.0 if ltp > 0 else 999.0
                if old_wall.persisted_seconds >= self.wall_persistence_sec and distance_pct <= self.spoof_cancel_distance_pct:
                    # Spoof detected!
                    old_wall.is_spoof = True
                    spoof_detected = True
                    self._spoof_events[key] = now
                    logger.warning(
                        f"Spoof detected on {key}: {old_wall.side} wall of {old_wall.quantity} "
                        f"at {old_wall.price} canceled as price reached {ltp} (dist: {distance_pct:.2f}%)"
                    )

        # Retain recent spoof alert for 15 seconds
        recent_spoof_ts = self._spoof_events.get(key, 0)
        if (now - recent_spoof_ts) < 15.0:
            spoof_detected = True

        self._active_walls[key] = new_active
        return detected_walls, spoof_detected

feature_engine = FeatureEngine()
