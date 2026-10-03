import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Activity,
  AlertTriangle,
  ShieldAlert,
  Play,
  RefreshCw,
  Sliders,
  DollarSign,
  BarChart2,
  Crosshair,
  Flame,
  Info,
  Zap,
} from 'lucide-react';
import type { MarketSnapshot } from '../types/market';

export interface ScannerItem {
  instrument_key: string;
  symbol: string;
  score: number;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  ltp: number;
  spread_pct: number;
  rvol: number;
  obi_top5: number;
  microprice_diff: number;
  tape_ratio: number;
  reasons: string[];
  timestamp: number;
}

export interface SignalItem {
  id: string;
  instrument_key: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entry_price: number;
  stop_loss: number;
  target_1: number;
  target_2: number;
  risk_reward: number;
  suggested_qty: number;
  confidence_score: number;
  reasons: string[];
  timestamp: number;
  expiry_time: number;
  status: string;
  exit_price?: number;
  exit_time?: number;
  realized_pnl: number;
  target_1_hit: boolean;
  trailing_stop?: number;
}

export interface PositionItem {
  id: string;
  signal_id: string;
  instrument_key: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entry_price: number;
  current_price: number;
  quantity: number;
  stop_loss: number;
  target_1: number;
  target_2: number;
  trailing_stop?: number;
  target_1_hit: boolean;
  unrealized_pnl: number;
  realized_pnl: number;
  entry_time: number;
  status: string;
  mode: string;
}

export interface RiskSummary {
  mode: 'signal_only' | 'paper' | 'live';
  live_mode_confirmed: boolean;
  kill_switch_active: boolean;
  initial_capital: number;
  current_capital: number;
  realized_daily_pnl: number;
  unrealized_pnl: number;
  total_pnl: number;
  open_positions_count: number;
  max_open_positions: number;
  max_daily_loss: number;
  risk_per_trade_pct: number;
}

export interface QuantDetail {
  order_book?: {
    instrument_key: string;
    symbol: string;
    timestamp: number;
    ltp: number;
    volume: number;
    total_buy_qty: number;
    total_sell_qty: number;
    bids: Array<{ price: number; quantity: number; orders: number }>;
    asks: Array<{ price: number; quantity: number; orders: number }>;
  };
  features?: {
    instrument_key: string;
    symbol: string;
    mid_price: number;
    microprice: number;
    spread: number;
    spread_pct: number;
    obi_top5: number;
    obi_top10: number;
    obi_rolling: number;
    rvol: number;
    vwap: number;
    atr_1m: number;
    atr_5m: number;
    momentum_pct: number;
    tape_buy_vol: number;
    tape_sell_vol: number;
    tape_aggressive_ratio: number;
    resting_walls: Array<{
      side: string;
      price: number;
      quantity: number;
      multiple_of_avg: number;
      persisted_seconds: number;
      is_spoof: boolean;
    }>;
    spoof_detected: boolean;
  };
  tape?: Array<{ price: number; quantity: number; timestamp: number; side: string }>;
}

interface QuantSignalsTabProps {
  apiBase: string;
  wsUrl: string;
  snapshots: Map<string, MarketSnapshot>;
  formatINR: (val: number) => string;
  formatVolume: (vol: number) => string;
  onTradeStock?: (instrumentKey: string) => void;
}

