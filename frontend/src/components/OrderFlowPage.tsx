import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Search,
  ArrowUpRight,
  ArrowDownRight,
  Eye,
  Layers,
  Sparkles,
  Info,
  Wallet
} from 'lucide-react';
import type { MarketSnapshot } from '../types/market';
import { analyzeOrderFlow, type OrderFlowAnalysis } from '../services/orderFlowAnalysis';

interface OrderFlowPageProps {
  snapshots: Map<string, MarketSnapshot>;
  onSelectDepth: (instrumentKey: string) => void;
  onTradeStock?: (instrumentKey: string) => void;
  formatINR: (val: number) => string;
  formatVolume: (vol: number) => string;
}

type ConfidenceFilter = 'ALL' | 'STRONG' | 'WHALE';
type OrderFlowSort = 'confidence' | 'change_pct' | 'big_qty' | 'volume';

export const OrderFlowPage: React.FC<OrderFlowPageProps> = ({
  snapshots,
  onSelectDepth,
  onTradeStock,
  formatINR,
  formatVolume,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [confidenceFilter, setConfidenceFilter] = useState<ConfidenceFilter>('ALL');
  const [sortField, setSortField] = useState<OrderFlowSort>('confidence');
  const [mobileColumnTab, setMobileColumnTab] = useState<'UP' | 'DOWN'>('UP');
  const [displayLimit, setDisplayLimit] = useState(25);

  React.useEffect(() => {
    setDisplayLimit(25);
  }, [searchQuery, confidenceFilter, sortField]);

  // Compute order flow analysis for all instruments in snapshots
  const allAnalyses = useMemo(() => {
    const list: OrderFlowAnalysis[] = [];
    snapshots.forEach((snap) => {
      const analysis = analyzeOrderFlow(snap);
      if (analysis) {
        list.push(analysis);
      }
    });
    return list;
  }, [snapshots]);

  // Filter & classify
  const { upsideList, downsideList, stats } = useMemo(() => {
    let list = allAnalyses;

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.instrument_key.toLowerCase().includes(q)
      );
    }

    // Confidence / Whale filter
    if (confidenceFilter === 'STRONG') {
      list = list.filter((a) => a.confidence >= 70);
    } else if (confidenceFilter === 'WHALE') {
      list = list.filter((a) => a.bigOrderQty >= 1000);
    }

    // Sort comparator
    const sortFn = (a: OrderFlowAnalysis, b: OrderFlowAnalysis) => {
      if (sortField === 'confidence') return b.confidence - a.confidence;
      if (sortField === 'change_pct') return Math.abs(b.change_pct) - Math.abs(a.change_pct);
      if (sortField === 'big_qty') return b.bigOrderQty - a.bigOrderQty;
      if (sortField === 'volume') return b.volume - a.volume;
      return 0;
    };

    const up = list.filter((a) => a.direction === 'UP').sort(sortFn);
    const down = list.filter((a) => a.direction === 'DOWN').sort(sortFn);
    const neutralCount = allAnalyses.filter((a) => a.direction === 'NEUTRAL').length;

    let marketBias: 'BULLISH' | 'BEARISH' | 'BALANCED' = 'BALANCED';
    if (up.length > down.length * 1.25) marketBias = 'BULLISH';
    else if (down.length > up.length * 1.25) marketBias = 'BEARISH';

    return {
      upsideList: up,
      downsideList: down,
      stats: {
        totalAnalyzed: allAnalyses.length,
        upsideCount: up.length,
        downsideCount: down.length,
        neutralCount,
        marketBias,
      },
    };
  }, [allAnalyses, searchQuery, confidenceFilter, sortField]);

  const visibleUpside = useMemo(() => upsideList.slice(0, displayLimit), [upsideList, displayLimit]);
  const visibleDownside = useMemo(() => downsideList.slice(0, displayLimit), [downsideList, displayLimit]);

  return (
    <div className="order-flow-page">
      {/* Overview Banner & Stats */}
      <div className="flow-hero-banner">
        <div className="flow-hero-content">
          <div className="flex-center gap-2">
            <Sparkles className="text-cyan" size={20} />
            <h2 className="flow-hero-title">Market Depth Order Flow Predictor</h2>
            <span className="badge-flow-live">Live Order Book Analysis</span>
          </div>
          <p className="flow-hero-desc">
            Real-time algorithmic classification of stocks with <strong>Upside</strong> vs{' '}
            <strong>Downside</strong> momentum derived from big order placements, bid-ask wall depth, and cumulative order book pressure.
          </p>
        </div>

        {/* Market Breadth Cards */}
        <div className="flow-kpi-grid">
          <div className="flow-kpi-card bullish-card">
            <div className="flex-between">
              <span className="flow-kpi-label">Potential Upside</span>
              <TrendingUp className="text-green" size={16} />
            </div>
            <div className="flow-kpi-val text-green">{stats.upsideCount}</div>
            <span className="flow-kpi-sub">Big Buy Walls & Bid Dominance</span>
          </div>

          <div className="flow-kpi-card bearish-card">
            <div className="flex-between">
              <span className="flow-kpi-label">Potential Downside</span>
              <TrendingDown className="text-red" size={16} />
            </div>
            <div className="flow-kpi-val text-red">{stats.downsideCount}</div>
            <span className="flow-kpi-sub">Big Sell Walls & Ask Resistance</span>
          </div>

          <div className="flow-kpi-card bias-card">
            <div className="flex-between">
              <span className="flow-kpi-label">Market Bias</span>
              <Layers className="text-purple" size={16} />
            </div>
            <div
              className={`flow-kpi-val ${
                stats.marketBias === 'BULLISH'
                  ? 'text-green'
                  : stats.marketBias === 'BEARISH'
                  ? 'text-red'
                  : 'text-yellow'
              }`}
            >
              {stats.marketBias}
            </div>
            <span className="flow-kpi-sub">{stats.totalAnalyzed} Stocks Analyzed</span>
          </div>
        </div>
      </div>

      {/* Control Bar: Search & Filter Pills */}
      <div className="flow-controls-bar">
        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder="Search stock symbol (e.g. RELIANCE, TATA)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button className="clear-btn" onClick={() => setSearchQuery('')}>
              ×
            </button>
          )}
        </div>

        <div className="flow-filter-group">
          <span className="text-xs text-muted hide-on-mobile">Signal Tier:</span>
          {(['ALL', 'STRONG', 'WHALE'] as ConfidenceFilter[]).map((f) => (
            <button
              key={f}
              className={`flow-filter-pill ${confidenceFilter === f ? 'active' : ''}`}
              onClick={() => setConfidenceFilter(f)}
            >
              {f === 'ALL' && 'All Signals'}
              {f === 'STRONG' && 'High Confidence (≥70%)'}
              {f === 'WHALE' && 'Whale Orders (1K+ Qty)'}
            </button>
          ))}
        </div>

        <div className="flow-sort-group hide-on-mobile">
          <span className="text-xs text-muted">Sort:</span>
          <select
            className="flow-sort-select"
            value={sortField}
            onChange={(e) => setSortField(e.target.value as OrderFlowSort)}
          >
            <option value="confidence">Confidence Score</option>
            <option value="big_qty">Big Order Size</option>
            <option value="change_pct">Day Change %</option>
            <option value="volume">Trading Volume</option>
          </select>
        </div>
      </div>

      {/* Mobile Column Switcher (Tab toggle on small screens) */}
      <div className="flow-mobile-tabs show-on-mobile">
        <button
          className={`flow-mobile-tab-btn up-tab ${mobileColumnTab === 'UP' ? 'active' : ''}`}
          onClick={() => setMobileColumnTab('UP')}
        >
          <TrendingUp size={15} />
          <span>Upside Potential ({upsideList.length})</span>
        </button>
        <button
          className={`flow-mobile-tab-btn down-tab ${mobileColumnTab === 'DOWN' ? 'active' : ''}`}
          onClick={() => setMobileColumnTab('DOWN')}
        >
          <TrendingDown size={15} />
          <span>Downside Potential ({downsideList.length})</span>
        </button>
      </div>

      {/* Two Classified Columns Container */}
      <div className="flow-columns-container">
        {/* COLUMN 1: POTENTIAL UPSIDE */}
        <div
          className={`flow-column upside-column ${
            mobileColumnTab === 'UP' ? 'mobile-active' : 'mobile-hidden'
          }`}
        >
          <div className="flow-col-header upside-col-header">
            <div className="flex-center gap-2">
              <div className="flow-col-icon-box up">
                <TrendingUp size={18} />
              </div>
              <div>
                <h3 className="flow-col-title text-green">POTENTIAL UPSIDE</h3>
                <span className="flow-col-subtitle">
                  Whale Buy Walls & Strong Bid Support Floors
                </span>
              </div>
            </div>
            <span className="badge-count-green">{upsideList.length} Stocks</span>
          </div>

          <div className="flow-cards-scroll">
            {upsideList.length === 0 ? (
              <div className="flow-empty-box">
                <Info size={24} className="text-muted" />
                <p>No upside order flow signals match current filters.</p>
              </div>
            ) : (
              <>
                {visibleUpside.map((item) => (
                  <div key={item.instrument_key} className="flow-card upside-card">
                    {/* Card Header: Symbol, LTP, Change */}
                    <div className="flow-card-head">
                      <div className="flow-stock-meta">
                        <span className="flow-symbol">{item.symbol}</span>
                        <span className="badge-nse">NSE</span>
                      </div>
                      <div className="flow-price-meta">
                        <span className="flow-ltp text-green">₹{formatINR(item.ltp)}</span>
                        <span
                          className={`flow-change ${
                            item.change >= 0 ? 'text-green' : 'text-red'
                          }`}
                        >
                          {item.change >= 0 ? '+' : ''}
                          {item.change_pct.toFixed(2)}%
                        </span>
                      </div>
                    </div>

                    {/* Big Order Placement Callout */}
                    <div className="big-order-callout buy-callout">
                      <div className="callout-header">
                        <span className="callout-tag text-green">
                          <ArrowUpRight size={13} /> {item.signalTitle}
                        </span>
                        <span className="confidence-pill green-pill">
                          {item.confidence}% Confidence
                        </span>
                      </div>
                      <div className="callout-body">
                        <div className="callout-metric">
                          <span className="lbl">Big Order Price:</span>
                          <strong className="val text-white">
                            ₹{formatINR(item.bigOrderPrice)}
                          </strong>
                        </div>
                        <div className="callout-metric">
                          <span className="lbl">Wall Quantity:</span>
                          <strong className="val text-green">
                            {formatVolume(item.bigOrderQty)} shares
                          </strong>
                        </div>
                        <div className="callout-metric">
                          <span className="lbl">Distance from LTP:</span>
                          <span className="val text-cyan">
                            {item.bigOrderDistancePct.toFixed(2)}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Order Book Depth Imbalance Bar */}
                    <div className="flow-depth-gauge">
                      <div className="gauge-labels">
                        <span className="text-green font-mono">
                          Bids {item.buyRatio}% ({formatVolume(item.totalBuyQty)})
                        </span>
                        <span className="text-red font-mono">
                          Asks {item.sellRatio}% ({formatVolume(item.totalSellQty)})
                        </span>
                      </div>
                      <div className="gauge-bar-track">
                        <div
                          className="gauge-bar-fill buy-fill"
                          style={{ width: `${item.buyRatio}%` }}
                        />
                        <div
                          className="gauge-bar-fill sell-fill"
                          style={{ width: `${item.sellRatio}%` }}
                        />
                      </div>
                    </div>

                    {/* Rationale Thesis */}
                    <div className="flow-rationale">
                      <span className="rationale-label">Market Decision Flow:</span>
                      <p className="rationale-text">{item.rationale}</p>
                    </div>

                    {/* Card Footer: View 15-Lvl Depth Action */}
                    <div className="flow-card-footer">
                      <span className="support-badge text-green">
                        {item.supportResistanceLevel}
                      </span>
                      <div className="flex-center gap-2">
                        {onTradeStock && (
                          <button
                            className="btn-inspect-depth"
                            style={{ borderColor: 'rgba(0, 230, 118, 0.4)', color: '#00e676' }}
                            onClick={() => onTradeStock(item.instrument_key)}
                            title="Place Virtual Order on this Stock"
                          >
                            <Wallet size={12} />
                            <span>Trade</span>
                          </button>
                        )}
                        <button
                          className="btn-inspect-depth"
                          onClick={() => onSelectDepth(item.instrument_key)}
                        >
                          <Eye size={12} />
                          <span>Inspect 15-Lvl Depth</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {upsideList.length > visibleUpside.length && (
                  <div style={{ textAlign: 'center', padding: '12px' }}>
                    <button
                      type="button"
                      className="btn btn-outline-cyan btn-sm full-width"
                      onClick={() => setDisplayLimit((prev) => prev + 25)}
                    >
                      Show More ({upsideList.length - visibleUpside.length} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* COLUMN 2: POTENTIAL DOWNSIDE */}
        <div
          className={`flow-column downside-column ${
            mobileColumnTab === 'DOWN' ? 'mobile-active' : 'mobile-hidden'
          }`}
        >
          <div className="flow-col-header downside-col-header">
            <div className="flex-center gap-2">
              <div className="flow-col-icon-box down">
                <TrendingDown size={18} />
              </div>
              <div>
                <h3 className="flow-col-title text-red">POTENTIAL DOWNSIDE</h3>
                <span className="flow-col-subtitle">
                  Whale Sell Walls & Heavy Ask Resistance Overhang
                </span>
              </div>
            </div>
            <span className="badge-count-red">{downsideList.length} Stocks</span>
          </div>

          <div className="flow-cards-scroll">
            {downsideList.length === 0 ? (
              <div className="flow-empty-box">
                <Info size={24} className="text-muted" />
                <p>No downside order flow signals match current filters.</p>
              </div>
            ) : (
              <>
                {visibleDownside.map((item) => (
                  <div key={item.instrument_key} className="flow-card downside-card">
                    {/* Card Header: Symbol, LTP, Change */}
                    <div className="flow-card-head">
                      <div className="flow-stock-meta">
                        <span className="flow-symbol">{item.symbol}</span>
                        <span className="badge-nse">NSE</span>
                      </div>
                      <div className="flow-price-meta">
                        <span className="flow-ltp text-red">₹{formatINR(item.ltp)}</span>
                        <span
                          className={`flow-change ${
                            item.change >= 0 ? 'text-green' : 'text-red'
                          }`}
                        >
                          {item.change >= 0 ? '+' : ''}
                          {item.change_pct.toFixed(2)}%
                        </span>
                      </div>
                    </div>

                    {/* Big Order Placement Callout */}
                    <div className="big-order-callout sell-callout">
                      <div className="callout-header">
                        <span className="callout-tag text-red">
                          <ArrowDownRight size={13} /> {item.signalTitle}
                        </span>
                        <span className="confidence-pill red-pill">
                          {item.confidence}% Confidence
                        </span>
                      </div>
                      <div className="callout-body">
                        <div className="callout-metric">
                          <span className="lbl">Big Order Price:</span>
                          <strong className="val text-white">
                            ₹{formatINR(item.bigOrderPrice)}
                          </strong>
                        </div>
                        <div className="callout-metric">
                          <span className="lbl">Wall Quantity:</span>
                          <strong className="val text-red">
                            {formatVolume(item.bigOrderQty)} shares
                          </strong>
                        </div>
                        <div className="callout-metric">
                          <span className="lbl">Distance from LTP:</span>
                          <span className="val text-yellow">
                            +{Math.abs(item.bigOrderDistancePct).toFixed(2)}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Order Book Depth Imbalance Bar */}
                    <div className="flow-depth-gauge">
                      <div className="gauge-labels">
                        <span className="text-green font-mono">
                          Bids {item.buyRatio}% ({formatVolume(item.totalBuyQty)})
                        </span>
                        <span className="text-red font-mono">
                          Asks {item.sellRatio}% ({formatVolume(item.totalSellQty)})
                        </span>
                      </div>
                      <div className="gauge-bar-track">
                        <div
                          className="gauge-bar-fill buy-fill"
                          style={{ width: `${item.buyRatio}%` }}
                        />
                        <div
                          className="gauge-bar-fill sell-fill"
                          style={{ width: `${item.sellRatio}%` }}
                        />
                      </div>
                    </div>

                    {/* Rationale Thesis */}
                    <div className="flow-rationale">
                      <span className="rationale-label">Market Decision Flow:</span>
                      <p className="rationale-text">{item.rationale}</p>
                    </div>

                    {/* Card Footer: View 15-Lvl Depth Action */}
                    <div className="flow-card-footer">
                      <span className="support-badge text-red">
                        {item.supportResistanceLevel}
                      </span>
                      <div className="flex-center gap-2">
                        {onTradeStock && (
                          <button
                            className="btn-inspect-depth"
                            style={{ borderColor: 'rgba(255, 51, 102, 0.4)', color: '#ff3366' }}
                            onClick={() => onTradeStock(item.instrument_key)}
                            title="Place Virtual Order on this Stock"
                          >
                            <Wallet size={12} />
                            <span>Trade</span>
                          </button>
                        )}
                        <button
                          className="btn-inspect-depth"
                          onClick={() => onSelectDepth(item.instrument_key)}
                        >
                          <Eye size={12} />
                          <span>Inspect 15-Lvl Depth</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {downsideList.length > visibleDownside.length && (
                  <div style={{ textAlign: 'center', padding: '12px' }}>
                    <button
                      type="button"
                      className="btn btn-outline-cyan btn-sm full-width"
                      onClick={() => setDisplayLimit((prev) => prev + 25)}
                    >
                      Show More ({downsideList.length - visibleDownside.length} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
