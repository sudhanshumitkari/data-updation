import React, { useState, useMemo } from 'react';
import {
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Target,
  Shield,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  X,
  Clock,
  Briefcase,
  Play,
  Search,
  Zap,
  Activity,
} from 'lucide-react';
import type { MarketSnapshot } from '../types/market';
import type {
  OrderSide,
  OrderType,
  PaperTradingAccount,
  PaperPosition,
  PaperOrder,
} from '../types/trading';
import type { GoogleUser } from '../types/auth';
import { PaperTradingService } from '../services/paperTradingService';
import rawInstruments from '../data/instruments.json';

interface PaperTradingPageProps {
  snapshots: Map<string, MarketSnapshot>;
  account: PaperTradingAccount;
  onUpdateAccount: (account: PaperTradingAccount) => void;
  formatINR: (val: number) => string;
  formatVolume: (vol: number) => string;
  initialStockKey?: string | null;
  currentUser?: GoogleUser | null;
  onOpenGoogleLogin?: () => void;
  globalOrders?: PaperOrder[];
  apiBase?: string;
}

export const PaperTradingPage: React.FC<PaperTradingPageProps> = ({
  snapshots,
  account,
  onUpdateAccount,
  formatINR,
  initialStockKey,
  currentUser,
  onOpenGoogleLogin,
  globalOrders = [],
  apiBase,
}) => {
  const myOrders = useMemo(() => {
    if (!currentUser?.email) return [];
    const cleanEmail = currentUser.email.trim().toLowerCase();
    return globalOrders.filter(
      (o) => o.user_email && o.user_email.trim().toLowerCase() === cleanEmail
    );
  }, [globalOrders, currentUser?.email]);

  // Order Form State
  const [selectedKey, setSelectedKey] = useState<string>(() => {
    if (initialStockKey && snapshots.has(initialStockKey)) return initialStockKey;
    return rawInstruments[0]?.instrument_key || 'NSE_EQ|INE002A01018';
  });

  const [searchFilter, setSearchFilter] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const [orderSide, setOrderSide] = useState<OrderSide>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('MARKET');
  const [quantity, setQuantity] = useState<number>(10);
  const [customPrice, setCustomPrice] = useState<string>('');
  const [targetPrice, setTargetPrice] = useState<string>('');
  const [stopLossPrice, setStopLossPrice] = useState<string>('');
  const [orderFeedback, setOrderFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Active Bottom Tab
  const [activeBottomTab, setActiveBottomTab] = useState<'positions' | 'pending' | 'history' | 'feed'>('positions');
  const [feedFilter, setFeedFilter] = useState<'all' | 'mine'>('all');

  // Currently selected stock snapshot
  const activeSnap = useMemo(() => {
    return (
      snapshots.get(selectedKey) || {
        instrument_key: selectedKey,
        symbol: selectedKey.split('|')[1] || 'STOCK',
        ltp: 0,
        change: 0,
        change_pct: 0,
        high: 0,
        low: 0,
        open: 0,
        close: 0,
        prev_close: 0,
        volume: 0,
        bid_price: 0,
        ask_price: 0,
        bid_qty: 0,
        ask_qty: 0,
        total_buy_qty: 0,
        total_sell_qty: 0,
        last_trade_time: 0,
        update_count: 0,
        price_direction: 0,
      }
    );
  }, [snapshots, selectedKey]);

  // Instruments search list for dropdown
  const filteredInstruments = useMemo(() => {
    if (!searchFilter.trim()) return rawInstruments.slice(0, 30);
    const q = searchFilter.toLowerCase().trim();
    return rawInstruments
      .filter((inst) => inst.symbol.toLowerCase().includes(q) || inst.name.toLowerCase().includes(q))
      .slice(0, 30);
  }, [searchFilter]);

  // Derived effective entry price
  const effectivePrice = useMemo(() => {
    if (orderType === 'MARKET') {
      return activeSnap.ltp > 0 ? activeSnap.ltp : parseFloat(customPrice) || 0;
    }
    return parseFloat(customPrice) || activeSnap.ltp || 0;
  }, [orderType, customPrice, activeSnap.ltp]);

  const numTarget = parseFloat(targetPrice) || 0;
  const numStopLoss = parseFloat(stopLossPrice) || 0;

  // Investment and risk/reward calculations
  const requiredCapital = effectivePrice * quantity;

  const potentialProfit = useMemo(() => {
    if (!numTarget || numTarget <= 0 || effectivePrice <= 0) return 0;
    return orderSide === 'BUY'
      ? (numTarget - effectivePrice) * quantity
      : (effectivePrice - numTarget) * quantity;
  }, [numTarget, effectivePrice, quantity, orderSide]);

  const potentialProfitPct = useMemo(() => {
    if (effectivePrice <= 0 || potentialProfit === 0) return 0;
    return (potentialProfit / requiredCapital) * 100;
  }, [potentialProfit, requiredCapital, effectivePrice]);

  const potentialLoss = useMemo(() => {
    if (!numStopLoss || numStopLoss <= 0 || effectivePrice <= 0) return 0;
    return orderSide === 'BUY'
      ? (effectivePrice - numStopLoss) * quantity
      : (numStopLoss - effectivePrice) * quantity;
  }, [numStopLoss, effectivePrice, quantity, orderSide]);

  const potentialLossPct = useMemo(() => {
    if (effectivePrice <= 0 || potentialLoss === 0) return 0;
    return (potentialLoss / requiredCapital) * 100;
  }, [potentialLoss, requiredCapital, effectivePrice]);

  // Quick target and stop loss helpers
  const applyTargetPct = (pct: number) => {
    if (effectivePrice <= 0) return;
    const factor = orderSide === 'BUY' ? 1 + pct / 100 : 1 - pct / 100;
    setTargetPrice((effectivePrice * factor).toFixed(2));
  };

  const applyStopLossPct = (pct: number) => {
    if (effectivePrice <= 0) return;
    const factor = orderSide === 'BUY' ? 1 - pct / 100 : 1 + pct / 100;
    setStopLossPrice((effectivePrice * factor).toFixed(2));
  };

  // Portfolio aggregates
  const portfolioMetrics = useMemo(() => {
    let totalInvested = 0;
    let totalCurrentValue = 0;
    let unrealizedPnl = 0;

    for (const pos of account.positions) {
      const snap = snapshots.get(pos.instrument_key);
      const curLtp = snap && snap.ltp > 0 ? snap.ltp : pos.entry_price;
      const curVal = curLtp * pos.quantity;
      const pnl =
        pos.side === 'BUY'
          ? (curLtp - pos.entry_price) * pos.quantity
          : (pos.entry_price - curLtp) * pos.quantity;

      totalInvested += pos.invested_amount;
      totalCurrentValue += curVal;
      unrealizedPnl += pnl;
    }

    const pendingReserved = account.pending_orders.reduce(
      (acc, ord) => acc + ord.entry_price * ord.quantity,
      0
    );

    const totalPortfolioValue = account.cash_balance + totalInvested + unrealizedPnl + pendingReserved;
    const totalPnl = account.realized_pnl + unrealizedPnl;
    const totalPnlPct = account.initial_balance > 0 ? (totalPnl / account.initial_balance) * 100 : 0;

    const winningTrades = account.closed_trades.filter((t) => t.pnl > 0).length;
    const winRate = account.closed_trades.length > 0
      ? (winningTrades / account.closed_trades.length) * 100
      : 0;

    return {
      totalPortfolioValue,
      totalInvested,
      pendingReserved,
      unrealizedPnl,
      totalPnl,
      totalPnlPct,
      winRate,
      totalTrades: account.closed_trades.length,
    };
  }, [account, snapshots]);

  // Handle Order Submit
  const handlePlaceOrder = (e: React.FormEvent) => {
    e.preventDefault();
    setOrderFeedback(null);

    const res = PaperTradingService.placeOrder(account, {
      instrument_key: selectedKey,
      symbol: activeSnap.symbol,
      side: orderSide,
      order_type: orderType,
      quantity,
      price: effectivePrice,
      target_price: numTarget > 0 ? numTarget : undefined,
      stop_loss: numStopLoss > 0 ? numStopLoss : undefined,
      currentLtp: activeSnap.ltp,
      user_email: currentUser?.email,
      user_name: currentUser?.name,
      user_picture: currentUser?.picture,
      apiBase,
    });

    if (res.success) {
      onUpdateAccount(res.account);
      setOrderFeedback({ type: 'success', text: res.message });
      // Reset targets optionally or keep for quick trades
      setTimeout(() => setOrderFeedback(null), 5000);
    } else {
      setOrderFeedback({ type: 'error', text: res.message });
    }
  };

  // Close position manually
  const handleManualExit = (position: PaperPosition) => {
    const snap = snapshots.get(position.instrument_key);
    const exitPrice = snap && snap.ltp > 0 ? snap.ltp : position.entry_price;
    const updated = PaperTradingService.closePosition(account, position.id, exitPrice, 'MANUAL_EXIT', apiBase);
    onUpdateAccount(updated);
  };

  // Cancel pending limit order
  const handleCancelOrder = (orderId: string) => {
    const updated = PaperTradingService.cancelPendingOrder(account, orderId, apiBase);
    onUpdateAccount(updated);
  };

  // Reset account balance
  const handleResetBalance = () => {
    if (window.confirm('Are you sure you want to reset your Paper Trading account? This will restore dummy cash to ₹10,00,000 and clear all open positions.')) {
      const fresh = PaperTradingService.resetAccount(currentUser?.email);
      onUpdateAccount(fresh);
      setOrderFeedback({ type: 'success', text: 'Paper trading account reset to ₹10,00,000 dummy cash.' });
      setTimeout(() => setOrderFeedback(null), 4000);
    }
  };

  return (
    <div className="paper-trading-page">
      {/* Google User Authentication Banner */}
      {currentUser ? (
        <div className="google-session-bar">
          <div className="google-session-info">
            {currentUser.picture ? (
              <img
                src={currentUser.picture}
                alt={currentUser.name}
                className="google-session-avatar"
              />
            ) : (
              <div className="google-session-initial">
                {(currentUser.name || 'G').charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <div className="google-session-title">
                <span className="font-semibold text-white">{currentUser.name}</span>
                <span className="google-email-chip font-mono">{currentUser.email}</span>
                <span className="google-status-pill">
                  <CheckCircle2 size={12} className="text-green" />
                  <span>Google Account Linked</span>
                </span>
              </div>
              <p className="text-xs text-muted">
                All placed orders are automatically synchronized to this Gmail login across all devices.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="google-login-callout">
          <div className="google-callout-text">
            <svg width="22" height="22" viewBox="0 0 24 24" className="google-icon-svg">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <div>
              <strong className="text-white">Sign in with Google</strong>
              <p className="text-xs text-muted">
                Log in via Google Gmail to save your orders and see orders placed by anyone in real time.
              </p>
            </div>
          </div>
          {onOpenGoogleLogin && (
            <button type="button" className="btn-callout-login" onClick={onOpenGoogleLogin}>
              Sign in with Google
            </button>
          )}
        </div>
      )}

      {/* Portfolio Header Bar */}
      <div className="paper-portfolio-header">
        <div className="portfolio-stat-main">
          <div className="flex-center gap-2">
            <Wallet className="text-cyan" size={20} />
            <span className="stat-label">Virtual Portfolio Value</span>
            <span className="badge-demo-mode">₹10 Lakhs Demo Cash</span>
          </div>
          <div className="portfolio-value-amount">
            ₹{formatINR(portfolioMetrics.totalPortfolioValue)}
            <span
              className={`portfolio-pnl-pill ${
                portfolioMetrics.totalPnl >= 0 ? 'text-green' : 'text-red'
              }`}
            >
              {portfolioMetrics.totalPnl >= 0 ? '+' : ''}
              ₹{formatINR(portfolioMetrics.totalPnl)} ({portfolioMetrics.totalPnlPct.toFixed(2)}%)
            </span>
          </div>
        </div>

        <div className="portfolio-stats-grid">
          <div className="stat-card">
            <span className="lbl">Available Cash</span>
            <span className="val text-white font-mono">₹{formatINR(account.cash_balance)}</span>
          </div>
          <div className="stat-card">
            <span className="lbl">Invested Capital</span>
            <span className="val text-cyan font-mono">₹{formatINR(portfolioMetrics.totalInvested)}</span>
          </div>
          <div className="stat-card">
            <span className="lbl">Live Unrealized P&L</span>
            <span
              className={`val font-mono ${
                portfolioMetrics.unrealizedPnl >= 0 ? 'text-green' : 'text-red'
              }`}
            >
              {portfolioMetrics.unrealizedPnl >= 0 ? '+' : ''}
              ₹{formatINR(portfolioMetrics.unrealizedPnl)}
            </span>
          </div>
          <div className="stat-card">
            <span className="lbl">Realized P&L</span>
            <span
              className={`val font-mono ${
                account.realized_pnl >= 0 ? 'text-green' : 'text-red'
              }`}
            >
              {account.realized_pnl >= 0 ? '+' : ''}
              ₹{formatINR(account.realized_pnl)}
            </span>
          </div>
          <div className="stat-card hide-on-mobile">
            <span className="lbl">Win Rate</span>
            <span className="val text-purple font-mono">
              {portfolioMetrics.winRate.toFixed(1)}% ({portfolioMetrics.totalTrades} Trades)
            </span>
          </div>
        </div>

        <button
          className="btn-reset-balance"
          onClick={handleResetBalance}
          title="Reset Dummy Balance to ₹10 Lakhs"
        >
          <RotateCcw size={13} />
          <span>Reset Balance</span>
        </button>
      </div>

      {/* Main Trading Layout: Order Pad on Left, Tables on Right */}
      <div className="paper-trading-grid">
        {/* Left Column: Order Placement Pad */}
        <div className="paper-order-pad-card">
          <div className="order-pad-header">
            <div className="flex-center gap-2">
              <Zap className="text-yellow" size={17} />
              <h3 className="order-pad-title">Place Virtual Order</h3>
            </div>
            <span className="text-xs text-muted">Simulated Real-Time Execution</span>
          </div>

          <form onSubmit={handlePlaceOrder} className="order-pad-form">
            {/* Stock Search / Selector */}
            <div className="form-group-field">
              <label>Select Stock ({rawInstruments.length} NSE Instruments)</label>
              <div className="stock-selector-container">
                <div
                  className="stock-select-trigger"
                  onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                >
                  <div className="flex-center gap-2">
                    <span className="symbol-pill">{activeSnap.symbol}</span>
                    <span className="badge-nse">NSE</span>
                  </div>
                  <div className="flex-center gap-2">
                    <span className="ltp-live text-cyan font-mono">
                      {activeSnap.ltp > 0 ? `₹${formatINR(activeSnap.ltp)}` : 'Awaiting Tick'}
                    </span>
                    <span
                      className={`change-tag ${
                        activeSnap.change >= 0 ? 'text-green' : 'text-red'
                      }`}
                    >
                      {activeSnap.change >= 0 ? '+' : ''}
                      {activeSnap.change_pct.toFixed(2)}%
                    </span>
                  </div>
                </div>

                {isDropdownOpen && (
                  <div className="stock-dropdown-menu">
                    <div className="dropdown-search-box">
                      <Search size={14} className="text-muted" />
                      <input
                        type="text"
                        placeholder="Search stock symbol..."
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        autoFocus
                      />
                      {searchFilter && (
                        <button type="button" onClick={() => setSearchFilter('')}>
                          ×
                        </button>
                      )}
                    </div>
                    <div className="dropdown-items-list">
                      {filteredInstruments.map((inst) => {
                        const snap = snapshots.get(inst.instrument_key);
                        return (
                          <div
                            key={inst.instrument_key}
                            className={`dropdown-item ${
                              selectedKey === inst.instrument_key ? 'active' : ''
                            }`}
                            onClick={() => {
                              setSelectedKey(inst.instrument_key);
                              setIsDropdownOpen(false);
                              setSearchFilter('');
                              // Reset custom limit price to current LTP if in limit mode
                              if (snap && snap.ltp > 0) {
                                setCustomPrice(snap.ltp.toFixed(2));
                              }
                            }}
                          >
                            <div>
                              <strong className="item-symbol">{inst.symbol}</strong>
                              <span className="item-name text-muted">{inst.name}</span>
                            </div>
                            <div className="text-right">
                              <span className="font-mono text-cyan">
                                {snap && snap.ltp > 0 ? `₹${formatINR(snap.ltp)}` : '-'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Order Side Selector: BUY (Long) vs SELL (Short) */}
            <div className="order-side-tabs">
              <button
                type="button"
                className={`side-tab buy-tab ${orderSide === 'BUY' ? 'active' : ''}`}
                onClick={() => setOrderSide('BUY')}
              >
                <ArrowUpRight size={15} />
                <span>BUY (LONG)</span>
              </button>
              <button
                type="button"
                className={`side-tab sell-tab ${orderSide === 'SELL' ? 'active' : ''}`}
                onClick={() => setOrderSide('SELL')}
              >
                <ArrowDownRight size={15} />
                <span>SELL (SHORT)</span>
              </button>
            </div>

            {/* Order Type: MARKET vs LIMIT */}
            <div className="order-type-tabs">
              <button
                type="button"
                className={`type-tab ${orderType === 'MARKET' ? 'active' : ''}`}
                onClick={() => setOrderType('MARKET')}
              >
                Market Order (Instant)
              </button>
              <button
                type="button"
                className={`type-tab ${orderType === 'LIMIT' ? 'active' : ''}`}
                onClick={() => {
                  setOrderType('LIMIT');
                  if (!customPrice && activeSnap.ltp > 0) {
                    setCustomPrice(activeSnap.ltp.toFixed(2));
                  }
                }}
              >
                Limit Order (Specific Price)
              </button>
            </div>

            {/* Quantity and Price Row */}
            <div className="form-row-2">
              <div className="form-group-field">
                <label>Quantity (Shares)</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  className="pad-input"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                  required
                />
                <div className="quick-qty-pills">
                  {[10, 25, 50, 100, 500].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      className={`quick-pill ${quantity === qty ? 'active' : ''}`}
                      onClick={() => setQuantity(qty)}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group-field">
                <label>
                  {orderType === 'MARKET' ? 'Execution Price (LTP)' : 'Specific Entry Price (₹)'}
                </label>
                <input
                  type="number"
                  step="0.05"
                  className={`pad-input ${orderType === 'MARKET' ? 'input-disabled' : ''}`}
                  placeholder={activeSnap.ltp > 0 ? activeSnap.ltp.toFixed(2) : '0.00'}
                  value={orderType === 'MARKET' ? (activeSnap.ltp > 0 ? `₹${formatINR(activeSnap.ltp)}` : 'Market Price') : customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  readOnly={orderType === 'MARKET'}
                  required={orderType === 'LIMIT'}
                />
                {orderType === 'LIMIT' && activeSnap.ltp > 0 && (
                  <div className="quick-qty-pills">
                    <button
                      type="button"
                      className="quick-pill"
                      onClick={() => setCustomPrice(activeSnap.ltp.toFixed(2))}
                    >
                      Current LTP
                    </button>
                    <button
                      type="button"
                      className="quick-pill"
                      onClick={() => setCustomPrice((activeSnap.ltp * 0.99).toFixed(2))}
                    >
                      -1% Dip
                    </button>
                    <button
                      type="button"
                      className="quick-pill"
                      onClick={() => setCustomPrice((activeSnap.ltp * 1.01).toFixed(2))}
                    >
                      +1% Breakout
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Target Price (Take Profit) & Stop Loss */}
            <div className="form-row-2">
              <div className="form-group-field">
                <div className="flex-between">
                  <label className="text-green flex-center gap-1">
                    <Target size={13} /> Target Price (Exit ₹)
                  </label>
                  {potentialProfit > 0 && (
                    <span className="text-xs text-green font-mono">
                      +₹{formatINR(potentialProfit)} (+{potentialProfitPct.toFixed(1)}%)
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step="0.05"
                  className="pad-input input-target"
                  placeholder="Set Exit Target Price (₹)"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                />
                <div className="quick-qty-pills">
                  {[1, 2, 3, 5].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className="quick-pill green-pill"
                      onClick={() => applyTargetPct(pct)}
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group-field">
                <div className="flex-between">
                  <label className="text-red flex-center gap-1">
                    <Shield size={13} /> Stop Loss (Exit ₹)
                  </label>
                  {potentialLoss > 0 && (
                    <span className="text-xs text-red font-mono">
                      -₹{formatINR(potentialLoss)} (-{potentialLossPct.toFixed(1)}%)
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step="0.05"
                  className="pad-input input-sl"
                  placeholder="Set Stop Loss Price (₹)"
                  value={stopLossPrice}
                  onChange={(e) => setStopLossPrice(e.target.value)}
                />
                <div className="quick-qty-pills">
                  {[0.5, 1, 1.5, 2].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className="quick-pill red-pill"
                      onClick={() => applyStopLossPct(pct)}
                    >
                      -{pct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Order Cost & Risk Summary */}
            <div className="order-summary-box">
              <div className="summary-row">
                <span className="text-muted">Required Capital:</span>
                <strong className="text-white font-mono">₹{formatINR(requiredCapital)}</strong>
              </div>
              <div className="summary-row">
                <span className="text-muted">Available Dummy Cash:</span>
                <span className="font-mono text-cyan">₹{formatINR(account.cash_balance)}</span>
              </div>
              {numTarget > 0 && numStopLoss > 0 && potentialLoss > 0 && (
                <div className="summary-row">
                  <span className="text-muted">Risk-to-Reward Ratio:</span>
                  <span className="font-mono text-purple">
                    1 : {(potentialProfit / potentialLoss).toFixed(2)}
                  </span>
                </div>
              )}
            </div>

            {/* Feedback Message */}
            {orderFeedback && (
              <div className={`order-feedback-tag feedback-${orderFeedback.type}`}>
                {orderFeedback.type === 'success' ? (
                  <CheckCircle2 size={14} className="shrink-0" />
                ) : (
                  <AlertCircle size={14} className="shrink-0" />
                )}
                <span>{orderFeedback.text}</span>
              </div>
            )}

            {/* Action Submit Button */}
            <button
              type="submit"
              className={`btn-place-order ${orderSide === 'BUY' ? 'btn-buy' : 'btn-sell'}`}
            >
              {orderSide === 'BUY' ? (
                <>
                  <ArrowUpRight size={17} />
                  <span>PLACE BUY ORDER (VIRTUAL)</span>
                </>
              ) : (
                <>
                  <ArrowDownRight size={17} />
                  <span>PLACE SELL ORDER (VIRTUAL)</span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* Right Column: Positions, Pending Orders & Trade History Tabs */}
        <div className="paper-records-card">
          <div className="records-nav-bar">
            <button
              className={`records-tab-btn ${activeBottomTab === 'positions' ? 'active' : ''}`}
              onClick={() => setActiveBottomTab('positions')}
            >
              <Briefcase size={14} />
              <span>Open Positions ({account.positions.length})</span>
            </button>
            <button
              className={`records-tab-btn ${activeBottomTab === 'pending' ? 'active' : ''}`}
              onClick={() => setActiveBottomTab('pending')}
            >
              <Clock size={14} />
              <span>Pending Limit Orders ({account.pending_orders.length})</span>
            </button>
            <button
              className={`records-tab-btn ${activeBottomTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveBottomTab('history')}
            >
              <Play size={14} />
              <span>Closed Trades ({account.closed_trades.length})</span>
            </button>
            <button
              className={`records-tab-btn tab-feed ${activeBottomTab === 'feed' ? 'active' : ''}`}
              onClick={() => setActiveBottomTab('feed')}
            >
              <Activity size={14} />
              <span>My Orders ({myOrders.length})</span>
              <span className="live-indicator-dot" />
            </button>
          </div>

          <div className="records-content-body">
            {/* TAB 1: OPEN POSITIONS */}
            {activeBottomTab === 'positions' && (
              <div className="positions-container">
                {account.positions.length === 0 ? (
                  <div className="empty-records-box">
                    <Briefcase size={32} className="text-muted" />
                    <p>No open positions currently active.</p>
                    <span className="text-xs text-muted">
                      Place a Market or Limit order above to start virtual paper trading.
                    </span>
                  </div>
                ) : (
                  account.positions.map((pos) => {
                    const snap = snapshots.get(pos.instrument_key);
                    const curLtp = snap && snap.ltp > 0 ? snap.ltp : pos.entry_price;
                    const pnl =
                      pos.side === 'BUY'
                        ? (curLtp - pos.entry_price) * pos.quantity
                        : (pos.entry_price - curLtp) * pos.quantity;
                    const pnlPct = pos.entry_price > 0 ? (pnl / pos.invested_amount) * 100 : 0;

                    // Progress to target
                    let targetDistancePct: number | null = null;
                    if (pos.target_price) {
                      targetDistancePct =
                        pos.side === 'BUY'
                          ? ((pos.target_price - curLtp) / curLtp) * 100
                          : ((curLtp - pos.target_price) / curLtp) * 100;
                    }

                    return (
                      <div key={pos.id} className="position-card">
                        <div className="pos-header">
                          <div className="flex-center gap-2">
                            <span
                              className={`pos-side-badge ${
                                pos.side === 'BUY' ? 'badge-buy' : 'badge-sell'
                              }`}
                            >
                              {pos.side}
                            </span>
                            <strong className="pos-symbol">{pos.symbol}</strong>
                            <span className="badge-nse">NSE</span>
                            <span className="pos-qty">{pos.quantity} Shares</span>
                          </div>

                          <div className="pos-pnl-group">
                            <span
                              className={`pos-pnl font-mono ${pnl >= 0 ? 'text-green' : 'text-red'}`}
                            >
                              {pnl >= 0 ? '+' : ''}₹{formatINR(pnl)} ({pnlPct.toFixed(2)}%)
                            </span>
                            <button
                              className="btn-exit-pos"
                              onClick={() => handleManualExit(pos)}
                              title="Square off position at current live LTP"
                            >
                              <X size={12} />
                              <span>Square Off</span>
                            </button>
                          </div>
                        </div>

                        <div className="pos-details-grid">
                          <div className="pos-metric">
                            <span className="lbl">Entry Price:</span>
                            <span className="val font-mono">₹{formatINR(pos.entry_price)}</span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl">Current Live LTP:</span>
                            <span
                              className={`val font-mono ${
                                curLtp >= pos.entry_price ? 'text-green' : 'text-red'
                              }`}
                            >
                              ₹{formatINR(curLtp)}
                            </span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl">Invested:</span>
                            <span className="val font-mono">₹{formatINR(pos.invested_amount)}</span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl flex-center gap-1 text-green">
                              <Target size={11} /> Target:
                            </span>
                            <span className="val font-mono text-green">
                              {pos.target_price ? `₹${formatINR(pos.target_price)}` : 'None'}
                              {targetDistancePct !== null && targetDistancePct > 0 && (
                                <span className="sub-dist">({targetDistancePct.toFixed(1)}% away)</span>
                              )}
                            </span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl flex-center gap-1 text-red">
                              <Shield size={11} /> Stop Loss:
                            </span>
                            <span className="val font-mono text-red">
                              {pos.stop_loss ? `₹${formatINR(pos.stop_loss)}` : 'None'}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 2: PENDING LIMIT ORDERS */}
            {activeBottomTab === 'pending' && (
              <div className="pending-orders-container">
                {account.pending_orders.length === 0 ? (
                  <div className="empty-records-box">
                    <Clock size={32} className="text-muted" />
                    <p>No pending limit orders.</p>
                    <span className="text-xs text-muted">
                      Place a Limit order above with a specific price to queue it here.
                    </span>
                  </div>
                ) : (
                  account.pending_orders.map((ord) => {
                    const snap = snapshots.get(ord.instrument_key);
                    const curLtp = snap && snap.ltp > 0 ? snap.ltp : 0;
                    const diffPct =
                      curLtp > 0 ? (((curLtp - ord.entry_price) / ord.entry_price) * 100) : 0;

                    return (
                      <div key={ord.id} className="pending-order-card">
                        <div className="pos-header">
                          <div className="flex-center gap-2">
                            <span
                              className={`pos-side-badge ${
                                ord.side === 'BUY' ? 'badge-buy' : 'badge-sell'
                              }`}
                            >
                              LIMIT {ord.side}
                            </span>
                            <strong className="pos-symbol">{ord.symbol}</strong>
                            <span className="badge-nse">NSE</span>
                            <span className="pos-qty">{ord.quantity} Shares</span>
                          </div>

                          <button
                            className="btn-cancel-order"
                            onClick={() => handleCancelOrder(ord.id)}
                            title="Cancel pending order and refund held capital"
                          >
                            <X size={12} />
                            <span>Cancel Order</span>
                          </button>
                        </div>

                        <div className="pos-details-grid">
                          <div className="pos-metric">
                            <span className="lbl">Target Entry Price:</span>
                            <span className="val font-mono text-yellow">₹{formatINR(ord.entry_price)}</span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl">Current Market Price:</span>
                            <span className="val font-mono text-cyan">₹{formatINR(curLtp)}</span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl">Distance to Trigger:</span>
                            <span className="val font-mono text-muted">
                              {Math.abs(diffPct).toFixed(2)}% {diffPct > 0 ? 'above' : 'below'}
                            </span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl text-green">Target:</span>
                            <span className="val font-mono text-green">
                              {ord.target_price ? `₹${formatINR(ord.target_price)}` : 'None'}
                            </span>
                          </div>
                          <div className="pos-metric">
                            <span className="lbl text-red">Stop Loss:</span>
                            <span className="val font-mono text-red">
                              {ord.stop_loss ? `₹${formatINR(ord.stop_loss)}` : 'None'}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: CLOSED TRADES HISTORY */}
            {activeBottomTab === 'history' && (
              <div className="history-container">
                {account.closed_trades.length === 0 ? (
                  <div className="empty-records-box">
                    <Play size={32} className="text-muted" />
                    <p>No closed trades yet.</p>
                    <span className="text-xs text-muted">
                      When positions hit their Target Exit Price or are squared off, they will be logged here.
                    </span>
                  </div>
                ) : (
                  account.closed_trades.map((trade) => {
                    return (
                      <div key={trade.id} className="history-trade-card">
                        <div className="pos-header">
                          <div className="flex-center gap-2">
                            <span
                              className={`pos-side-badge ${
                                trade.side === 'BUY' ? 'badge-buy' : 'badge-sell'
                              }`}
                            >
                              {trade.side}
                            </span>
                            <strong className="pos-symbol">{trade.symbol}</strong>
                            <span className="pos-qty">{trade.quantity} Shares</span>
                            <span
                              className={`exit-reason-badge reason-${trade.exit_reason.toLowerCase()}`}
                            >
                              {trade.exit_reason === 'TARGET_HIT' && '🎯 TARGET HIT'}
                              {trade.exit_reason === 'STOP_LOSS_HIT' && '🛑 STOP LOSS HIT'}
                              {trade.exit_reason === 'MANUAL_EXIT' && 'SQUARED OFF'}
                            </span>
                          </div>

                          <div className="text-right">
                            <span
                              className={`trade-pnl-val font-mono ${
                                trade.pnl >= 0 ? 'text-green' : 'text-red'
                              }`}
                            >
                              {trade.pnl >= 0 ? '+' : ''}₹{formatINR(trade.pnl)} (
                              {trade.pnl_pct.toFixed(2)}%)
                            </span>
                          </div>
                        </div>

                        <div className="history-meta-row">
                          <span>
                            Entry: <strong>₹{formatINR(trade.entry_price)}</strong>
                          </span>
                          <span>&rarr;</span>
                          <span>
                            Exit: <strong>₹{formatINR(trade.exit_price)}</strong>
                          </span>
                          {trade.target_price && (
                            <span className="text-green">
                              Target was: ₹{formatINR(trade.target_price)}
                            </span>
                          )}
                          <span className="text-muted">
                            {new Date(trade.closed_at).toLocaleTimeString('en-IN', {
                              hour12: false,
                            })}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 4: ALL LIVE ORDERS (GLOBAL FEED) */}
            {activeBottomTab === 'feed' && (
              <div className="global-feed-container">
                <div className="feed-header-bar">
                  <div className="flex-center gap-2">
                    <span className="feed-pulse-indicator" />
                    <div>
                      <strong className="text-white text-sm">Live Order Feed (All Users)</strong>
                      <p className="text-xs text-muted">
                        Whenever anyone places an order anywhere, it shows on this screen in real time.
                      </p>
                    </div>
                  </div>

                  <div className="feed-filter-toggle">
                    <button
                      type="button"
                      className={`filter-btn ${feedFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setFeedFilter('all')}
                    >
                      All Orders ({globalOrders.length})
                    </button>
                    {currentUser && (
                      <button
                        type="button"
                        className={`filter-btn ${feedFilter === 'mine' ? 'active' : ''}`}
                        onClick={() => setFeedFilter('mine')}
                      >
                        Only My Orders (
                        {
                          globalOrders.filter(
                            (o) => o.user_email?.toLowerCase() === currentUser.email.toLowerCase()
                          ).length
                        }
                        )
                      </button>
                    )}
                  </div>
                </div>

                {(() => {
                  const filtered =
                    feedFilter === 'mine' && currentUser
                      ? globalOrders.filter(
                          (o) => o.user_email?.toLowerCase() === currentUser.email.toLowerCase()
                        )
                      : globalOrders;

                  if (filtered.length === 0) {
                    return (
                      <div className="empty-records-box">
                        <Activity size={32} className="text-muted" />
                        <p>No orders placed yet.</p>
                        <span className="text-xs text-muted">
                          {feedFilter === 'mine'
                            ? 'You have not placed any orders yet. Place an order on the left!'
                            : 'Place a Market or Limit order above to see it appear here immediately.'}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div className="feed-list">
                      {filtered.map((ord) => {
                        const isMine =
                          currentUser &&
                          ord.user_email?.toLowerCase() === currentUser.email.toLowerCase();
                        const timeStr = new Date(ord.created_at).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                          hour12: true,
                        });

                        return (
                          <div
                            key={ord.id}
                            className={`feed-order-card ${isMine ? 'feed-card-mine' : ''}`}
                          >
                            <div className="feed-card-top">
                              <div className="flex-center gap-2">
                                {ord.user_picture ? (
                                  <img
                                    src={ord.user_picture}
                                    alt={ord.user_name || ''}
                                    className="feed-user-avatar"
                                  />
                                ) : (
                                  <div className="feed-user-initial">
                                    {(ord.user_name || ord.user_email || 'T')
                                      .charAt(0)
                                      .toUpperCase()}
                                  </div>
                                )}
                                <div className="feed-user-text">
                                  <div className="flex-center gap-1">
                                    <strong className="text-white text-xs">
                                      {ord.user_name || ord.user_email?.split('@')[0] || 'Trader'}
                                    </strong>
                                    {isMine && <span className="chip-you">You</span>}
                                  </div>
                                  <span className="feed-user-email font-mono">
                                    {ord.user_email || 'guest@market.local'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex-center gap-2">
                                <span
                                  className={`order-status-badge status-${ord.status.toLowerCase()}`}
                                >
                                  {ord.status}
                                </span>
                                <span className="feed-order-time font-mono text-xs">{timeStr}</span>
                              </div>
                            </div>

                            <div className="feed-card-body">
                              <div className="flex-center gap-2">
                                <span
                                  className={`pos-side-badge ${
                                    ord.side === 'BUY' ? 'badge-buy' : 'badge-sell'
                                  }`}
                                >
                                  {ord.side}
                                </span>
                                <strong className="feed-symbol">{ord.symbol}</strong>
                                <span className="badge-type">{ord.order_type}</span>
                                <span className="feed-qty">{ord.quantity} Shares</span>
                              </div>

                              <div className="feed-price font-mono">
                                @ ₹{formatINR(ord.entry_price)}
                              </div>
                            </div>

                            {(ord.target_price || ord.stop_loss) && (
                              <div className="feed-card-footer">
                                {ord.target_price && (
                                  <span className="text-green text-xs font-mono flex-center gap-1">
                                    <Target size={11} /> Target: ₹{formatINR(ord.target_price)}
                                  </span>
                                )}
                                {ord.stop_loss && (
                                  <span className="text-red text-xs font-mono flex-center gap-1">
                                    <Shield size={11} /> Stop Loss: ₹{formatINR(ord.stop_loss)}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
