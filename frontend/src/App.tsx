import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Key,
  ChevronUp,
  ChevronDown,
  Zap,
  BarChart3,
  Layers,
  Wifi,
  WifiOff,
  AlertCircle
} from 'lucide-react';
import type {
  MarketSnapshot,
  StreamerStatus,
  SortField,
  SortDirection,
  FilterCategory,
} from './types/market';
import './App.css';

const isViteDev = window.location.port === '5173';
const API_BASE = isViteDev ? 'http://127.0.0.1:8000' : window.location.origin;
const WS_PROTO = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_HOST = isViteDev ? '127.0.0.1:8000' : window.location.host;
const WS_URL = `${WS_PROTO}//${WS_HOST}/ws`;

export const App: React.FC = () => {
  // Market data state (original live Upstox ticks only)
  const [snapshots, setSnapshots] = useState<Map<string, MarketSnapshot>>(new Map());
  const [status, setStatus] = useState<StreamerStatus>({
    is_connected: false,
    has_token: false,
    total_instruments: 0,
    ticks_per_sec: 0,
    total_ticks: 0,
  });

  // UI state
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<FilterCategory>('ALL');
  const [sortField, setSortField] = useState<SortField>('symbol');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [tokenInput, setTokenInput] = useState<string>(() => localStorage.getItem('upstox_token') || '');
  const [isSubmittingToken, setIsSubmittingToken] = useState<boolean>(false);
  const [tokenFeedback, setTokenFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Flash tracking for live price updates
  const [flashMap, setFlashMap] = useState<Map<string, 'flash-up' | 'flash-down'>>(new Map());
  const flashTimeoutRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // WebSocket reference
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  // Initialize and connect WebSocket
  useEffect(() => {
    let reconnectTimeout: ReturnType<typeof setTimeout>;

    const connectWebSocket = () => {
      try {
        const ws = new WebSocket(WS_URL);
        wsRef.current = ws;

        ws.onopen = () => {
          setWsConnected(true);
        };

        ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);

            if (message.type === 'init') {
              const newMap = new Map<string, MarketSnapshot>();
              const list: MarketSnapshot[] = message.data || [];
              list.forEach((snap) => newMap.set(snap.instrument_key, snap));
              setSnapshots(newMap);
              if (message.status) setStatus(message.status);
            } else if (message.type === 'ticks') {
              const updates: MarketSnapshot[] = message.data || [];
              if (updates.length > 0) {
                setSnapshots((prev) => {
                  const updated = new Map(prev);
                  const newFlashes = new Map(flashMap);

                  updates.forEach((item) => {
                    const old = updated.get(item.instrument_key);
                    if (old && old.ltp > 0 && item.ltp > 0 && item.ltp !== old.ltp) {
                      const flashClass = item.ltp > old.ltp ? 'flash-up' : 'flash-down';
                      newFlashes.set(item.instrument_key, flashClass);

                      const existingTimeout = flashTimeoutRef.current.get(item.instrument_key);
                      if (existingTimeout) clearTimeout(existingTimeout);

                      const to = setTimeout(() => {
                        setFlashMap((curr) => {
                          const c = new Map(curr);
                          c.delete(item.instrument_key);
                          return c;
                        });
                        flashTimeoutRef.current.delete(item.instrument_key);
                      }, 700);

                      flashTimeoutRef.current.set(item.instrument_key, to);
                    }
                    updated.set(item.instrument_key, item);
                  });

                  setFlashMap(newFlashes);
                  return updated;
                });
              }

              if (message.status) {
                setStatus(message.status);
              }
            }
          } catch (err) {
            console.error('Error parsing WebSocket message:', err);
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          reconnectTimeout = setTimeout(connectWebSocket, 2000);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch (err) {
        console.error('Failed to connect to WS:', err);
        reconnectTimeout = setTimeout(connectWebSocket, 2000);
      }
    };

    connectWebSocket();

    return () => {
      clearTimeout(reconnectTimeout);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  // Fetch status periodically
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/status`);
        const data = await res.json();
        setStatus(data);
      } catch {
        // ignore
      }
    };
    const timer = setInterval(fetchStatus, 3000);
    return () => clearInterval(timer);
  }, []);

  // Connect to live Upstox with access token
  const handleConnectUpstox = async () => {
    const token = tokenInput.trim();
    if (!token) {
      setTokenFeedback({ type: 'error', text: 'Please enter a valid Upstox Access Token.' });
      return;
    }
    setIsSubmittingToken(true);
    setTokenFeedback(null);
    try {
      localStorage.setItem('upstox_token', token);
      const res = await fetch(`${API_BASE}/api/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_token: token, mode: 'full' }),
      });
      const data = await res.json();
      if (res.ok && data.status !== 'error') {
        setTokenFeedback({ type: 'success', text: 'Connected to Upstox WebSocket Feed!' });
        const sRes = await fetch(`${API_BASE}/api/status`);
        setStatus(await sRes.json());
      } else {
        setTokenFeedback({ type: 'error', text: data.detail || data.message || 'Failed to connect to Upstox.' });
      }
    } catch (err: any) {
      setTokenFeedback({ type: 'error', text: err.message || 'Server error occurred.' });
    } finally {
      setIsSubmittingToken(false);
    }
  };

  const handleDisconnectUpstox = async () => {
    try {
      await fetch(`${API_BASE}/api/disconnect`, { method: 'POST' });
      const res = await fetch(`${API_BASE}/api/status`);
      setStatus(await res.json());
      setTokenFeedback({ type: 'success', text: 'Disconnected from Upstox.' });
    } catch (err) {
      console.error('Error disconnecting:', err);
    }
  };

  // Handle column sorting
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  // All instruments list
  const snapshotList = useMemo(() => Array.from(snapshots.values()), [snapshots]);

  // Live Statistics
  const stats = useMemo(() => {
    let gainers = 0;
    let losers = 0;
    let totalVol = 0;
    let activeTicks = 0;
    let topGainer: MarketSnapshot | null = null;
    let topLoser: MarketSnapshot | null = null;

    for (const snap of snapshotList) {
      if (snap.update_count > 0 || snap.ltp > 0) {
        activeTicks++;
      }
      if (snap.change > 0) gainers++;
      else if (snap.change < 0) losers++;
      totalVol += snap.volume;

      if (snap.ltp > 0) {
        if (!topGainer || snap.change_pct > topGainer.change_pct) {
          topGainer = snap;
        }
        if (!topLoser || snap.change_pct < topLoser.change_pct) {
          topLoser = snap;
        }
      }
    }

    return { gainers, losers, totalVol, activeTicks, topGainer, topLoser };
  }, [snapshotList]);

  // Filtered and sorted instruments (ALL 831 displayed in one single view, no pages)
  const displayedList = useMemo(() => {
    let list = snapshotList;

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          s.instrument_key.toLowerCase().includes(q)
      );
    }

    // Category filter
    if (category === 'GAINERS') {
      list = list.filter((s) => s.change > 0);
    } else if (category === 'LOSERS') {
      list = list.filter((s) => s.change < 0);
    } else if (category === 'ACTIVE') {
      list = list.filter((s) => s.update_count > 0 || s.volume > 0);
    }

    // Sort
    return list.sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];

      if (typeof aVal === 'string') {
        return sortDirection === 'asc'
          ? (aVal as string).localeCompare(bVal as string)
          : (bVal as string).localeCompare(aVal as string);
      }

      return sortDirection === 'asc' ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
  }, [snapshotList, searchQuery, category, sortField, sortDirection]);

  // Formatters
  const formatINR = (val: number) => {
    if (!val || val === 0) return '-';
    return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const formatVolume = (vol: number) => {
    if (!vol || vol === 0) return '-';
    if (vol >= 10000000) return `${(vol / 10000000).toFixed(2)} Cr`;
    if (vol >= 100000) return `${(vol / 100000).toFixed(2)} L`;
    if (vol >= 1000) return `${(vol / 1000).toFixed(1)} K`;
    return vol.toLocaleString('en-IN');
  };

  const formatTime = (ts: number) => {
    if (!ts) return '--:--:--';
    const d = new Date(ts);
    return d.toLocaleTimeString('en-IN', { hour12: false });
  };

  return (
    <div className="terminal-container">
      {/* Top Header */}
      <header className="terminal-header">
        <div className="header-left">
          <div className="brand-logo">
            <BarChart3 className="text-cyan" size={24} />
            <div>
              <div className="brand-title">UPSTOX LIVE WEBSOCKET TERMINAL</div>
              <div className="brand-subtitle">Real Continuous Stream &bull; C++ Engine &bull; All 831 Instruments</div>
            </div>
          </div>

          {/* Connection Status Pill */}
          <div className="status-badges">
            <div className={`status-pill ${status.is_connected ? 'pill-connected' : 'pill-disconnected'}`}>
              <span className="pulsing-dot"></span>
              {status.is_connected ? 'UPSTOX WEBSOCKET LIVE' : 'AWAITING UPSTOX CONNECTION'}
            </div>

            <div className="metric-pill">
              {wsConnected ? <Wifi size={14} className="text-green" /> : <WifiOff size={14} className="text-red" />}
              <span>{wsConnected ? 'Backend WS Online' : 'WS Reconnecting'}</span>
            </div>

            <div className="metric-pill">
              <Zap size={14} className="text-yellow" />
              <span><strong>{status.ticks_per_sec.toLocaleString()}</strong> ticks/s</span>
            </div>

            <div className="metric-pill">
              <Layers size={14} className="text-purple" />
              <span><strong>{displayedList.length}</strong> / 831 Instruments (Continuous View)</span>
            </div>
          </div>
        </div>

        {/* Quick Access Token Connector */}
        <div className="header-actions token-connector">
          <div className="token-input-wrapper">
            <Key size={14} className="text-muted input-icon" />
            <input
              type="text"
              placeholder="Paste Upstox Access Token (eyJhbGci...)"
              value={tokenInput}
              onChange={(e) => {
                setTokenInput(e.target.value);
                setTokenFeedback(null);
              }}
              className={`header-token-input ${tokenInput && !tokenInput.trim().startsWith('eyJ') ? 'input-warning' : ''}`}
            />
          </div>

          {status.is_connected ? (
            <button className="btn btn-danger" onClick={handleDisconnectUpstox}>
              Disconnect
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={isSubmittingToken || !tokenInput.trim()}
              onClick={handleConnectUpstox}
            >
              {isSubmittingToken ? 'Connecting...' : 'Connect Live'}
            </button>
          )}
        </div>
      </header>

      {/* Real-time Token Format Hint */}
      {tokenInput.trim() && !tokenInput.trim().startsWith('eyJ') && !status.is_connected && (
        <div className="key-warning-bar">
          <span>
            ⚠️ <strong>Input Notice:</strong> The key you entered looks like an Upstox API Key / Client ID (UUID).
            The WebSocket feed requires a <strong>daily OAuth Access Token</strong> (a long JWT token starting with <code>eyJ...</code>).
            Generate today&apos;s Access Token from the <a href="https://account.upstox.com/developer/apps" target="_blank" rel="noreferrer">Upstox Developer Portal</a>.
          </span>
        </div>
      )}

      {/* Notification Banner when disconnected */}
      {!status.is_connected && (
        <div className="alert-strip">
          <div className="flex-center gap-2">
            <AlertCircle size={16} className="text-yellow" />
            <span>
              <strong>Upstox WebSocket Disconnected:</strong> Paste your daily Upstox Access Token in the box above and click <strong>Connect Live</strong> (or configure <code>UPSTOX_ACCESS_TOKEN</code> in <code>.env</code>).
            </span>
          </div>
          {tokenFeedback && (
            <span className={`feedback-tag feedback-${tokenFeedback.type}`}>
              {tokenFeedback.text}
            </span>
          )}
        </div>
      )}

      {/* KPI Stats Strip */}
      <section className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-label">Market Feed</div>
          <div className="kpi-value text-cyan">NSE EQ Upstox Feed</div>
          <div className="kpi-sub">{status.total_ticks.toLocaleString()} Total Live Ticks Ingested</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Market Breadth</div>
          <div className="kpi-value flex-gap">
            <span className="text-green">▲ {stats.gainers}</span>
            <span className="text-muted">/</span>
            <span className="text-red">▼ {stats.losers}</span>
          </div>
          <div className="kpi-sub">Advances / Declines</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Top Gainer</div>
          <div className="kpi-value text-green">
            {stats.topGainer ? `${stats.topGainer.symbol} +${stats.topGainer.change_pct.toFixed(2)}%` : '--'}
          </div>
          <div className="kpi-sub">
            {stats.topGainer ? `₹${formatINR(stats.topGainer.ltp)}` : 'Awaiting live trade'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Top Loser</div>
          <div className="kpi-value text-red">
            {stats.topLoser ? `${stats.topLoser.symbol} ${stats.topLoser.change_pct.toFixed(2)}%` : '--'}
          </div>
          <div className="kpi-sub">
            {stats.topLoser ? `₹${formatINR(stats.topLoser.ltp)}` : 'Awaiting live trade'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Cumulative Volume</div>
          <div className="kpi-value text-yellow">{formatVolume(stats.totalVol)}</div>
          <div className="kpi-sub">{stats.activeTicks} Instruments Ticking</div>
        </div>
      </section>

      {/* Search & Filter Bar */}
      <section className="controls-bar">
        <div className="search-box">
          <Search size={16} className="text-muted" />
          <input
            type="text"
            placeholder="Search all 831 instruments (e.g. RELIANCE, HDFCBANK, INF204...)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button className="clear-search" onClick={() => setSearchQuery('')}>×</button>
          )}
        </div>

        <div className="filter-tabs">
          <button
            className={`tab-btn ${category === 'ALL' ? 'active' : ''}`}
            onClick={() => setCategory('ALL')}
          >
            All Instruments ({snapshotList.length})
          </button>
          <button
            className={`tab-btn ${category === 'GAINERS' ? 'active' : ''}`}
            onClick={() => setCategory('GAINERS')}
          >
            Gainers ({stats.gainers})
          </button>
          <button
            className={`tab-btn ${category === 'LOSERS' ? 'active' : ''}`}
            onClick={() => setCategory('LOSERS')}
          >
            Losers ({stats.losers})
          </button>
          <button
            className={`tab-btn ${category === 'ACTIVE' ? 'active' : ''}`}
            onClick={() => setCategory('ACTIVE')}
          >
            Active Ticks ({stats.activeTicks})
          </button>
        </div>

        <div className="continuous-badge">
          <span>Continuous View (No Pagination &bull; All 831 Loaded)</span>
        </div>
      </section>

      {/* Continuous Live Market Table - All 831 in one view */}
      <main className="table-wrapper">
        <table className="market-table">
          <thead>
            <tr>
              <th onClick={() => handleSort('symbol')} className="sortable">
                <div className="th-content">
                  Symbol {sortField === 'symbol' && (sortDirection === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </div>
              </th>
              <th>Instrument Key</th>
              <th onClick={() => handleSort('ltp')} className="sortable text-right">
                <div className="th-content justify-end">
                  LTP (₹) {sortField === 'ltp' && (sortDirection === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </div>
              </th>
              <th onClick={() => handleSort('change')} className="sortable text-right">
                <div className="th-content justify-end">
                  Change (₹) {sortField === 'change' && (sortDirection === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </div>
              </th>
              <th onClick={() => handleSort('change_pct')} className="sortable text-right">
                <div className="th-content justify-end">
                  % Change {sortField === 'change_pct' && (sortDirection === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </div>
              </th>
              <th onClick={() => handleSort('open')} className="sortable text-right">
                <div className="th-content justify-end">Open (₹)</div>
              </th>
              <th onClick={() => handleSort('high')} className="sortable text-right">
                <div className="th-content justify-end">High (₹)</div>
              </th>
              <th onClick={() => handleSort('low')} className="sortable text-right">
                <div className="th-content justify-end">Low (₹)</div>
              </th>
              <th onClick={() => handleSort('close')} className="sortable text-right">
                <div className="th-content justify-end">Close (₹)</div>
              </th>
              <th onClick={() => handleSort('volume')} className="sortable text-right">
                <div className="th-content justify-end">
                  Volume {sortField === 'volume' && (sortDirection === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </div>
              </th>
              <th className="text-right">Bid / Ask</th>
              <th onClick={() => handleSort('last_trade_time')} className="sortable text-center">
                <div className="th-content justify-center">Last Update</div>
              </th>
            </tr>
          </thead>
          <tbody>
            {displayedList.length === 0 ? (
              <tr>
                <td colSpan={12} className="empty-state">
                  No instruments matching &quot;{searchQuery}&quot;
                </td>
              </tr>
            ) : (
              displayedList.map((item) => {
                const flash = flashMap.get(item.instrument_key) || '';
                const isPositive = item.change > 0;
                const isNegative = item.change < 0;
                const changeClass = isPositive ? 'text-green' : isNegative ? 'text-red' : 'text-neutral';

                return (
                  <tr key={item.instrument_key} className="table-row">
                    {/* Symbol */}
                    <td className="cell-symbol">
                      <span className="symbol-name">{item.symbol}</span>
                      <span className="badge-nse">NSE</span>
                    </td>

                    {/* Instrument Key */}
                    <td className="cell-key">
                      <code>{item.instrument_key}</code>
                    </td>

                    {/* LTP */}
                    <td className={`cell-number cell-ltp ${flash}`}>
                      <strong>{item.ltp > 0 ? `₹${formatINR(item.ltp)}` : '-'}</strong>
                    </td>

                    {/* Change */}
                    <td className={`cell-number ${changeClass}`}>
                      {item.ltp > 0
                        ? isPositive
                          ? `+${formatINR(item.change)}`
                          : formatINR(item.change)
                        : '-'}
                    </td>

                    {/* % Change */}
                    <td className="cell-number">
                      {item.ltp > 0 ? (
                        <span className={`badge-pct ${isPositive ? 'badge-pct-green' : isNegative ? 'badge-pct-red' : 'badge-pct-neutral'}`}>
                          {isPositive ? `+${item.change_pct.toFixed(2)}%` : `${item.change_pct.toFixed(2)}%`}
                        </span>
                      ) : (
                        <span className="badge-pct badge-pct-neutral">-</span>
                      )}
                    </td>

                    {/* Open */}
                    <td className="cell-number text-muted">
                      {item.open > 0 ? `₹${formatINR(item.open)}` : '-'}
                    </td>

                    {/* High */}
                    <td className="cell-number text-green-dim">
                      {item.high > 0 ? `₹${formatINR(item.high)}` : '-'}
                    </td>

                    {/* Low */}
                    <td className="cell-number text-red-dim">
                      {item.low > 0 ? `₹${formatINR(item.low)}` : '-'}
                    </td>

                    {/* Close */}
                    <td className="cell-number text-muted">
                      {item.prev_close > 0 ? `₹${formatINR(item.prev_close)}` : item.close > 0 ? `₹${formatINR(item.close)}` : '-'}
                    </td>

                    {/* Volume */}
                    <td className="cell-number font-mono">{formatVolume(item.volume)}</td>

                    {/* Bid / Ask */}
                    <td className="cell-number cell-depth">
                      {item.bid_price > 0 || item.ask_price > 0 ? (
                        <>
                          <span className="text-green-dim">{formatINR(item.bid_price)}</span>
                          <span className="text-muted"> / </span>
                          <span className="text-red-dim">{formatINR(item.ask_price)}</span>
                        </>
                      ) : (
                        <span className="text-muted">-</span>
                      )}
                    </td>

                    {/* Last Update */}
                    <td className="cell-center text-muted font-mono text-xs">
                      {item.last_trade_time > 0 ? formatTime(item.last_trade_time) : '--:--:--'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </main>

      {/* Compact Status Bar Footer */}
      <footer className="terminal-footer">
        <div className="text-muted text-sm">
          Showing all <strong>{displayedList.length}</strong> instruments in continuous view
        </div>
        <div className="flex-center gap-2 text-xs text-muted">
          <span>Upstox Market Data Feed v3 &bull; Protobuf Binary &bull; C++ Acceleration Engine</span>
        </div>
      </footer>
    </div>
  );
};

export default App;