export const QuantSignalsTab: React.FC<QuantSignalsTabProps> = ({
  apiBase,
  wsUrl,
  snapshots,
  formatINR,
  formatVolume,
  onTradeStock,
}) => {
  // State from Quant Engine
  const [scannerList, setScannerList] = useState<ScannerItem[]>([]);
  const [activeSignals, setActiveSignals] = useState<SignalItem[]>([]);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [riskSummary, setRiskSummary] = useState<RiskSummary>({
    mode: 'paper',
    live_mode_confirmed: false,
    kill_switch_active: false,
    initial_capital: 1000000,
    current_capital: 1000000,
    realized_daily_pnl: 0,
    unrealized_pnl: 0,
    total_pnl: 0,
    open_positions_count: 0,
    max_open_positions: 5,
    max_daily_loss: 30000,
    risk_per_trade_pct: 1.0,
  });

  // UI state
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [symbolDetail, setSymbolDetail] = useState<QuantDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeViewTab, setActiveViewTab] = useState<'scanner' | 'signals' | 'positions' | 'backtest'>('scanner');
  const [signalFilter, setSignalFilter] = useState<'ALL' | 'BUY' | 'SELL' | 'TARGET_HIT'>('ALL');

  // Modals
  const [showLiveConfirmModal, setShowLiveConfirmModal] = useState(false);
  const [showKillSwitchModal, setShowKillSwitchModal] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configData, setConfigData] = useState<any>(null);

  // Backtest runner state
  const [backtestScenario, setBacktestScenario] = useState('BULL_BREAKOUT');
  const [backtestRunning, setBacktestRunning] = useState(false);
  const [backtestResult, setBacktestResult] = useState<any>(null);

  // Simulation feed state
  const [isSimulating, setIsSimulating] = useState(false);

  // 1. Initial Fetch of Quant State
  const fetchQuantState = async () => {
    try {
      const [resScan, resSig, resPos] = await Promise.all([
        fetch(`${apiBase}/api/quant/scanner`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${apiBase}/api/quant/signals`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${apiBase}/api/quant/positions`).then((r) => (r.ok ? r.json() : { positions: [], summary: {} })),
      ]);

      if (Array.isArray(resScan)) setScannerList(resScan);
      if (Array.isArray(resSig)) setActiveSignals(resSig);
      if (resPos?.positions) setPositions(resPos.positions);
      if (resPos?.summary?.mode) setRiskSummary(resPos.summary);

      if (resScan.length > 0 && !selectedKey) {
        setSelectedKey(resScan[0].instrument_key);
      }
    } catch (err) {
      console.warn('Failed to fetch initial quant state:', err);
    }
  };

  useEffect(() => {
    fetchQuantState();
    const interval = setInterval(fetchQuantState, 3000);
    return () => clearInterval(interval);
  }, [apiBase]);

  // 2. Fetch Detail Panel when selectedKey changes
  useEffect(() => {
    if (!selectedKey) return;
    let isMounted = true;
    const fetchDetail = async () => {
      setDetailLoading(true);
      try {
        const res = await fetch(`${apiBase}/api/quant/detail?instrument_key=${encodeURIComponent(selectedKey)}`);
        if (res.ok && isMounted) {
          const data = await res.json();
          setSymbolDetail(data);
        }
      } catch (e) {
        console.error('Error fetching detail:', e);
      } finally {
        if (isMounted) setDetailLoading(false);
      }
    };
    fetchDetail();
    const interval = setInterval(fetchDetail, 1500);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [selectedKey, apiBase]);

  // 3. Connect to WebSocket for real-time quant updates
  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimeout: any = null;

    const connectWs = () => {
      try {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'quant_update') {
              if (msg.scanner) setScannerList(msg.scanner);
              if (msg.signals) setActiveSignals(msg.signals);
              if (msg.positions) setPositions(msg.positions);
              if (msg.risk_summary) setRiskSummary(msg.risk_summary);
            }
          } catch (e) {
            // non-json or other frame
          }
        };
        ws.onclose = () => {
          retryTimeout = setTimeout(connectWs, 3000);
        };
      } catch (err) {
        retryTimeout = setTimeout(connectWs, 3000);
      }
    };

    connectWs();
    return () => {
      if (ws) ws.close();
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [wsUrl]);

  // Mode change handler
  const handleModeChange = async (targetMode: 'signal_only' | 'paper' | 'live') => {
    if (targetMode === 'live') {
      setShowLiveConfirmModal(true);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/api/quant/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: targetMode, confirm_live: false }),
      });
      if (res.ok) {
        const updated = await res.json();
        setRiskSummary(updated);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const confirmLiveMode = async () => {
    try {
      const res = await fetch(`${apiBase}/api/quant/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'live', confirm_live: true }),
      });
      if (res.ok) {
        const updated = await res.json();
        setRiskSummary(updated);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setShowLiveConfirmModal(false);
    }
  };

  // Kill Switch handler
  const handleKillSwitch = async () => {
    try {
      const res = await fetch(`${apiBase}/api/quant/kill_switch`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.summary) setRiskSummary(data.summary);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setShowKillSwitchModal(false);
    }
  };

  const handleResetKillSwitch = async () => {
    try {
      const res = await fetch(`${apiBase}/api/quant/reset_kill_switch`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.summary) setRiskSummary(data.summary);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Run Simulation Feed
  const handleTriggerSimulation = async () => {
    setIsSimulating(true);
    try {
      await fetch(`${apiBase}/api/quant/simulate_feed`, { method: 'POST' });
      await fetchQuantState();
    } catch (e) {
      console.error(e);
    } finally {
      setTimeout(() => setIsSimulating(false), 800);
    }
  };

  // Run Backtest
  const handleRunBacktest = async () => {
    setBacktestRunning(true);
    try {
      const res = await fetch(`${apiBase}/api/quant/backtest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument_key: selectedKey || undefined,
          scenario: backtestScenario,
          ticks_count: 60,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setBacktestResult(data);
      }
    } catch (e) {
      console.error('Backtest error:', e);
    } finally {
      setBacktestRunning(false);
    }
  };

  // Open Config Modal
  const handleOpenConfig = async () => {
    try {
      const res = await fetch(`${apiBase}/api/quant/config`);
      if (res.ok) {
        const data = await res.json();
        setConfigData(data);
        setShowConfigModal(true);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSaveConfig = async (newCfg: any) => {
    try {
      const res = await fetch(`${apiBase}/api/quant/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCfg),
      });
      if (res.ok) {
        setShowConfigModal(false);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Filtered signals list
  const filteredSignals = useMemo(() => {
    return activeSignals.filter((sig) => {
      if (signalFilter === 'ALL') return true;
      if (signalFilter === 'BUY') return sig.side === 'BUY';
      if (signalFilter === 'SELL') return sig.side === 'SELL';
      if (signalFilter === 'TARGET_HIT') return sig.target_1_hit;
      return true;
    });
  }, [activeSignals, signalFilter]);

  // Selected Stock Features & Depth
  const selectedBook = symbolDetail?.order_book;
  const selectedFeat = symbolDetail?.features;
  const selectedTape = symbolDetail?.tape || [];

  return (
    <div className="quant-container" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto', background: '#090d16', color: '#e2e8f0', padding: '16px', gap: '16px', fontFamily: 'Inter, system-ui, sans-serif' }}>
      
      {/* 1. Header Banner & Disclaimer */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', background: '#111827', padding: '14px 18px', borderRadius: '10px', border: '1px solid #1f293d' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ background: '#3b82f622', padding: '8px', borderRadius: '8px', color: '#60a5fa' }}>
            <Activity size={22} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.3px', color: '#f8fafc' }}>
                Quant Order Book Signals & Microstructure Scanner
              </h2>
              <span style={{ fontSize: '11px', background: '#1e293b', border: '1px solid #334155', color: '#94a3b8', padding: '2px 8px', borderRadius: '4px', fontWeight: 600 }}>
                {snapshots?.size ? `${snapshots.size} Instruments` : 'NSE EQUITIES'} &bull; 09:15 - 15:30 IST
              </span>
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
              Real-time L2 Depth Imbalance (OBI), VWAP, Microprice, Whale Walls & Spoof Detection
            </div>
          </div>
        </div>

        {/* Mode Selector & Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* Mode Pill Switcher */}
          <div style={{ display: 'flex', background: '#0f172a', padding: '3px', borderRadius: '8px', border: '1px solid #334155' }}>
            <button
              onClick={() => handleModeChange('signal_only')}
              style={{
                background: riskSummary.mode === 'signal_only' ? '#334155' : 'transparent',
                color: riskSummary.mode === 'signal_only' ? '#f8fafc' : '#94a3b8',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Signal Only
            </button>
            <button
              onClick={() => handleModeChange('paper')}
              style={{
                background: riskSummary.mode === 'paper' ? '#2563eb' : 'transparent',
                color: riskSummary.mode === 'paper' ? '#ffffff' : '#94a3b8',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Paper Trading (Simulated)
            </button>
            <button
              onClick={() => handleModeChange('live')}
              style={{
                background: riskSummary.mode === 'live' ? '#dc2626' : 'transparent',
                color: riskSummary.mode === 'live' ? '#ffffff' : '#94a3b8',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Live Trading (Broker API)
            </button>
          </div>

          {/* Kill Switch Button */}
          {riskSummary.kill_switch_active ? (
            <button
              onClick={handleResetKillSwitch}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: '#ca8a04',
                color: '#ffffff',
                border: 'none',
                padding: '7px 14px',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} /> Reset Kill Switch
            </button>
          ) : (
            <button
              onClick={() => setShowKillSwitchModal(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: '#991b1b',
                color: '#fee2e2',
                border: '1px solid #dc2626',
                padding: '7px 14px',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              <ShieldAlert size={14} /> Kill Switch
            </button>
          )}

          {/* Offline/Test Simulation trigger */}
          <button
            onClick={handleTriggerSimulation}
            disabled={isSimulating}
            title="Inject simulated depth updates (useful when market is closed or offline)"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#1e293b',
              color: '#38bdf8',
              border: '1px solid #0284c7',
              padding: '7px 12px',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Zap size={14} /> {isSimulating ? 'Simulating...' : 'Simulate Feed'}
          </button>

          {/* Config Settings */}
          <button
            onClick={handleOpenConfig}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#1e293b',
              color: '#cbd5e1',
              border: '1px solid #334155',
              padding: '7px 12px',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Sliders size={14} /> Tune Config
          </button>
        </div>
      </div>

      {/* Kill Switch Warning Banner if active */}
      {riskSummary.kill_switch_active && (
        <div style={{ background: '#7f1d1d', border: '1px solid #ef4444', color: '#fef2f2', padding: '10px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', fontWeight: 600 }}>
          <AlertTriangle size={18} />
          <span>KILL SWITCH IS CURRENTLY ACTIVE! All trading execution is suspended and positions were flattened. Click "Reset Kill Switch" above to resume.</span>
        </div>
      )}

      {/* Regulatory & Risk Disclaimer Box */}
      <div style={{ background: '#1e1b4b22', border: '1px solid #4338ca44', color: '#a5b4fc', padding: '8px 14px', borderRadius: '6px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Info size={14} />
        <span><strong>DISCLAIMER:</strong> Quantitative models, order book imbalances, and signals are designed for research, risk modeling, and education. Market data can fluctuate rapidly and spoofing can occur. No algorithm guarantees profits. Default mode is simulated Paper Trading.</span>
      </div>

      {/* 2. Top Stats & Risk Overview Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
        <div style={{ background: '#111827', padding: '12px 16px', borderRadius: '8px', border: '1px solid #1f293d' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Mode & Status</div>
          <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px', color: riskSummary.mode === 'live' ? '#ef4444' : riskSummary.mode === 'paper' ? '#60a5fa' : '#a855f7' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'currentColor' }} />
            {riskSummary.mode === 'live' ? 'LIVE TRADING' : riskSummary.mode === 'paper' ? 'PAPER TRADING' : 'SIGNAL ONLY'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>Max Loss: ₹{formatINR(riskSummary.max_daily_loss)}</div>
        </div>

        <div style={{ background: '#111827', padding: '12px 16px', borderRadius: '8px', border: '1px solid #1f293d' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Daily Realized P&L</div>
          <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px', color: riskSummary.realized_daily_pnl >= 0 ? '#10b981' : '#f43f5e' }}>
            {riskSummary.realized_daily_pnl >= 0 ? '+' : ''}₹{formatINR(riskSummary.realized_daily_pnl)}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>Capital: ₹{formatINR(riskSummary.current_capital)}</div>
        </div>

        <div style={{ background: '#111827', padding: '12px 16px', borderRadius: '8px', border: '1px solid #1f293d' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Open Positions P&L</div>
          <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px', color: riskSummary.unrealized_pnl >= 0 ? '#10b981' : '#f43f5e' }}>
            {riskSummary.unrealized_pnl >= 0 ? '+' : ''}₹{formatINR(riskSummary.unrealized_pnl)}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{riskSummary.open_positions_count} / {riskSummary.max_open_positions} Positions Open</div>
        </div>

        <div style={{ background: '#111827', padding: '12px 16px', borderRadius: '8px', border: '1px solid #1f293d' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Active Signals</div>
          <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px', color: '#38bdf8' }}>
            {activeSignals.length} <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 500 }}>opportunities</span>
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>Scanned every 1.5s</div>
        </div>

        <div style={{ background: '#111827', padding: '12px 16px', borderRadius: '8px', border: '1px solid #1f293d' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Risk Per Trade</div>
          <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px', color: '#f59e0b' }}>
            {riskSummary.risk_per_trade_pct}%
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>₹{formatINR((riskSummary.current_capital * riskSummary.risk_per_trade_pct) / 100)} / trade</div>
        </div>
      </div>

      {/* 3. Main Dashboard Workspace (Split Layout: Tables on Left, Detail Panel on Right) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(360px, 1fr)', gap: '16px', flex: 1, minHeight: 0 }}>
        
        {/* Left Column: Navigation Tabs & Tab Content */}
        <div style={{ display: 'flex', flexDirection: 'column', background: '#111827', borderRadius: '10px', border: '1px solid #1f293d', overflow: 'hidden' }}>
          
          {/* Sub Navigation Bar */}
          <div style={{ display: 'flex', borderBottom: '1px solid #1f293d', background: '#0d131f', padding: '0 12px' }}>
            <button
              onClick={() => setActiveViewTab('scanner')}
              style={{
                padding: '12px 16px',
                background: 'none',
                border: 'none',
                borderBottom: activeViewTab === 'scanner' ? '2px solid #3b82f6' : '2px solid transparent',
                color: activeViewTab === 'scanner' ? '#60a5fa' : '#94a3b8',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Flame size={15} /> Top-N Scanner ({scannerList.length})
            </button>
            <button
              onClick={() => setActiveViewTab('signals')}
              style={{
                padding: '12px 16px',
                background: 'none',
                border: 'none',
                borderBottom: activeViewTab === 'signals' ? '2px solid #3b82f6' : '2px solid transparent',
                color: activeViewTab === 'signals' ? '#60a5fa' : '#94a3b8',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Crosshair size={15} /> Active Signals ({activeSignals.length})
            </button>
            <button
              onClick={() => setActiveViewTab('positions')}
              style={{
                padding: '12px 16px',
                background: 'none',
                border: 'none',
                borderBottom: activeViewTab === 'positions' ? '2px solid #3b82f6' : '2px solid transparent',
                color: activeViewTab === 'positions' ? '#60a5fa' : '#94a3b8',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <DollarSign size={15} /> Open Positions ({positions.length})
            </button>
            <button
              onClick={() => setActiveViewTab('backtest')}
              style={{
                padding: '12px 16px',
                background: 'none',
                border: 'none',
                borderBottom: activeViewTab === 'backtest' ? '2px solid #3b82f6' : '2px solid transparent',
                color: activeViewTab === 'backtest' ? '#60a5fa' : '#94a3b8',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <BarChart2 size={15} /> Backtester & Replay
            </button>
          </div>

          {/* View Tab 1: Scanner Table */}
          {activeViewTab === 'scanner' && (
            <div style={{ flex: 1, overflowY: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#0b111e', color: '#64748b', textTransform: 'uppercase', fontSize: '11px', borderBottom: '1px solid #1f293d' }}>
                    <th style={{ padding: '10px 14px' }}>Rank / Symbol</th>
                    <th style={{ padding: '10px 14px' }}>Score</th>
                    <th style={{ padding: '10px 14px' }}>Direction</th>
                    <th style={{ padding: '10px 14px' }}>LTP</th>
                    <th style={{ padding: '10px 14px' }}>OBI (Top 5)</th>
                    <th style={{ padding: '10px 14px' }}>RVOL</th>
                    <th style={{ padding: '10px 14px' }}>Spread %</th>
                    <th style={{ padding: '10px 14px' }}>Microprice Diff</th>
                    <th style={{ padding: '10px 14px' }}>Aggressive Flow</th>
                  </tr>
                </thead>
                <tbody>
                  {scannerList.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
                        No stocks currently match the hard filters (min turnover, max spread, min RVOL).
                        <div style={{ marginTop: '10px' }}>
                          <button
                            onClick={handleTriggerSimulation}
                            style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Click here to simulate depth stream
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    scannerList.map((item, index) => {
                      const isSelected = item.instrument_key === selectedKey;
                      const isBull = item.direction === 'BULLISH';
                      const isBear = item.direction === 'BEARISH';
                      return (
                        <tr
                          key={item.instrument_key}
                          onClick={() => setSelectedKey(item.instrument_key)}
                          style={{
                            background: isSelected ? '#1e293b' : index % 2 === 0 ? '#111827' : '#0f172a',
                            cursor: 'pointer',
                            borderBottom: '1px solid #1e293b',
                            transition: 'background 0.15s ease',
                          }}
                        >
                          <td style={{ padding: '10px 14px', fontWeight: 600 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ color: '#64748b', width: '16px' }}>#{index + 1}</span>
                              <span style={{ color: '#f8fafc', fontSize: '13px' }}>{item.symbol}</span>
                            </div>
                            <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
                              {item.reasons.slice(0, 2).join(' • ')}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              background: item.score >= 70 ? '#15803d33' : '#33415544',
                              color: item.score >= 70 ? '#4ade80' : '#cbd5e1',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 700
                            }}>
                              {item.score}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                              fontSize: '11px',
                              background: isBull ? '#064e3b' : isBear ? '#7f1d1d' : '#334155',
                              color: isBull ? '#34d399' : isBear ? '#f87171' : '#94a3b8',
                            }}>
                              {isBull ? <TrendingUp size={12} /> : isBear ? <TrendingDown size={12} /> : null}
                              {item.direction}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 600, color: '#f8fafc' }}>
                            ₹{formatINR(item.ltp)}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{ color: item.obi_top5 > 0 ? '#34d399' : item.obi_top5 < 0 ? '#f87171' : '#94a3b8', fontWeight: 600 }}>
                              {item.obi_top5 > 0 ? '+' : ''}{(item.obi_top5 * 100).toFixed(1)}%
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 600, color: item.rvol >= 1.5 ? '#f59e0b' : '#cbd5e1' }}>
                            {item.rvol.toFixed(1)}x
                          </td>
                          <td style={{ padding: '10px 14px', color: '#94a3b8' }}>
                            {item.spread_pct.toFixed(2)}%
                          </td>
                          <td style={{ padding: '10px 14px', color: item.microprice_diff > 0 ? '#34d399' : item.microprice_diff < 0 ? '#f87171' : '#94a3b8' }}>
                            {item.microprice_diff > 0 ? '+' : ''}₹{item.microprice_diff.toFixed(2)}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{ color: item.tape_ratio > 0 ? '#34d399' : item.tape_ratio < 0 ? '#f87171' : '#94a3b8', fontWeight: 600 }}>
                              {item.tape_ratio > 0 ? '+' : ''}{(item.tape_ratio * 100).toFixed(0)}%
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* View Tab 2: Signals Table */}
          {activeViewTab === 'signals' && (
            <div style={{ flex: 1, overflowY: 'auto' }}>
              <div style={{ display: 'flex', gap: '8px', padding: '10px 14px', borderBottom: '1px solid #1f293d', background: '#0b111e' }}>
                {(['ALL', 'BUY', 'SELL', 'TARGET_HIT'] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setSignalFilter(filter)}
                    style={{
                      background: signalFilter === filter ? '#2563eb' : '#1e293b',
                      color: signalFilter === filter ? '#fff' : '#94a3b8',
                      border: 'none',
                      padding: '4px 10px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {filter}
                  </button>
                ))}
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#0b111e', color: '#64748b', textTransform: 'uppercase', fontSize: '11px', borderBottom: '1px solid #1f293d' }}>
                    <th style={{ padding: '10px 14px' }}>Signal / Time</th>
                    <th style={{ padding: '10px 14px' }}>Side</th>
                    <th style={{ padding: '10px 14px' }}>Entry</th>
                    <th style={{ padding: '10px 14px' }}>Stop Loss</th>
                    <th style={{ padding: '10px 14px' }}>Target 1</th>
                    <th style={{ padding: '10px 14px' }}>Target 2</th>
                    <th style={{ padding: '10px 14px' }}>Trailing Stop</th>
                    <th style={{ padding: '10px 14px' }}>RR</th>
                    <th style={{ padding: '10px 14px' }}>Qty</th>
                    <th style={{ padding: '10px 14px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSignals.length === 0 ? (
                    <tr>
                      <td colSpan={10} style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>
                        No active signals matching filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSignals.map((sig) => {
                      const isBuy = sig.side === 'BUY';
                      return (
                        <tr
                          key={sig.id}
                          onClick={() => setSelectedKey(sig.instrument_key)}
                          style={{
                            background: sig.instrument_key === selectedKey ? '#1e293b' : '#111827',
                            cursor: 'pointer',
                            borderBottom: '1px solid #1e293b',
                          }}
                        >
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: '13px' }}>{sig.symbol}</div>
                            <div style={{ fontSize: '10px', color: '#64748b' }}>
                              {new Date(sig.timestamp * 1000).toLocaleTimeString()}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              background: isBuy ? '#064e3b' : '#7f1d1d',
                              color: isBuy ? '#34d399' : '#f87171',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}>
                              {sig.side}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 600 }}>₹{sig.entry_price.toFixed(2)}</td>
                          <td style={{ padding: '10px 14px', color: '#f87171' }}>₹{sig.stop_loss.toFixed(2)}</td>
                          <td style={{ padding: '10px 14px', color: '#34d399' }}>₹{sig.target_1.toFixed(2)}</td>
                          <td style={{ padding: '10px 14px', color: '#10b981', fontWeight: 700 }}>₹{sig.target_2.toFixed(2)}</td>
                          <td style={{ padding: '10px 14px', color: '#fbbf24' }}>
                            {sig.trailing_stop ? `₹${sig.trailing_stop.toFixed(2)}` : '—'}
                          </td>
                          <td style={{ padding: '10px 14px', color: '#60a5fa', fontWeight: 600 }}>{sig.risk_reward}:1</td>
                          <td style={{ padding: '10px 14px' }}>{sig.suggested_qty}</td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              background: sig.status === 'TARGET2_HIT' ? '#047857' : sig.status === 'TARGET1_HIT' ? '#b45309' : sig.status === 'STOPPED_OUT' ? '#b91c1c' : '#1e3a8a',
                              color: '#fff',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontSize: '10px',
                              fontWeight: 700,
                            }}>
                              {sig.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* View Tab 3: Positions Table */}
          {activeViewTab === 'positions' && (
            <div style={{ flex: 1, overflowY: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#0b111e', color: '#64748b', textTransform: 'uppercase', fontSize: '11px', borderBottom: '1px solid #1f293d' }}>
                    <th style={{ padding: '10px 14px' }}>Position / ID</th>
                    <th style={{ padding: '10px 14px' }}>Side</th>
                    <th style={{ padding: '10px 14px' }}>Qty</th>
                    <th style={{ padding: '10px 14px' }}>Entry Price</th>
                    <th style={{ padding: '10px 14px' }}>Current Price</th>
                    <th style={{ padding: '10px 14px' }}>Trailing Stop</th>
                    <th style={{ padding: '10px 14px' }}>Target 1 / 2</th>
                    <th style={{ padding: '10px 14px' }}>Unrealized P&L</th>
                    <th style={{ padding: '10px 14px' }}>Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>
                        No open positions. Generated signals will execute automatically according to Risk Manager.
                      </td>
                    </tr>
                  ) : (
                    positions.map((pos) => {
                      const isProfitable = pos.unrealized_pnl >= 0;
                      return (
                        <tr
                          key={pos.id}
                          onClick={() => setSelectedKey(pos.instrument_key)}
                          style={{
                            background: pos.instrument_key === selectedKey ? '#1e293b' : '#111827',
                            cursor: 'pointer',
                            borderBottom: '1px solid #1e293b',
                          }}
                        >
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: '13px' }}>{pos.symbol}</div>
                            <div style={{ fontSize: '10px', color: '#64748b' }}>{pos.id}</div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              background: pos.side === 'BUY' ? '#064e3b' : '#7f1d1d',
                              color: pos.side === 'BUY' ? '#34d399' : '#f87171',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}>
                              {pos.side}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 600 }}>{pos.quantity}</td>
                          <td style={{ padding: '10px 14px' }}>₹{pos.entry_price.toFixed(2)}</td>
                          <td style={{ padding: '10px 14px', fontWeight: 600 }}>₹{pos.current_price.toFixed(2)}</td>
                          <td style={{ padding: '10px 14px', color: '#fbbf24' }}>
                            {pos.trailing_stop ? `₹${pos.trailing_stop.toFixed(2)}` : `₹${pos.stop_loss.toFixed(2)} (Initial SL)`}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            ₹{pos.target_1.toFixed(2)} / ₹{pos.target_2.toFixed(2)}
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 700, color: isProfitable ? '#10b981' : '#f43f5e' }}>
                            {isProfitable ? '+' : ''}₹{pos.unrealized_pnl.toFixed(2)}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              background: pos.mode === 'live' ? '#dc262622' : '#2563eb22',
                              color: pos.mode === 'live' ? '#ef4444' : '#60a5fa',
                              border: `1px solid ${pos.mode === 'live' ? '#ef4444' : '#2563eb'}`,
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '10px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                            }}>
                              {pos.mode}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* View Tab 4: Backtester & Scenario Replay */}
          {activeViewTab === 'backtest' && (
            <div style={{ flex: 1, padding: '20px', overflowY: 'auto' }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '4px', fontWeight: 600 }}>
                    Select Scenario
                  </label>
                  <select
                    value={backtestScenario}
                    onChange={(e) => setBacktestScenario(e.target.value)}
                    style={{ background: '#1e293b', color: '#f8fafc', border: '1px solid #334155', padding: '8px 12px', borderRadius: '6px', fontSize: '13px' }}
                  >
                    <option value="BULL_BREAKOUT">Bullish Depth Breakout (Rising Bids)</option>
                    <option value="BEAR_DUMP">Bearish Liquidity Dump (Heavy Asks)</option>
                    <option value="MEAN_REVERT">Mean Reverting Liquidity Chop</option>
                  </select>
                </div>

                <div style={{ marginTop: '20px' }}>
                  <button
                    onClick={handleRunBacktest}
                    disabled={backtestRunning}
                    style={{
                      background: '#2563eb',
                      color: '#ffffff',
                      border: 'none',
                      padding: '8px 18px',
                      borderRadius: '6px',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Play size={15} /> {backtestRunning ? 'Running Backtest...' : 'Run L2 Depth Backtest'}
                  </button>
                </div>
              </div>

              {backtestResult && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                    <div style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>Win Rate</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#10b981', marginTop: '4px' }}>
                        {backtestResult.report.win_rate}%
                      </div>
                    </div>
                    <div style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>Profit Factor</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#38bdf8', marginTop: '4px' }}>
                        {backtestResult.report.profit_factor}
                      </div>
                    </div>
                    <div style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>Average R</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#f59e0b', marginTop: '4px' }}>
                        {backtestResult.report.average_r}R
                      </div>
                    </div>
                    <div style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>Total P&L</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: backtestResult.report.total_pnl >= 0 ? '#10b981' : '#f43f5e', marginTop: '4px' }}>
                        ₹{formatINR(backtestResult.report.total_pnl)}
                      </div>
                    </div>
                    <div style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>Max Drawdown</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#f87171', marginTop: '4px' }}>
                        {backtestResult.report.max_drawdown_pct}%
                      </div>
                    </div>
                  </div>

                  {/* Simulated Trades Table */}
                  <div style={{ background: '#0f172a', borderRadius: '8px', border: '1px solid #1e293b', overflow: 'hidden' }}>
                    <div style={{ padding: '10px 14px', background: '#0b111e', fontWeight: 600, fontSize: '12px', borderBottom: '1px solid #1e293b' }}>
                      Simulated Executions ({backtestResult.trades.length} trades)
                    </div>
                    <div style={{ maxHeight: '250px', overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                        <thead>
                          <tr style={{ color: '#64748b', textAlign: 'left', borderBottom: '1px solid #1e293b' }}>
                            <th style={{ padding: '8px 12px' }}>Symbol</th>
                            <th style={{ padding: '8px 12px' }}>Side</th>
                            <th style={{ padding: '8px 12px' }}>Entry</th>
                            <th style={{ padding: '8px 12px' }}>Exit</th>
                            <th style={{ padding: '8px 12px' }}>Net P&L</th>
                            <th style={{ padding: '8px 12px' }}>Exit Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {backtestResult.trades.map((t: any) => (
                            <tr key={t.id} style={{ borderBottom: '1px solid #1e293b' }}>
                              <td style={{ padding: '8px 12px', fontWeight: 600 }}>{t.symbol}</td>
                              <td style={{ padding: '8px 12px', color: t.side === 'BUY' ? '#34d399' : '#f87171', fontWeight: 700 }}>{t.side}</td>
                              <td style={{ padding: '8px 12px' }}>₹{t.entry_price.toFixed(2)}</td>
                              <td style={{ padding: '8px 12px' }}>₹{t.exit_price ? t.exit_price.toFixed(2) : '—'}</td>
                              <td style={{ padding: '8px 12px', fontWeight: 700, color: t.realized_pnl >= 0 ? '#10b981' : '#f43f5e' }}>
                                ₹{t.realized_pnl.toFixed(2)}
                              </td>
                              <td style={{ padding: '8px 12px', color: '#94a3b8' }}>{t.exit_reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Symbol Detail Panel (L2 Order Book, Imbalance Gauge, Walls, VWAP, Tape) */}
        <div style={{ display: 'flex', flexDirection: 'column', background: '#111827', borderRadius: '10px', border: '1px solid #1f293d', overflow: 'hidden' }}>
          
          {/* Header of Detail Panel */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#0d131f', borderBottom: '1px solid #1f293d' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>
                  {selectedBook?.symbol || 'Select Symbol'}
                </span>
                {selectedFeat?.spoof_detected && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#7f1d1d', color: '#fca5a5', padding: '2px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>
                    <AlertTriangle size={11} /> SPOOF DETECTED
                  </span>
                )}
              </div>
              <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                {selectedBook?.instrument_key || 'Click any stock from scanner to inspect depth'}
              </div>
            </div>

            {selectedBook && (
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>
                  ₹{formatINR(selectedBook.ltp)}
                </div>
                <div style={{ fontSize: '11px', color: selectedFeat && selectedBook.ltp >= selectedFeat.vwap ? '#34d399' : '#f87171' }}>
                  VWAP: ₹{selectedFeat?.vwap.toFixed(2) || '—'}
                </div>
                {onTradeStock && (
                  <button
                    onClick={() => onTradeStock(selectedBook.instrument_key)}
                    style={{
                      background: '#2563eb',
                      color: '#ffffff',
                      border: 'none',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      marginTop: '4px',
                    }}
                  >
                    Trade in Terminal
                  </button>
                )}
              </div>
            )}
          </div>

          {detailLoading && !selectedBook ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>Loading depth & microstructure...</div>
          ) : !selectedBook ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
              Select any stock from the table on the left to view top 10 market depth, OBI gauge, and resting walls.
            </div>
          ) : (
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              
              {/* Imbalance (OBI) Gauge & Microprice */}
              <div style={{ background: '#0b111e', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 600, color: '#94a3b8', marginBottom: '6px' }}>
                  <span>ORDER BOOK IMBALANCE (TOP 5)</span>
                  <span style={{ color: (selectedFeat?.obi_top5 || 0) >= 0 ? '#34d399' : '#f87171', fontWeight: 700 }}>
                    {((selectedFeat?.obi_top5 || 0) * 100).toFixed(1)}% {((selectedFeat?.obi_top5 || 0) >= 0 ? 'BUY BIAS' : 'SELL BIAS')}
                  </span>
                </div>

                {/* Horizontal Gauge Bar */}
                <div style={{ height: '10px', background: '#334155', borderRadius: '5px', position: 'relative', overflow: 'hidden', display: 'flex' }}>
                  {/* Bids side */}
                  <div style={{
                    width: `${Math.max(0, Math.min(100, ((selectedFeat?.obi_top5 || 0) + 1) * 50))}%`,
                    background: (selectedFeat?.obi_top5 || 0) >= 0 ? '#10b981' : '#f43f5e',
                    transition: 'width 0.2s ease',
                  }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#64748b', marginTop: '4px' }}>
                  <span>100% Ask Skew</span>
                  <span>Balanced</span>
                  <span>100% Bid Skew</span>
                </div>

                {/* Microprice vs Mid */}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #1e293b', fontSize: '11px' }}>
                  <div>
                    <span style={{ color: '#64748b' }}>Mid Price: </span>
                    <strong style={{ color: '#f8fafc' }}>₹{selectedFeat?.mid_price.toFixed(2)}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748b' }}>Microprice: </span>
                    <strong style={{ color: (selectedFeat?.microprice || 0) >= (selectedFeat?.mid_price || 0) ? '#34d399' : '#f87171' }}>
                      ₹{selectedFeat?.microprice.toFixed(2)}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748b' }}>Spread: </span>
                    <strong style={{ color: '#94a3b8' }}>₹{selectedFeat?.spread.toFixed(2)} ({selectedFeat?.spread_pct.toFixed(2)}%)</strong>
                  </div>
                </div>
              </div>

              {/* Top 10 Depth Ladder */}
              <div style={{ background: '#0b111e', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>LIVE DEPTH LADDER (TOP 10 LEVELS)</span>
                  <span style={{ fontSize: '10px', color: '#64748b' }}>Bids (Green) vs Asks (Red)</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px' }}>
                  {/* Bids column */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '10px', marginBottom: '4px', fontWeight: 600 }}>
                      <span>BID QTY</span>
                      <span>BID PRICE</span>
                    </div>
                    {selectedBook.bids.slice(0, 10).map((b, i) => {
                      const maxBidQty = Math.max(...selectedBook.bids.map((x) => x.quantity), 1);
                      const barWidth = Math.min(100, (b.quantity / maxBidQty) * 100);
                      return (
                        <div
                          key={`bid-${i}`}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            padding: '3px 6px',
                            position: 'relative',
                            marginBottom: '2px',
                            borderRadius: '3px',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              right: 0,
                              bottom: 0,
                              width: `${barWidth}%`,
                              background: '#10b98122',
                              zIndex: 0,
                            }}
                          />
                          <span style={{ zIndex: 1, color: '#94a3b8' }}>{formatVolume(b.quantity)}</span>
                          <span style={{ zIndex: 1, fontWeight: 700, color: '#34d399' }}>₹{b.price.toFixed(2)}</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Asks column */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '10px', marginBottom: '4px', fontWeight: 600 }}>
                      <span>ASK PRICE</span>
                      <span>ASK QTY</span>
                    </div>
                    {selectedBook.asks.slice(0, 10).map((a, i) => {
                      const maxAskQty = Math.max(...selectedBook.asks.map((x) => x.quantity), 1);
                      const barWidth = Math.min(100, (a.quantity / maxAskQty) * 100);
                      return (
                        <div
                          key={`ask-${i}`}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            padding: '3px 6px',
                            position: 'relative',
                            marginBottom: '2px',
                            borderRadius: '3px',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              bottom: 0,
                              width: `${barWidth}%`,
                              background: '#ef444422',
                              zIndex: 0,
                            }}
                          />
                          <span style={{ zIndex: 1, fontWeight: 700, color: '#f87171' }}>₹{a.price.toFixed(2)}</span>
                          <span style={{ zIndex: 1, color: '#94a3b8' }}>{formatVolume(a.quantity)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Resting Walls & Spoof Alerts */}
              {selectedFeat && selectedFeat.resting_walls.length > 0 && (
                <div style={{ background: '#0b111e', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', marginBottom: '8px' }}>
                    DETECTED LARGE RESTING WALLS (SPOOF RADAR)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {selectedFeat.resting_walls.map((wall, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 10px',
                          background: wall.side === 'BID' ? '#064e3b33' : '#7f1d1d33',
                          border: `1px solid ${wall.side === 'BID' ? '#059669' : '#dc2626'}`,
                          borderRadius: '6px',
                          fontSize: '11px',
                        }}
                      >
                        <div>
                          <strong style={{ color: wall.side === 'BID' ? '#34d399' : '#f87171' }}>
                            {wall.side} WALL
                          </strong>
                          <span style={{ color: '#f8fafc', marginLeft: '6px' }}>
                            {formatVolume(wall.quantity)} @ ₹{wall.price.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: '#94a3b8', fontSize: '10px' }}>
                          {wall.multiple_of_avg}x Avg &bull; Persisted {wall.persisted_seconds}s
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Trade Tape */}
              <div style={{ background: '#0b111e', padding: '12px', borderRadius: '8px', border: '1px solid #1e293b', flex: 1, minHeight: '140px' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>RECENT TRADE TAPE</span>
                  <span style={{ fontSize: '10px', color: (selectedFeat?.tape_aggressive_ratio || 0) >= 0 ? '#34d399' : '#f87171' }}>
                    Flow: {((selectedFeat?.tape_aggressive_ratio || 0) * 100).toFixed(0)}%
                  </span>
                </div>
                <div style={{ maxHeight: '160px', overflowY: 'auto' }}>
                  {selectedTape.length === 0 ? (
                    <div style={{ color: '#64748b', fontSize: '11px', textAlign: 'center', padding: '15px' }}>
                      Awaiting live executions...
                    </div>
                  ) : (
                    selectedTape.slice(-15).reverse().map((t, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '3px 6px',
                          fontSize: '11px',
                          borderBottom: '1px solid #1e293b22',
                        }}
                      >
                        <span style={{ color: '#64748b' }}>{new Date(t.timestamp * 1000).toLocaleTimeString()}</span>
                        <span style={{ fontWeight: 600, color: t.side === 'BUY' ? '#34d399' : '#f87171' }}>
                          ₹{t.price.toFixed(2)}
                        </span>
                        <span style={{ color: '#cbd5e1' }}>{formatVolume(t.quantity)}</span>
                        <span style={{
                          fontWeight: 700,
                          fontSize: '10px',
                          color: t.side === 'BUY' ? '#34d399' : '#f87171',
                        }}>
                          {t.side}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: Live Mode Confirmation */}
      {showLiveConfirmModal && (
        <div style={{ position: 'fixed', inset: 0, background: '#00000088', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999 }}>
          <div style={{ background: '#111827', border: '1px solid #ef4444', borderRadius: '12px', padding: '24px', maxWidth: '440px', width: '90%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#ef4444', marginBottom: '12px' }}>
              <AlertTriangle size={24} />
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700 }}>Enable Live Trading Mode</h3>
            </div>
            <p style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: '1.5' }}>
              Live trading mode will transmit automated orders directly to your connected Upstox broker account. Real funds will be risked on market executions.
            </p>
            <div style={{ background: '#7f1d1d33', border: '1px solid #ef444455', color: '#fca5a5', padding: '10px', borderRadius: '6px', fontSize: '11px', margin: '14px 0' }}>
              Execution risk, latency, and slippage can impact returns. Are you certain you want to proceed with live broker execution?
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                onClick={() => setShowLiveConfirmModal(false)}
                style={{ background: '#334155', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
              >
                Cancel
              </button>
              <button
                onClick={confirmLiveMode}
                style={{ background: '#dc2626', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontWeight: 700, cursor: 'pointer', fontSize: '12px' }}
              >
                Yes, Enable Live Mode
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Kill Switch Confirmation */}
      {showKillSwitchModal && (
        <div style={{ position: 'fixed', inset: 0, background: '#00000088', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999 }}>
          <div style={{ background: '#111827', border: '1px solid #dc2626', borderRadius: '12px', padding: '24px', maxWidth: '440px', width: '90%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#ef4444', marginBottom: '12px' }}>
              <ShieldAlert size={24} />
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700 }}>Trigger Emergency Kill Switch</h3>
            </div>
            <p style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: '1.5' }}>
              Activating the Kill Switch will immediately cancel all pending orders, liquidate and close all active positions, and halt the signal engine.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
              <button
                onClick={() => setShowKillSwitchModal(false)}
                style={{ background: '#334155', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
              >
                Cancel
              </button>
              <button
                onClick={handleKillSwitch}
                style={{ background: '#b91c1c', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontWeight: 700, cursor: 'pointer', fontSize: '12px' }}
              >
                Activate Kill Switch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Tune Configuration */}
      {showConfigModal && configData && (
        <div style={{ position: 'fixed', inset: 0, background: '#00000088', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999 }}>
          <div style={{ background: '#111827', border: '1px solid #334155', borderRadius: '12px', padding: '24px', maxWidth: '520px', width: '90%', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>
                Tune Quant Thresholds & Weights
              </h3>
              <button onClick={() => setShowConfigModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '16px' }}>&times;</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px' }}>
              <div>
                <label style={{ color: '#94a3b8', display: 'block', marginBottom: '4px' }}>Min Confidence Score (0-100)</label>
                <input
                  type="number"
                  value={configData.signal_engine?.min_confidence ?? 60}
                  onChange={(e) => setConfigData({
                    ...configData,
                    signal_engine: { ...configData.signal_engine, min_confidence: parseFloat(e.target.value) }
                  })}
                  style={{ width: '100%', background: '#1e293b', border: '1px solid #334155', color: '#fff', padding: '6px 10px', borderRadius: '6px' }}
                />
              </div>

              <div>
                <label style={{ color: '#94a3b8', display: 'block', marginBottom: '4px' }}>Min Risk/Reward Ratio</label>
                <input
                  type="number"
                  step="0.1"
                  value={configData.signal_engine?.min_rr_ratio ?? 1.5}
                  onChange={(e) => setConfigData({
                    ...configData,
                    signal_engine: { ...configData.signal_engine, min_rr_ratio: parseFloat(e.target.value) }
                  })}
                  style={{ width: '100%', background: '#1e293b', border: '1px solid #334155', color: '#fff', padding: '6px 10px', borderRadius: '6px' }}
                />
              </div>

              <div>
                <label style={{ color: '#94a3b8', display: 'block', marginBottom: '4px' }}>Risk Per Trade (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={configData.risk_manager?.risk_per_trade_pct ?? 1.0}
                  onChange={(e) => setConfigData({
                    ...configData,
                    risk_manager: { ...configData.risk_manager, risk_per_trade_pct: parseFloat(e.target.value) }
                  })}
                  style={{ width: '100%', background: '#1e293b', border: '1px solid #334155', color: '#fff', padding: '6px 10px', borderRadius: '6px' }}
                />
              </div>

              <div>
                <label style={{ color: '#94a3b8', display: 'block', marginBottom: '4px' }}>Max Daily Loss Limit (₹)</label>
                <input
                  type="number"
                  value={configData.risk_manager?.max_daily_loss ?? 30000}
                  onChange={(e) => setConfigData({
                    ...configData,
                    risk_manager: { ...configData.risk_manager, max_daily_loss: parseFloat(e.target.value) }
                  })}
                  style={{ width: '100%', background: '#1e293b', border: '1px solid #334155', color: '#fff', padding: '6px 10px', borderRadius: '6px' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
              <button
                onClick={() => setShowConfigModal(false)}
                style={{ background: '#334155', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
              >
                Cancel
              </button>
              <button
                onClick={() => handleSaveConfig(configData)}
                style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontWeight: 700, cursor: 'pointer', fontSize: '12px' }}
              >
                Save Configuration
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
