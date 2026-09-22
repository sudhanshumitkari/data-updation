import type { MarketSnapshot } from '../types/market';

export type FlowDirection = 'UP' | 'DOWN' | 'NEUTRAL';

export interface OrderFlowAnalysis {
  instrument_key: string;
  symbol: string;
  ltp: number;
  change: number;
  change_pct: number;
  volume: number;
  direction: FlowDirection;
  confidence: number; // 50 to 98%

  // Big Order details
  bigOrderType: 'BID' | 'ASK' | 'NONE';
  bigOrderPrice: number;
  bigOrderQty: number;
  bigOrderDistancePct: number;

  // Order book pressure
  buyRatio: number;
  sellRatio: number;
  totalBuyQty: number;
  totalSellQty: number;

  // Decision & Rationale
  signalTitle: string;
  rationale: string;
  supportResistanceLevel: string;
}

export interface OrderFlowStats {
  totalAnalyzed: number;
  upsideCount: number;
  downsideCount: number;
  neutralCount: number;
  marketBias: 'BULLISH' | 'BEARISH' | 'BALANCED';
}

/**
 * Analyzes market depth bid-ask quotes and big order placement
 * to classify stocks with Upside vs Downside potential.
 */
export function analyzeOrderFlow(snap: MarketSnapshot): OrderFlowAnalysis | null {
  // Require minimum basic price information
  if (!snap.ltp || snap.ltp <= 0) return null;

  const quotes = snap.depth || [];

  // Determine top orders across available depth
  let maxBidQty = snap.bid_qty || 0;
  let maxBidPrice = snap.bid_price || 0;
  let maxAskQty = snap.ask_qty || 0;
  let maxAskPrice = snap.ask_price || 0;

  for (const q of quotes) {
    if (q.bid_qty > maxBidQty && q.bid_price > 0) {
      maxBidQty = q.bid_qty;
      maxBidPrice = q.bid_price;
    }
    if (q.ask_qty > maxAskQty && q.ask_price > 0) {
      maxAskQty = q.ask_qty;
      maxAskPrice = q.ask_price;
    }
  }

  // Calculate total order book liquidity
  const tbq = snap.total_buy_qty > 0
    ? snap.total_buy_qty
    : quotes.reduce((acc, q) => acc + (q.bid_qty || 0), snap.bid_qty || 0);

  const tsq = snap.total_sell_qty > 0
    ? snap.total_sell_qty
    : quotes.reduce((acc, q) => acc + (q.ask_qty || 0), snap.ask_qty || 0);

  const totalQ = tbq + tsq;
  if (totalQ === 0 && snap.volume === 0) {
    return null;
  }

  const buyRatio = totalQ > 0 ? (tbq / totalQ) * 100 : 50;
  const sellRatio = totalQ > 0 ? (tsq / totalQ) * 100 : 50;

  // Compare Big Bid vs Big Ask
  const bidDominance = maxAskQty > 0 ? maxBidQty / maxAskQty : maxBidQty > 0 ? 3 : 1;
  const askDominance = maxBidQty > 0 ? maxAskQty / maxBidQty : maxAskQty > 0 ? 3 : 1;

  let direction: FlowDirection = 'NEUTRAL';
  let confidence = 50;
  let bigOrderType: 'BID' | 'ASK' | 'NONE' = 'NONE';
  let bigOrderPrice = 0;
  let bigOrderQty = 0;
  let signalTitle = 'Balanced Order Flow';
  let rationale = 'Bids and Asks are relatively balanced near current market price.';
  let supportResistanceLevel = 'Equilibrium';

  // UPSIDE BIAS: Big Bid order wall or strong buyer order flow
  if ((maxBidQty > 0 && bidDominance >= 1.35 && buyRatio >= 52) || buyRatio >= 62) {
    direction = 'UP';
    bigOrderType = 'BID';
    bigOrderPrice = maxBidPrice > 0 ? maxBidPrice : snap.bid_price || snap.ltp;
    bigOrderQty = maxBidQty;

    // Confidence score based on depth imbalance and wall size
    const imbalanceWeight = Math.min((buyRatio - 50) * 1.2, 35);
    const wallWeight = Math.min((bidDominance - 1) * 15, 20);
    confidence = Math.min(Math.round(55 + imbalanceWeight + wallWeight), 96);

    const distPct = snap.ltp > 0 ? ((bigOrderPrice - snap.ltp) / snap.ltp) * 100 : 0;
    supportResistanceLevel = `Support Wall at ₹${bigOrderPrice.toFixed(2)}`;

    signalTitle = `Whale Buy Wall @ ₹${bigOrderPrice.toFixed(2)}`;
    rationale = `Large institutional bid wall of ${bigOrderQty.toLocaleString('en-IN')} shares placed at ₹${bigOrderPrice.toFixed(2)} (${Math.abs(distPct).toFixed(2)}% ${distPct <= 0 ? 'below' : 'at'} LTP). Heavy buying absorption creates a strong floor, driving order flow to the upside.`;
  }
  // DOWNSIDE BIAS: Big Ask order wall or strong seller order flow
  else if ((maxAskQty > 0 && askDominance >= 1.35 && sellRatio >= 52) || sellRatio >= 62) {
    direction = 'DOWN';
    bigOrderType = 'ASK';
    bigOrderPrice = maxAskPrice > 0 ? maxAskPrice : snap.ask_price || snap.ltp;
    bigOrderQty = maxAskQty;

    // Confidence score based on depth imbalance and wall size
    const imbalanceWeight = Math.min((sellRatio - 50) * 1.2, 35);
    const wallWeight = Math.min((askDominance - 1) * 15, 20);
    confidence = Math.min(Math.round(55 + imbalanceWeight + wallWeight), 96);

    const distPct = snap.ltp > 0 ? ((bigOrderPrice - snap.ltp) / snap.ltp) * 100 : 0;
    supportResistanceLevel = `Resistance Ceiling at ₹${bigOrderPrice.toFixed(2)}`;

    signalTitle = `Whale Sell Wall @ ₹${bigOrderPrice.toFixed(2)}`;
    rationale = `Heavy sell order wall of ${bigOrderQty.toLocaleString('en-IN')} shares placed at ₹${bigOrderPrice.toFixed(2)} (+${Math.abs(distPct).toFixed(2)}% above LTP). Substantial supply overhead caps prices, signaling downward pressure.`;
  } else {
    // If not strong enough to be UP or DOWN, pick the dominant side with lower confidence
    if (buyRatio > 55) {
      direction = 'UP';
      bigOrderType = 'BID';
      bigOrderPrice = maxBidPrice || snap.ltp;
      bigOrderQty = maxBidQty;
      confidence = Math.round(50 + (buyRatio - 50));
      signalTitle = `Moderate Buyer Interest`;
      supportResistanceLevel = `Minor Support ₹${bigOrderPrice.toFixed(2)}`;
      rationale = `Buyer depth exceeds seller depth (${buyRatio.toFixed(1)}% TBQ). Favorable upward bias if volume picks up.`;
    } else if (sellRatio > 55) {
      direction = 'DOWN';
      bigOrderType = 'ASK';
      bigOrderPrice = maxAskPrice || snap.ltp;
      bigOrderQty = maxAskQty;
      confidence = Math.round(50 + (sellRatio - 50));
      signalTitle = `Moderate Seller Overhang`;
      supportResistanceLevel = `Minor Resistance ₹${bigOrderPrice.toFixed(2)}`;
      rationale = `Seller depth exceeds buyer depth (${sellRatio.toFixed(1)}% TSQ). Favorable downward bias unless absorbed by buyers.`;
    }
  }

  const bigOrderDistancePct =
    snap.ltp > 0 && bigOrderPrice > 0
      ? ((bigOrderPrice - snap.ltp) / snap.ltp) * 100
      : 0;

  return {
    instrument_key: snap.instrument_key,
    symbol: snap.symbol,
    ltp: snap.ltp,
    change: snap.change,
    change_pct: snap.change_pct,
    volume: snap.volume,
    direction,
    confidence,
    bigOrderType,
    bigOrderPrice,
    bigOrderQty,
    bigOrderDistancePct,
    buyRatio: parseFloat(buyRatio.toFixed(1)),
    sellRatio: parseFloat(sellRatio.toFixed(1)),
    totalBuyQty: tbq,
    totalSellQty: tsq,
    signalTitle,
    rationale,
    supportResistanceLevel,
  };
}

