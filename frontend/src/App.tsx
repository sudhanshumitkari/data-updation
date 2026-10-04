import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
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
  AlertCircle,
  LayoutGrid,
  Table as TableIcon,
  Menu,
  X,
  Sparkles,
  Eye,
  EyeOff,
  TrendingUp,
  Wallet,
  User as UserIcon,
  Activity,
  Settings,
} from 'lucide-react';
import type {
  MarketSnapshot,
  StreamerStatus,
  SortField,
  SortDirection,
  FilterCategory,
} from './types/market';
import type { PaperTradingAccount, PaperOrder } from './types/trading';
import type { User, AuthView } from './types/auth';
import rawInstruments from './data/instruments.json';
import { directStreamer } from './services/upstoxDirect';
import { PaperTradingPage } from './components/PaperTradingPage';
import { QuantSignalsTab } from './components/QuantSignalsTab';
import { PaperTradingService } from './services/paperTradingService';
import { authService } from './services/authService';
import { AuthPage } from './components/auth/AuthPage';
import { UserMenu } from './components/auth/UserMenu';
import { AccountPage } from './components/auth/AccountPage';
import './App.css';

// Dynamic endpoint resolution (supports Vercel, custom backend URL, or local)
const getEndpoints = () => {
  const customUrl = localStorage.getItem('backend_url') || (import.meta as any).env?.VITE_BACKEND_URL;
  if (customUrl && customUrl.trim()) {
    const cleanUrl = customUrl.trim().replace(/\/+$/, '');
    const isHttps = cleanUrl.startsWith('https://');
    const host = cleanUrl.replace(/^https?:\/\//, '');
    return {
      apiBase: cleanUrl,
      wsUrl: `${isHttps ? 'wss:' : 'ws:'}//${host}/ws`,
      isCustom: true,
    };
  }

  const isViteDev = window.location.port === '5173';
  const apiBase = isViteDev ? 'http://127.0.0.1:8000' : window.location.origin;
  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsHost = isViteDev ? '127.0.0.1:8000' : window.location.host;
  const wsUrl = `${wsProto}//${wsHost}/ws`;

  return { apiBase, wsUrl, isCustom: false };
};

// Pre-populate all 831 instruments from INSTRUMENTS.csv JSON
const buildInitialSnapshots = (): Map<string, MarketSnapshot> => {
  const map = new Map<string, MarketSnapshot>();
  for (const inst of (rawInstruments as any[])) {
    map.set(inst.instrument_key, {
      instrument_key: inst.instrument_key,
      symbol: inst.symbol,
      ltp: 0,
      prev_close: 0,
      open: 0,
      high: 0,
      low: 0,
      close: 0,
      change: 0,
      change_pct: 0,
      volume: 0,
      bid_price: 0,
      ask_price: 0,
      bid_qty: 0,
      ask_qty: 0,
      total_buy_qty: 0,
      total_sell_qty: 0,
      depth: [],
      last_trade_time: 0,
      update_count: 0,
      price_direction: 0,
    });
  }
  return map;
};

export const App: React.FC = () => {
  const [endpoints] = useState(getEndpoints);

  // Streaming mode: 'direct' (Browser -> Upstox WebSocket) or 'backend' (Persistent 24/7 Cloud/Local Server)
  const [streamMode, setStreamMode] = useState<'direct' | 'backend'>(() => {
    const saved = localStorage.getItem('stream_mode');
    if (saved === 'direct' || saved === 'backend') return saved;
    const customUrl = localStorage.getItem('backend_url') || (import.meta as any).env?.VITE_BACKEND_URL;
    if (customUrl && customUrl.trim()) return 'backend';
    return 'direct';
  });

  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [settingsUrlInput, setSettingsUrlInput] = useState<string>(() => {
    return localStorage.getItem('backend_url') || (import.meta as any).env?.VITE_BACKEND_URL || '';
  });
  const [settingsModeSelection, setSettingsModeSelection] = useState<'direct' | 'backend'>(streamMode);

  // Responsive state
  const [isMobile, setIsMobile] = useState<boolean>(() => window.innerWidth < 768);
  const [viewMode, setViewMode] = useState<'card' | 'table'>(() => (window.innerWidth < 768 ? 'card' : 'table'));
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'market' | 'signals' | 'trade' | 'account'>('market');
  const [currentUser, setCurrentUser] = useState<User | null>(() => authService.getUser());
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);
  const [authView, setAuthView] = useState<AuthView>('login');
  const [redirectPath, setRedirectPath] = useState<string>('/market');
  const [paperAccount, setPaperAccount] = useState<PaperTradingAccount>(() =>
    PaperTradingService.getAccount(authService.getUser()?.email)
  );
  const [userOrders, setUserOrders] = useState<PaperOrder[]>(() => {
    try {
      const email = authService.getUser()?.email?.toLowerCase();
      const all = JSON.parse(localStorage.getItem('all_placed_orders_history') || '[]');
      if (!email) return [];
      return all.filter((o: PaperOrder) => o.user_email?.toLowerCase() === email);
    } catch {
      return [];
    }
  });
  const [orderToast, setOrderToast] = useState<{ id: string; title: string; subtitle: string } | null>(null);
  const [tradePrefillKey, setTradePrefillKey] = useState<string | null>(null);

  // Secret / Masked token visibility
  const [showToken, setShowToken] = useState<boolean>(false);

  // Market Depth Order Book Modal selection
  const [selectedDepthKey, setSelectedDepthKey] = useState<string | null>(null);
  const [depthLevelsCount, setDepthLevelsCount] = useState<number>(15);

  const ENV_TOKEN = ((import.meta as any).env?.VITE_UPSTOX_ACCESS_TOKEN || '').trim();
  const getInitialToken = () => localStorage.getItem('upstox_token') || ENV_TOKEN;

  // Market data state - initialized with all 831 instruments
  const [snapshots, setSnapshots] = useState<Map<string, MarketSnapshot>>(buildInitialSnapshots);
  const [status, setStatus] = useState<StreamerStatus>(() => ({
    is_connected: false,
    has_token: Boolean(getInitialToken()),
    total_instruments: rawInstruments.length,
    ticks_per_sec: 0,
    total_ticks: 0,
  }));

  // UI state
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<FilterCategory>('ALL');
  const [sortField, setSortField] = useState<SortField>('symbol');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [tokenInput, setTokenInput] = useState<string>(getInitialToken);
  const [isSubmittingToken, setIsSubmittingToken] = useState<boolean>(false);
  const [tokenFeedback, setTokenFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expandedCardKey, setExpandedCardKey] = useState<string | null>(null);

  // Flash tracking for price updates
  const [flashMap, setFlashMap] = useState<Map<string, 'flash-up' | 'flash-down'>>(new Map());
  const flashTimeoutRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // WebSocket reference for backend mode
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const autoConnectAttemptedRef = useRef<boolean>(false);

  // Track window resizing for mobile breakpoint
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Shared tick update processor with green/red flash animations
  const handleBatchUpdates = useCallback((updates: MarketSnapshot[]) => {
    if (!updates || updates.length === 0) return;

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

        if (!item.symbol && old?.symbol) {
          item.symbol = old.symbol;
        }
        updated.set(item.instrument_key, item);
      });

      setFlashMap(newFlashes);
      return updated;
    });
  }, [flashMap]);

  // Handle incoming order from WebSocket, BroadcastChannel or S3 (STRICTLY CURRENT USER ONLY)
  const handleIncomingOrder = useCallback((order: PaperOrder) => {
    if (!order || !order.id || !currentUser?.email) return;
    const myEmail = currentUser.email.trim().toLowerCase();
    const orderEmail = order.user_email?.trim().toLowerCase();
    
    // Ignore any orders placed by other users
    if (orderEmail !== myEmail) return;

    setUserOrders((prev) => {
      if (prev.some((o) => o.id === order.id)) return prev;
      return [order, ...prev].slice(0, 100);
    });

    setOrderToast({
      id: order.id,
      title: `🔔 Order Placed: ${order.side} ${order.quantity} ${order.symbol}`,
      subtitle: `@ ₹${order.entry_price.toFixed(2)} - Confirmed for ${currentUser.email}`,
    });

    setTimeout(() => {
      setOrderToast((curr) => (curr?.id === order.id ? null : curr));
    }, 6000);
  }, [currentUser?.email]);

  // Check authentication session and handle URL routes on initial mount
  useEffect(() => {
    const initAuth = async () => {
      try {
        const user = await authService.checkSession();
        setCurrentUser(user);
        if (user) {
          setPaperAccount(PaperTradingService.getAccount(user.email));
        }

        const path = window.location.pathname.toLowerCase();
        const searchParams = new URLSearchParams(window.location.search);
        const redirectParam = searchParams.get('redirect');

        if (path === '/signup') {
          setAuthView('signup');
        } else if (path === '/forgot-password') {
          setAuthView('forgot-password');
        } else if (path === '/reset-password') {
          setAuthView('reset-password');
        } else if (path === '/login') {
          setAuthView('login');
        } else if (path === '/signals') {
          setActiveTab('signals');
        } else if (path === '/trade') {
          setActiveTab('trade');
        } else if (path === '/account') {
          setActiveTab('account');
        } else {
          setActiveTab('market');
        }

        if (redirectParam) {
          setRedirectPath(redirectParam);
        } else if (!user && !['/login', '/signup', '/forgot-password', '/reset-password'].includes(path)) {
          const intended = path + window.location.search;
          setRedirectPath(intended);
          window.history.replaceState({}, '', `/login?redirect=${encodeURIComponent(intended)}`);
        }
      } catch (err) {
        console.error('Session init error:', err);
      } finally {
        setIsCheckingAuth(false);
      }
    };

    initAuth();

    // Browser navigation back/forward listener
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase();
      if (path === '/signup') setAuthView('signup');
      else if (path === '/forgot-password') setAuthView('forgot-password');
      else if (path === '/reset-password') setAuthView('reset-password');
      else if (path === '/login') setAuthView('login');
      else if (path === '/signals') setActiveTab('signals');
      else if (path === '/trade') setActiveTab('trade');
      else if (path === '/account') setActiveTab('account');
      else setActiveTab('market');
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Listen to auth changes (e.g. cross-tab login/logout)
  useEffect(() => {
    const unsub = authService.subscribe((user) => {
      setCurrentUser(user);
      if (user) {
        setPaperAccount(PaperTradingService.getAccount(user.email));
      }
    });
    return () => unsub();
  }, []);

  const navigateToTab = (tab: 'market' | 'signals' | 'trade' | 'account') => {
    setActiveTab(tab);
    window.history.pushState({}, '', `/${tab}`);
  };

  const handleLogout = async () => {
    await authService.logout();
    setCurrentUser(null);
    setAuthView('login');
    window.history.pushState({}, '', '/login');
  };

  // Synchronize orders when currentUser changes
  useEffect(() => {
    if (!currentUser?.email) {
      setUserOrders([]);
      return;
    }
    const myEmail = currentUser.email.trim().toLowerCase();
    try {
      const all = JSON.parse(localStorage.getItem('all_placed_orders_history') || '[]');
      setUserOrders(all.filter((o: PaperOrder) => o.user_email?.trim().toLowerCase() === myEmail));
    } catch {
      setUserOrders([]);
    }
  }, [currentUser?.email]);

  // Listen to cross-tab order notifications for the current user
  useEffect(() => {
    let ch: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        ch = new BroadcastChannel('paper_trading_orders');
        ch.onmessage = (e) => {
          if (e.data?.type === 'ORDER_PLACED' && e.data?.order) {
            handleIncomingOrder(e.data.order);
          } else if (e.data?.type === 'ORDER_CLOSED' && e.data?.trade) {
            setUserOrders((prev) =>
              prev.map((o) => (o.id === e.data.trade?.id ? { ...o, status: 'CLOSED' } : o))
            );
          }
        };
      } catch {}
    }
    return () => {
      ch?.close();
    };
  }, [handleIncomingOrder]);

  // Periodic user orders fetch from backend
  useEffect(() => {
    if (!currentUser?.email) return;
    const fetchOrders = async () => {
      const myEmail = currentUser.email.trim().toLowerCase();
      const orders = await PaperTradingService.fetchAllGlobalOrders(endpoints.apiBase, myEmail);
      if (orders) {
        setUserOrders(orders.filter((o) => o.user_email?.trim().toLowerCase() === myEmail));
      }
    };
    fetchOrders();
    const interval = setInterval(fetchOrders, 4000);
    return () => clearInterval(interval);
  }, [endpoints.apiBase, currentUser?.email]);

  // Connect to live Upstox with token
  const handleConnectUpstox = useCallback(async (tokenToUse?: string) => {
    const token = (tokenToUse !== undefined ? tokenToUse : tokenInput).trim();
    if (!token) {
      setTokenFeedback({ type: 'error', text: 'Please configure a valid Upstox Access Token.' });
      return;
    }

    setIsSubmittingToken(true);
    setTokenFeedback(null);

    try {
      localStorage.setItem('upstox_token', token);

      if (streamMode === 'direct') {
        const res = await directStreamer.connect(token, 'full');
        if (res.status === 'success') {
          setTokenFeedback({ type: 'success', text: 'Connected to Upstox Live WebSocket Feed!' });
          setStatus(directStreamer.getStatus());
          // Proactively notify backend if running so it also fetches continuously 24/7!
          try {
            fetch(`${endpoints.apiBase}/api/connect`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ access_token: token, mode: 'full' }),
            }).catch(() => {});
          } catch {}
        } else {
          setTokenFeedback({ type: 'error', text: res.message });
        }
      } else {
        // Backend mode (Persistent Server)
        const res = await fetch(`${endpoints.apiBase}/api/connect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ access_token: token, mode: 'full' }),
        });
        const data = await res.json();
        if (res.ok && data.status !== 'error') {
          setTokenFeedback({ type: 'success', text: 'Connected to Upstox via C++ Engine Backend!' });
          const sRes = await fetch(`${endpoints.apiBase}/api/status`);
          setStatus(await sRes.json());
        } else {
          setTokenFeedback({ type: 'error', text: data.detail || data.message || 'Failed to connect to backend.' });
        }
      }
    } catch (err: any) {
      setTokenFeedback({ type: 'error', text: err.message || 'Unable to establish connection.' });
    } finally {
      setIsSubmittingToken(false);
    }
  }, [tokenInput, streamMode, endpoints.apiBase]);

  // Disconnect Upstox
  const handleDisconnectUpstox = async () => {
    if (streamMode === 'direct') {
      directStreamer.disconnect();
      setStatus(directStreamer.getStatus());
      setTokenFeedback({ type: 'success', text: 'Disconnected from Upstox.' });
    } else {
      try {
        await fetch(`${endpoints.apiBase}/api/disconnect`, { method: 'POST' });
        const res = await fetch(`${endpoints.apiBase}/api/status`);
        setStatus(await res.json());
        setTokenFeedback({ type: 'success', text: 'Disconnected from Upstox backend.' });
      } catch (err) {
        console.error('Error disconnecting:', err);
      }
    }
  };

  // Direct Upstox Streamer Listener Setup & Auto-Connect
  useEffect(() => {
    if (streamMode === 'direct') {
      const unsubFeed = directStreamer.subscribeFeed(handleBatchUpdates);
      const unsubStatus = directStreamer.subscribeStatus((newStatus) => {
        setStatus(newStatus);
      });

      // Zero-Click Auto-Connect: if token is saved or in env, connect immediately on page load!
      const savedToken = getInitialToken();
      if (savedToken.trim() && !autoConnectAttemptedRef.current) {
        autoConnectAttemptedRef.current = true;
        handleConnectUpstox(savedToken);
      }

      return () => {
        unsubFeed();
        unsubStatus();
      };
    }
  }, [streamMode, handleBatchUpdates, handleConnectUpstox]);

  // Backend WebSocket Setup (only used when streamMode is 'backend')
  useEffect(() => {
    if (streamMode !== 'backend') {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let reconnectTimeout: ReturnType<typeof setTimeout>;

    const connectWebSocket = () => {
      try {
        const ws = new WebSocket(endpoints.wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          setWsConnected(true);

          const savedToken = getInitialToken();
          if (savedToken.trim() && !autoConnectAttemptedRef.current) {
            autoConnectAttemptedRef.current = true;
            handleConnectUpstox(savedToken);
          }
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
              handleBatchUpdates(updates);
              if (message.status) {
                setStatus(message.status);
              }
            } else if (message.type === 'order_placed') {
              handleIncomingOrder(message.data);
            } else if (message.type === 'order_closed') {
              setUserOrders((prev: PaperOrder[]) =>
                prev.map((o: PaperOrder) => (o.id === message.data.id ? { ...o, status: 'CLOSED' } : o))
              );
            } else if (message.type === 'order_canceled') {
              setUserOrders((prev: PaperOrder[]) =>
                prev.map((o: PaperOrder) => (o.id === message.data.id ? { ...o, status: 'CANCELLED' } : o))
              );
            }
          } catch (err) {
            console.error('Error parsing WebSocket message:', err);
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          reconnectTimeout = setTimeout(connectWebSocket, 3000);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch (err) {
        console.error('Failed to connect to WS:', err);
        reconnectTimeout = setTimeout(connectWebSocket, 3000);
      }
    };

    connectWebSocket();

    return () => {
      clearTimeout(reconnectTimeout);
      if (wsRef.current) wsRef.current.close();
    };
  }, [streamMode, endpoints.wsUrl, handleBatchUpdates, handleConnectUpstox]);

  // Periodic status fetch in backend mode
  useEffect(() => {
    if (streamMode !== 'backend') return;

    const fetchStatus = async () => {
      try {
        const res = await fetch(`${endpoints.apiBase}/api/status`);
        const data = await res.json();
        setStatus(data);
      } catch {
        // ignore
      }
    };
    const timer = setInterval(fetchStatus, 3500);
    return () => clearInterval(timer);
  }, [streamMode, endpoints.apiBase]);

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

  // Selected Stock for 15-Level Market Depth Order Book
  const selectedDepthSnap = useMemo(() => {
    if (!selectedDepthKey) return null;
    return snapshots.get(selectedDepthKey) || null;
  }, [selectedDepthKey, snapshots]);

  // Dynamically request full_d30 mode for the actively inspected stock so it gets deep depth (up to 15/30 levels)
  // while keeping all other 830 stocks streaming live in 'full' mode without hitting Upstox's 30-instrument limit
  useEffect(() => {
    if (!selectedDepthKey) return;

    if (streamMode === 'direct') {
      directStreamer.changeMode([selectedDepthKey], 'full_d30');
    } else {
      fetch(`${endpoints.apiBase}/api/change_mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instrument_keys: [selectedDepthKey], mode: 'full_d30' }),
      }).catch(() => {});
    }

    return () => {
      if (streamMode === 'direct') {
        directStreamer.changeMode([selectedDepthKey], 'full');
      } else {
        fetch(`${endpoints.apiBase}/api/change_mode`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ instrument_keys: [selectedDepthKey], mode: 'full' }),
        }).catch(() => {});
      }
    };
  }, [selectedDepthKey, streamMode, endpoints.apiBase]);

  // Automated Target Price & Stop Loss Exit Evaluator for Virtual Paper Trading
  useEffect(() => {
    if (paperAccount.positions.length === 0 && paperAccount.pending_orders.length === 0) return;
    const { updatedAccount, exits, filledOrders } = PaperTradingService.evaluateLiveTicks(
      paperAccount,
      snapshots
    );
    if (exits.length > 0 || filledOrders.length > 0) {
      setPaperAccount(updatedAccount);
    }
  }, [snapshots, paperAccount]);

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

  // Filtered and sorted instruments (ALL 831 loaded in continuous view)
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

  // Paginated/windowed rendering for instant mobile responsiveness
  const [renderLimit, setRenderLimit] = useState(50);

  useEffect(() => {
    setRenderLimit(50);
  }, [searchQuery, category, sortField, sortDirection]);

  const visibleList = useMemo(() => {
    return displayedList.slice(0, renderLimit);
  }, [displayedList, renderLimit]);

  // Keep visited tabs in DOM for zero-latency instant tab switching
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set([activeTab]));

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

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

  const hasSavedToken = Boolean(getInitialToken());

  const handleAuthSuccess = useCallback((u: User, redirectTo?: string) => {
    setCurrentUser(u);
    setPaperAccount(PaperTradingService.getAccount(u.email));
    const target = redirectTo || '/market';
    if (target.includes('/signals')) setActiveTab('signals');
    else if (target.includes('/trade')) setActiveTab('trade');
    else if (target.includes('/account')) setActiveTab('account');
    else setActiveTab('market');
    window.history.replaceState({}, '', target.startsWith('/') ? target : `/${target}`);
  }, []);

  const handleAuthNavigate = useCallback((view: AuthView) => {
    setAuthView(view);
    window.history.pushState({}, '', `/${view}`);
  }, []);

  if (isCheckingAuth) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: '#131722' }}>
        <div style={{ textAlign: 'center', color: '#787b86' }}>
          <div className="auth-spinner" style={{ width: 40, height: 40, margin: '0 auto 16px', border: '3px solid rgba(41, 98, 255, 0.2)', borderTopColor: '#2962ff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          <h3 style={{ color: '#fff', fontSize: '16px', fontWeight: 600, marginBottom: '6px' }}>Connecting to Terminal...</h3>
          <p style={{ fontSize: '12px', margin: 0 }}>Initializing TradingView workspace session</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthPage
        initialView={authView}
        redirectUrl={redirectPath}
        onAuthSuccess={handleAuthSuccess}
        onNavigate={handleAuthNavigate}
      />
    );
  }

  return (
    <div className="terminal-container">
      {/* Top Header */}
      <header className="terminal-header">
        <div className="header-left">
          <div className="brand-logo">
            <div className="tv-header-icon-box" style={{ position: 'relative' }}>
              <BarChart3 className="text-blue" size={18} />
              <Activity className="text-green" size={11} style={{ position: 'absolute', bottom: -1, right: -1 }} />
            </div>
            <div>
              <div className="brand-title">
                <span>STOCKPULSE</span>
                <span className="tv-pro-badge">PRO</span>
              </div>
              <div className="brand-subtitle">TradingView Terminal &bull; NSE 831 &bull; {streamMode === 'direct' ? 'Direct WebSocket' : 'C++ Engine'}</div>
            </div>
          </div>

          {/* Connection Status Badges */}
          <div className="status-badges hide-on-tiny">
            <div className={`status-pill ${status.is_connected ? 'pill-connected' : 'pill-disconnected'}`}>
              <span className="pulsing-dot"></span>
              {status.is_connected ? 'UPSTOX LIVE' : 'AWAITING CONNECTION'}
            </div>

            <div className="metric-pill">
              {status.is_connected || (streamMode === 'backend' && wsConnected) ? (
                <Wifi size={13} className="text-green" />
              ) : (
                <WifiOff size={13} className="text-red" />
              )}
              <span>{streamMode === 'direct' ? 'Direct WS Feed' : wsConnected ? 'Backend WS' : 'Offline'}</span>
            </div>

            <div className="metric-pill hide-on-mobile">
              <Zap size={13} className="text-yellow" />
              <span><strong>{status.ticks_per_sec.toLocaleString()}</strong> ticks/s</span>
            </div>

            <div className="metric-pill hide-on-mobile">
              <Layers size={13} className="text-purple" />
              <span><strong>{displayedList.length}</strong> / {rawInstruments.length}</span>
            </div>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className="header-actions">
          {/* Main Navigation: Watchlist vs Order Flow Signals */}
          {currentUser && (
            <div className="page-nav-toggle hide-on-tiny">
              <button
                className={`page-nav-btn ${activeTab === 'market' ? 'active' : ''}`}
                onClick={() => navigateToTab('market')}
                title="All 831 Instruments Watchlist"
              >
                <BarChart3 size={14} />
                <span>Watchlist</span>
              </button>
              <button
                className={`page-nav-btn nav-signals ${activeTab === 'signals' ? 'active' : ''}`}
                onClick={() => navigateToTab('signals')}
                title="Classified Upside vs Downside Market Depth Signals"
              >
                <TrendingUp size={14} />
                <span>Order Flow Signals</span>
              </button>
              <button
                className={`page-nav-btn nav-trade ${activeTab === 'trade' ? 'active' : ''}`}
                onClick={() => navigateToTab('trade')}
                title="Virtual Paper Trading with Dummy Money & Target Exits"
              >
                <Wallet size={14} />
                <span>Paper Trading</span>
                <span className="badge-demo-mode" style={{ fontSize: '9px', padding: '1px 5px' }}>₹10L Demo</span>
              </button>
              <button
                className={`page-nav-btn nav-login ${activeTab === 'account' ? 'active' : ''}`}
                onClick={() => navigateToTab('account')}
                title="Account Dashboard & Placed Orders"
              >
                <UserIcon size={14} />
                <span>Account</span>
              </button>
            </div>
          )}

          {/* View Mode Switcher (Card vs Table) */}
          {activeTab === 'market' && (
            <div className="view-mode-toggle">
              <button
                className={`mode-btn ${viewMode === 'card' ? 'active' : ''}`}
                onClick={() => setViewMode('card')}
                title="Mobile Card View"
              >
                <LayoutGrid size={15} />
                <span className="btn-label">Cards</span>
              </button>
              <button
                className={`mode-btn ${viewMode === 'table' ? 'active' : ''}`}
                onClick={() => setViewMode('table')}
                title="Continuous Table View"
              >
                <TableIcon size={15} />
                <span className="btn-label">Table</span>
              </button>
            </div>
          )}

          {/* Desktop Token Connector - Masked without showing raw key on UI */}
          {status.is_connected ? (
            <div className="key-status-indicator hide-on-mobile">
              <div className="key-active-badge">
                <span className="key-dot-green"></span>
                <span>Live Feed Active</span>
              </div>
              <button className="btn btn-danger btn-sm" onClick={handleDisconnectUpstox} title="Disconnect WebSocket">
                Disconnect
              </button>
            </div>
          ) : (
            <div className="token-connector hide-on-mobile">
              <div className="token-input-wrapper">
                <Key size={13} className="text-muted input-icon" />
                <input
                  type={showToken ? 'text' : 'password'}
                  placeholder="Access Token (Masked)"
                  value={tokenInput}
                  onChange={(e) => {
                    setTokenInput(e.target.value);
                    setTokenFeedback(null);
                  }}
                  className="header-token-input masked-input"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="toggle-visibility-btn"
                  onClick={() => setShowToken(!showToken)}
                  title={showToken ? 'Hide Token' : 'Show Token'}
                >
                  {showToken ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>

              <button
                className="btn btn-primary"
                disabled={isSubmittingToken || !tokenInput.trim()}
                onClick={() => handleConnectUpstox()}
              >
                {isSubmittingToken ? 'Connecting...' : hasSavedToken ? 'Reconnect' : 'Connect Live'}
              </button>
            </div>
          )}

          {/* User Profile Menu */}
          {currentUser && (
            <UserMenu
              user={currentUser}
              onLogout={handleLogout}
              onViewAccount={() => navigateToTab('account')}
              orderCount={
                userOrders.filter(
                  (o) => o.user_email?.toLowerCase() === currentUser?.email?.toLowerCase()
                ).length
              }
            />
          )}

          {/* Connection & Cloud Settings Button */}
          <button
            className="icon-btn"
            onClick={() => setSettingsModalOpen(true)}
            title="Connection & Cloud Settings"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', borderRadius: '6px', border: '1px solid #334155', background: '#1e293b', color: '#94a3b8', cursor: 'pointer' }}
          >
            <Settings size={15} />
          </button>

          {/* Mobile Menu Hamburger */}
          <button
            className="icon-btn mobile-menu-btn show-on-mobile"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {/* Mobile Collapsible Header Drawer - Masked Token without exposing keys */}
      {mobileMenuOpen && (
        <div className="mobile-drawer">
          <div className="mobile-drawer-section">
            <div className="drawer-label">User Account</div>
            {currentUser && (
              <div style={{ marginBottom: '14px' }}>
                <UserMenu
                  user={currentUser}
                  onLogout={() => {
                    handleLogout();
                    setMobileMenuOpen(false);
                  }}
                  onViewAccount={() => {
                    navigateToTab('account');
                    setMobileMenuOpen(false);
                  }}
                  orderCount={
                    userOrders.filter(
                      (o) => o.user_email?.toLowerCase() === currentUser?.email?.toLowerCase()
                    ).length
                  }
                />
              </div>
            )}

            <div className="drawer-label">Navigate Terminal</div>
            {currentUser && (
              <div className="page-nav-toggle full-width" style={{ marginBottom: '12px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                <button
                  className={`page-nav-btn ${activeTab === 'market' ? 'active' : ''}`}
                  style={{ flex: '1 1 45%', justifyContent: 'center' }}
                  onClick={() => {
                    navigateToTab('market');
                    setMobileMenuOpen(false);
                  }}
                >
                  <BarChart3 size={14} />
                  <span>Watchlist</span>
                </button>
                <button
                  className={`page-nav-btn nav-signals ${activeTab === 'signals' ? 'active' : ''}`}
                  style={{ flex: '1 1 45%', justifyContent: 'center' }}
                  onClick={() => {
                    navigateToTab('signals');
                    setMobileMenuOpen(false);
                  }}
                >
                  <TrendingUp size={14} />
                  <span>Signals</span>
                </button>
                <button
                  className={`page-nav-btn nav-trade ${activeTab === 'trade' ? 'active' : ''}`}
                  style={{ flex: '1 1 45%', justifyContent: 'center' }}
                  onClick={() => {
                    navigateToTab('trade');
                    setMobileMenuOpen(false);
                  }}
                >
                  <Wallet size={14} />
                  <span>Paper Trade</span>
                </button>
                <button
                  className={`page-nav-btn nav-login ${activeTab === 'account' ? 'active' : ''}`}
                  style={{ flex: '1 1 45%', justifyContent: 'center' }}
                  onClick={() => {
                    navigateToTab('account');
                    setMobileMenuOpen(false);
                  }}
                >
                  <UserIcon size={14} />
                  <span>Account</span>
                </button>
              </div>
            )}

            <div className="drawer-label">Upstox Access Key</div>
            <div className="token-input-wrapper">
              <Key size={14} className="text-muted input-icon" />
              <input
                type={showToken ? 'text' : 'password'}
                placeholder="Access Token (Masked)"
                value={tokenInput}
                onChange={(e) => {
                  setTokenInput(e.target.value);
                  setTokenFeedback(null);
                }}
                className="header-token-input full-width masked-input"
                autoComplete="off"
              />
              <button
                type="button"
                className="toggle-visibility-btn"
                onClick={() => setShowToken(!showToken)}
                title={showToken ? 'Hide Token' : 'Show Token'}
              >
                {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>

            <div className="drawer-buttons">
              {status.is_connected ? (
                <button
                  className="btn btn-danger full-width"
                  onClick={() => {
                    handleDisconnectUpstox();
                    setMobileMenuOpen(false);
                  }}
                >
                  Disconnect Upstox
                </button>
              ) : (
                <button
                  className="btn btn-primary full-width"
                  disabled={isSubmittingToken || !tokenInput.trim()}
                  onClick={() => {
                    handleConnectUpstox();
                    setMobileMenuOpen(false);
                  }}
                >
                  {isSubmittingToken ? 'Connecting...' : 'Connect Live Feed'}
                </button>
              )}
            </div>

            <div className="auto-connect-hint">
              <Sparkles size={13} className="text-cyan" />
              <span>Token is saved locally. Auto-connects on page load!</span>
            </div>
          </div>
        </div>
      )}

      {/* LOGGED IN: SHOW ALL CONTENT */}
      {/* Auto-Connect Status Notification Banner */}
          {!status.is_connected && (
            <div className="alert-strip">
              <div className="flex-center gap-2">
                <AlertCircle size={15} className="text-yellow shrink-0" />
                <span>
                  {hasSavedToken
                    ? '⚡ Zero-Click Auto-Connect: Attempting background connection with saved token...'
                    : 'Upstox Disconnected: Enter your access key in settings to stream live ticks.'}
                </span>
              </div>
              {tokenFeedback && (
                <span className={`feedback-tag feedback-${tokenFeedback.type}`}>
                  {tokenFeedback.text}
                </span>
              )}
            </div>
          )}

          {/* Page Content: High-Performance Tab Panes with Instant 0ms Switching */}
          {/* 1. Market Watchlist Pane */}
          <div
            className="tab-pane-container"
            style={{
              display: activeTab === 'market' ? 'flex' : 'none',
              flexDirection: 'column',
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
            }}
          >
          {/* Responsive KPI Strip (Swipeable on Mobile) */}
          <section className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-label">Market Feed</div>
          <div className="kpi-value text-cyan">{streamMode === 'direct' ? 'Direct Upstox' : 'C++ Engine'}</div>
          <div className="kpi-sub">{status.total_ticks.toLocaleString()} Live Ticks</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Market Breadth</div>
          <div className="kpi-value flex-gap">
            <span className="text-green">▲ {stats.gainers}</span>
            <span className="text-muted">/</span>
            <span className="text-red">▼ {stats.losers}</span>
          </div>
          <div className="kpi-sub">Advance / Decline</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Top Gainer</div>
          <div className="kpi-value text-green">
            {stats.topGainer ? `${stats.topGainer.symbol} +${stats.topGainer.change_pct.toFixed(2)}%` : '--'}
          </div>
          <div className="kpi-sub">
            {stats.topGainer ? `₹${formatINR(stats.topGainer.ltp)}` : 'Awaiting trade'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Top Loser</div>
          <div className="kpi-value text-red">
            {stats.topLoser ? `${stats.topLoser.symbol} ${stats.topLoser.change_pct.toFixed(2)}%` : '--'}
          </div>
          <div className="kpi-sub">
            {stats.topLoser ? `₹${formatINR(stats.topLoser.ltp)}` : 'Awaiting trade'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Volume</div>
          <div className="kpi-value text-yellow">{formatVolume(stats.totalVol)}</div>
          <div className="kpi-sub">{stats.activeTicks} Active Ticks</div>
        </div>
      </section>

      {/* Controls Bar: Search & Category Chips */}
      <section className="controls-bar">
        <div className="search-box">
          <Search size={15} className="text-muted shrink-0" />
          <input
            type="text"
            placeholder="Search 831 instruments (e.g. RELIANCE, HDFCBANK)..."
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
            All ({snapshotList.length})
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
            Active ({stats.activeTicks})
          </button>
        </div>
      </section>

      {/* Main Content: Mobile Card View OR Continuous Table View */}
      <main
        className="content-container"
        onScroll={(e) => {
          const target = e.currentTarget;
          if (target.scrollTop + target.clientHeight >= target.scrollHeight - 350) {
            if (renderLimit < displayedList.length) {
              setRenderLimit((prev) => Math.min(prev + 50, displayedList.length));
            }
          }
        }}
      >
        {viewMode === 'card' ? (
          /* ==========================================
             MOBILE CARD / WATCHLIST VIEW
             ========================================== */
          <div className="cards-grid">
            {visibleList.length === 0 ? (
              <div className="empty-state">No instruments matching &quot;{searchQuery}&quot;</div>
            ) : (
              visibleList.map((item) => {
                const flash = flashMap.get(item.instrument_key) || '';
                const isPositive = item.change > 0;
                const isNegative = item.change < 0;
                const changeClass = isPositive ? 'text-green' : isNegative ? 'text-red' : 'text-neutral';
                const isExpanded = expandedCardKey === item.instrument_key;

                return (
                  <div
                    key={item.instrument_key}
                    className={`mobile-card ${isExpanded ? 'card-expanded' : ''}`}
                    onClick={() => setExpandedCardKey(isExpanded ? null : item.instrument_key)}
                  >
                    {/* Main Row: Symbol & Price */}
                    <div className="card-main-row">
                      <div className="card-left">
                        <div className="card-symbol-wrapper">
                          <span className="card-symbol">{item.symbol}</span>
                          <span className="badge-nse">NSE</span>
                        </div>
                        <div className="card-key">{item.instrument_key.split('|')[1] || item.instrument_key}</div>
                      </div>

                      <div className="card-right">
                        <div className={`card-ltp ${flash}`}>
                          <strong>{item.ltp > 0 ? `₹${formatINR(item.ltp)}` : '-'}</strong>
                        </div>
                        <div className="card-change-row">
                          <span className={`card-change ${changeClass}`}>
                            {item.ltp > 0 ? (isPositive ? `+${formatINR(item.change)}` : formatINR(item.change)) : '-'}
                          </span>
                          <span className={`badge-pct ${isPositive ? 'badge-pct-green' : isNegative ? 'badge-pct-red' : 'badge-pct-neutral'}`}>
                            {item.ltp > 0 ? (isPositive ? `+${item.change_pct.toFixed(2)}%` : `${item.change_pct.toFixed(2)}%`) : '-'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Accordion Detail Drawer on Tap with Market Depth */}
                    {isExpanded && (
                      <div className="card-detail-drawer" onClick={(e) => e.stopPropagation()}>
                        <div className="drawer-grid">
                          <div className="detail-item">
                            <span className="detail-lbl">Open</span>
                            <span className="detail-val">₹{formatINR(item.open)}</span>
                          </div>
                          <div className="detail-item">
                            <span className="detail-lbl">High</span>
                            <span className="detail-val text-green-dim">₹{formatINR(item.high)}</span>
                          </div>
                          <div className="detail-item">
                            <span className="detail-lbl">Low</span>
                            <span className="detail-val text-red-dim">₹{formatINR(item.low)}</span>
                          </div>
                          <div className="detail-item">
                            <span className="detail-lbl">Close</span>
                            <span className="detail-val">₹{formatINR(item.prev_close || item.close)}</span>
                          </div>
                          <div className="detail-item">
                            <span className="detail-lbl">Volume</span>
                            <span className="detail-val font-mono">{formatVolume(item.volume)}</span>
                          </div>
                          <div className="detail-item">
                            <span className="detail-lbl">Best Bid / Ask</span>
                            <span className="detail-val font-mono text-xs">
                              {item.bid_price > 0 || item.ask_price > 0 ? (
                                <>
                                  <span className="text-green">₹{formatINR(item.bid_price)}</span>
                                  <span className="text-muted"> / </span>
                                  <span className="text-red">₹{formatINR(item.ask_price)}</span>
                                </>
                              ) : (
                                '-'
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Market Depth Preview & Order Book Button */}
                        <div className="card-depth-preview">
                          <div className="depth-split">
                            <span className="text-green font-mono">
                              Bid: {item.bid_price > 0 ? `₹${formatINR(item.bid_price)} (${formatVolume(item.bid_qty)})` : '-'}
                            </span>
                            <span className="text-red font-mono">
                              Ask: {item.ask_price > 0 ? `₹${formatINR(item.ask_price)} (${formatVolume(item.ask_qty)})` : '-'}
                            </span>
                          </div>

                          {(item.total_buy_qty > 0 || item.total_sell_qty > 0) && (
                            <div className="tbq-tsq-bar-container">
                              <div className="tbq-tsq-labels">
                                <span className="text-green">Buy: {formatVolume(item.total_buy_qty)}</span>
                                <span className="text-red">Sell: {formatVolume(item.total_sell_qty)}</span>
                              </div>
                              <div className="depth-ratio-bar">
                                <div
                                  className="depth-ratio-buy"
                                  style={{
                                    width: `${
                                      item.total_buy_qty + item.total_sell_qty > 0
                                        ? (item.total_buy_qty / (item.total_buy_qty + item.total_sell_qty)) * 100
                                        : 50
                                    }%`,
                                  }}
                                />
                                <div
                                  className="depth-ratio-sell"
                                  style={{
                                    width: `${
                                      item.total_buy_qty + item.total_sell_qty > 0
                                        ? (item.total_sell_qty / (item.total_buy_qty + item.total_sell_qty)) * 100
                                        : 50
                                    }%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex-center gap-2" style={{ marginTop: '6px' }}>
                            <button
                              className="btn-open-depth-modal"
                              style={{ flex: 1, background: 'linear-gradient(135deg, rgba(0, 210, 255, 0.2), rgba(0, 112, 243, 0.25))', borderColor: 'rgba(0, 210, 255, 0.4)', color: '#00d2ff' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setTradePrefillKey(item.instrument_key);
                                setActiveTab('trade');
                              }}
                              title="Trade with Dummy Money"
                            >
                              <Wallet size={12} />
                              <span>Trade (Virtual)</span>
                            </button>
                            <button
                              className="btn-open-depth-modal"
                              style={{ flex: 1 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDepthKey(item.instrument_key);
                              }}
                            >
                              📊 15-Lvl Depth
                            </button>
                          </div>
                        </div>

                        <div className="drawer-footer">
                          <span className="text-muted text-xs">Key: {item.instrument_key}</span>
                          <span className="text-muted text-xs font-mono">Updated: {formatTime(item.last_trade_time)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {displayedList.length > visibleList.length && (
              <div style={{ textAlign: 'center', padding: '16px 12px' }}>
                <button
                  type="button"
                  className="btn btn-outline-cyan btn-sm full-width"
                  onClick={() => setRenderLimit((prev) => Math.min(prev + 50, displayedList.length))}
                >
                  Showing {visibleList.length} of {displayedList.length} instruments &bull; Load 50 More
                </button>
              </div>
            )}
          </div>
        ) : (
          /* ==========================================
             CONTINUOUS TABLE VIEW (All 831 Columns)
             ========================================== */
          <div className="table-wrapper">
            <table className="market-table">
              <thead>
                <tr>
                  <th onClick={() => handleSort('symbol')} className="sortable">
                    <div className="th-content">
                      Symbol {sortField === 'symbol' && (sortDirection === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                    </div>
                  </th>
                  <th>Instrument Key</th>
                  <th onClick={() => handleSort('ltp')} className="sortable text-right">
                    <div className="th-content justify-end">
                      LTP (₹) {sortField === 'ltp' && (sortDirection === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                    </div>
                  </th>
                  <th onClick={() => handleSort('change')} className="sortable text-right">
                    <div className="th-content justify-end">
                      Change (₹) {sortField === 'change' && (sortDirection === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                    </div>
                  </th>
                  <th onClick={() => handleSort('change_pct')} className="sortable text-right">
                    <div className="th-content justify-end">
                      % Change {sortField === 'change_pct' && (sortDirection === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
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
                      Volume {sortField === 'volume' && (sortDirection === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                    </div>
                  </th>
                  <th className="text-right">Market Depth (Bid / Ask)</th>
                  <th onClick={() => handleSort('last_trade_time')} className="sortable text-center">
                    <div className="th-content justify-center">Last Update</div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleList.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="empty-state">No instruments matching &quot;{searchQuery}&quot;</td>
                  </tr>
                ) : (
                  visibleList.map((item) => {
                    const flash = flashMap.get(item.instrument_key) || '';
                    const isPositive = item.change > 0;
                    const isNegative = item.change < 0;
                    const changeClass = isPositive ? 'text-green' : isNegative ? 'text-red' : 'text-neutral';

                    return (
                      <tr key={item.instrument_key} className="table-row">
                        <td className="cell-symbol">
                          <span className="symbol-name">{item.symbol}</span>
                          <span className="badge-nse">NSE</span>
                        </td>
                        <td className="cell-key">
                          <code>{item.instrument_key}</code>
                        </td>
                        <td className={`cell-number cell-ltp ${flash}`}>
                          <strong>{item.ltp > 0 ? `₹${formatINR(item.ltp)}` : '-'}</strong>
                        </td>
                        <td className={`cell-number ${changeClass}`}>
                          {item.ltp > 0 ? (isPositive ? `+${formatINR(item.change)}` : formatINR(item.change)) : '-'}
                        </td>
                        <td className="cell-number">
                          {item.ltp > 0 ? (
                            <span className={`badge-pct ${isPositive ? 'badge-pct-green' : isNegative ? 'badge-pct-red' : 'badge-pct-neutral'}`}>
                              {isPositive ? `+${item.change_pct.toFixed(2)}%` : `${item.change_pct.toFixed(2)}%`}
                            </span>
                          ) : (
                            <span className="badge-pct badge-pct-neutral">-</span>
                          )}
                        </td>
                        <td className="cell-number text-muted">{item.open > 0 ? `₹${formatINR(item.open)}` : '-'}</td>
                        <td className="cell-number text-green-dim">{item.high > 0 ? `₹${formatINR(item.high)}` : '-'}</td>
                        <td className="cell-number text-red-dim">{item.low > 0 ? `₹${formatINR(item.low)}` : '-'}</td>
                        <td className="cell-number text-muted">
                          {item.prev_close > 0 ? `₹${formatINR(item.prev_close)}` : item.close > 0 ? `₹${formatINR(item.close)}` : '-'}
                        </td>
                        <td className="cell-number font-mono">{formatVolume(item.volume)}</td>
                        <td className="cell-number cell-depth">
                          <div className="depth-cell-preview">
                            <div className="depth-best-row">
                              {item.bid_price > 0 || item.ask_price > 0 ? (
                                <>
                                  <span className="text-green-dim font-mono">
                                    ₹{formatINR(item.bid_price)}
                                    {item.bid_qty > 0 ? ` (${formatVolume(item.bid_qty)})` : ''}
                                  </span>
                                  <span className="text-muted"> / </span>
                                  <span className="text-red-dim font-mono">
                                    ₹{formatINR(item.ask_price)}
                                    {item.ask_qty > 0 ? ` (${formatVolume(item.ask_qty)})` : ''}
                                  </span>
                                </>
                              ) : (
                                <span className="text-muted">-</span>
                              )}
                            </div>
                            <button
                              className="btn-depth-badge"
                              style={{ borderColor: 'rgba(0, 210, 255, 0.4)', color: '#00d2ff', marginRight: '4px' }}
                              onClick={() => {
                                setTradePrefillKey(item.instrument_key);
                                navigateToTab('trade');
                              }}
                              title="Trade with Dummy Money"
                            >
                              Trade ⚡
                            </button>
                            <button
                              className="btn-depth-badge"
                              onClick={() => setSelectedDepthKey(item.instrument_key)}
                              title="Open 15-Level Depth Order Book"
                            >
                              15-Lvl Depth 📊
                            </button>
                          </div>
                        </td>
                        <td className="cell-center text-muted font-mono text-xs">
                          {item.last_trade_time > 0 ? formatTime(item.last_trade_time) : '--:--:--'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            {displayedList.length > visibleList.length && (
              <div style={{ textAlign: 'center', padding: '16px 12px' }}>
                <button
                  type="button"
                  className="btn btn-outline-cyan btn-sm full-width"
                  onClick={() => setRenderLimit((prev) => Math.min(prev + 50, displayedList.length))}
                >
                  Showing {visibleList.length} of {displayedList.length} instruments &bull; Load 50 More
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>

    {/* 2. Quant Order Book Signals & Scanner Terminal */}
    {visitedTabs.has('signals') && (
      <div
        className="tab-pane-container"
        style={{
          display: activeTab === 'signals' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <QuantSignalsTab
          apiBase={endpoints.apiBase}
          wsUrl={endpoints.wsUrl}
          snapshots={snapshots}
          onTradeStock={(key) => {
            setTradePrefillKey(key);
            setActiveTab('trade');
          }}
          formatINR={formatINR}
          formatVolume={formatVolume}
        />
      </div>
    )}

    {/* 3. Paper Trading Pane (Persistent in DOM once visited for instant tab switching) */}
    {visitedTabs.has('trade') && (
      <div
        className="tab-pane-container"
        style={{
          display: activeTab === 'trade' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <PaperTradingPage
          snapshots={snapshots}
          account={paperAccount}
          onUpdateAccount={setPaperAccount}
          formatINR={formatINR}
          formatVolume={formatVolume}
          initialStockKey={tradePrefillKey}
          currentUser={currentUser}
          globalOrders={userOrders}
          apiBase={endpoints.apiBase}
        />
      </div>
    )}

    {/* 4. Account Profile Pane (Persistent in DOM once visited for instant tab switching) */}
    {visitedTabs.has('account') && (
      <div
        className="tab-pane-container"
        style={{
          display: activeTab === 'account' ? 'flex' : 'none',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <AccountPage
          user={currentUser}
          account={paperAccount}
          globalOrders={userOrders}
          onLogout={handleLogout}
          onGoToTrade={() => navigateToTab('trade')}
          formatINR={formatINR}
        />
      </div>
    )}

      {/* TradingView Mobile Bottom Navigation Dock */}
      {currentUser && (
        <nav className="tv-mobile-bottom-dock" aria-label="Mobile Navigation">
          <button
            type="button"
            className={`tv-dock-btn ${activeTab === 'market' ? 'active' : ''}`}
            onClick={() => navigateToTab('market')}
          >
            <div className="tv-dock-icon-wrapper">
              <BarChart3 size={20} />
            </div>
            <span className="tv-dock-label">Watchlist</span>
            {activeTab === 'market' && <span className="tv-dock-indicator" />}
          </button>
          <button
            type="button"
            className={`tv-dock-btn ${activeTab === 'signals' ? 'active' : ''}`}
            onClick={() => navigateToTab('signals')}
          >
            <div className="tv-dock-icon-wrapper">
              <TrendingUp size={20} />
            </div>
            <span className="tv-dock-label">Signals</span>
            {activeTab === 'signals' && <span className="tv-dock-indicator" />}
          </button>
          <button
            type="button"
            className={`tv-dock-btn ${activeTab === 'trade' ? 'active' : ''}`}
            onClick={() => navigateToTab('trade')}
          >
            <div className="tv-dock-icon-wrapper">
              <Wallet size={20} />
            </div>
            <span className="tv-dock-label">Trade</span>
            {activeTab === 'trade' && <span className="tv-dock-indicator" />}
          </button>
          <button
            type="button"
            className={`tv-dock-btn ${activeTab === 'account' ? 'active' : ''}`}
            onClick={() => navigateToTab('account')}
          >
            <div className="tv-dock-icon-wrapper">
              <UserIcon size={20} />
              {userOrders.length > 0 && <span className="tv-dock-badge">{userOrders.length}</span>}
            </div>
            <span className="tv-dock-label">Account</span>
            {activeTab === 'account' && <span className="tv-dock-indicator" />}
          </button>
        </nav>
      )}

      {/* Terminal Footer */}
      <footer className="terminal-footer">
        <div className="text-muted text-xs">
          {!currentUser ? (
            <>
              StockPulse Real-Time Terminal &bull; Sign in with Google Gmail to unlock live continuous 831 NSE feed
            </>
          ) : activeTab === 'market' ? (
            <>
              Showing <strong>{displayedList.length}</strong> instruments &bull; Zero-Click Auto-Connect
            </>
          ) : activeTab === 'signals' ? (
            <>
              Order Flow Predictor &bull; Real-Time Market Depth &amp; Big Order Wall Analysis
            </>
          ) : activeTab === 'trade' ? (
            <>
              Virtual Paper Trading Terminal &bull; Simulated Orders &amp; Automated Target Exits (₹10L Demo)
            </>
          ) : (
            <>
              Account &amp; Real-Time Multi-User Orders Dashboard &bull; Google Verified Login
            </>
          )}
        </div>
        <div className="flex-center gap-2 text-xs text-muted">
          <span>{streamMode === 'direct' ? 'Direct Upstox WebSocket (Browser)' : 'Continuous Cloud Engine'}</span>
          <span>&bull; {isMobile ? 'Mobile' : 'Desktop'}</span>
        </div>
      </footer>

      {/* Cloud & Stream Settings Modal */}
      {settingsModalOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px' }}>
            <div className="modal-header">
              <h3>⚙️ Cloud Backend &amp; 24/7 Fetching Settings</h3>
              <button className="btn-close" onClick={() => setSettingsModalOpen(false)}>&times;</button>
            </div>
            <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px', color: '#cbd5e1' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: 600, color: '#f8fafc' }}>
                  Streaming Mode:
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSettingsModeSelection('backend')}
                    style={{
                      flex: 1,
                      padding: '10px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      textAlign: 'left',
                      border: settingsModeSelection === 'backend' ? '1px solid #3b82f6' : '1px solid #334155',
                      background: settingsModeSelection === 'backend' ? '#1e3a8a' : '#1e293b',
                      color: settingsModeSelection === 'backend' ? '#60a5fa' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>☁️ 24/7 Cloud Engine</div>
                    <div style={{ fontSize: '10px', opacity: 0.8, marginTop: '2px' }}>Fetches 24/7 when browser is closed</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsModeSelection('direct')}
                    style={{
                      flex: 1,
                      padding: '10px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      textAlign: 'left',
                      border: settingsModeSelection === 'direct' ? '1px solid #3b82f6' : '1px solid #334155',
                      background: settingsModeSelection === 'direct' ? '#1e3a8a' : '#1e293b',
                      color: settingsModeSelection === 'direct' ? '#60a5fa' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>🌐 Browser Direct Feed</div>
                    <div style={{ fontSize: '10px', opacity: 0.8, marginTop: '2px' }}>Runs only while browser tab open</div>
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: 600, color: '#f8fafc' }}>
                  Backend API Server URL:
                </label>
                <input
                  type="text"
                  placeholder="e.g. https://your-backend.onrender.com or http://127.0.0.1:8000"
                  value={settingsUrlInput}
                  onChange={(e) => setSettingsUrlInput(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    background: '#0f172a',
                    border: '1px solid #334155',
                    color: '#f8fafc',
                    fontSize: '13px',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                <p style={{ margin: '6px 0 0', fontSize: '11px', color: '#64748b', lineHeight: 1.4 }}>
                  Enter your cloud backend URL (Render, Railway, Cloudflare tunnel, or VPS). Leave empty to use default.
                </p>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSettingsModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const cleanUrl = settingsUrlInput.trim();
                    if (cleanUrl) {
                      localStorage.setItem('backend_url', cleanUrl);
                    } else {
                      localStorage.removeItem('backend_url');
                    }
                    localStorage.setItem('stream_mode', settingsModeSelection);
                    setStreamMode(settingsModeSelection);
                    setSettingsModalOpen(false);
                    window.location.reload();
                  }}
                >
                  Save &amp; Reconnect
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 15-Level Market Depth Order Book Modal */}
      {selectedDepthSnap && (
        <div className="modal-backdrop" onClick={() => setSelectedDepthKey(null)}>
          <div className="depth-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="depth-modal-header">
              <div className="depth-stock-info">
                <span className="depth-stock-symbol">{selectedDepthSnap.symbol}</span>
                <span className="badge-nse">NSE</span>
                <span
                  className={`depth-stock-ltp ${
                    selectedDepthSnap.price_direction > 0
                      ? 'text-green'
                      : selectedDepthSnap.price_direction < 0
                      ? 'text-red'
                      : ''
                  }`}
                >
                  {selectedDepthSnap.ltp > 0 ? `₹${formatINR(selectedDepthSnap.ltp)}` : '-'}
                </span>
                <span className={`depth-stock-change ${selectedDepthSnap.change >= 0 ? 'text-green' : 'text-red'}`}>
                  {selectedDepthSnap.change >= 0 ? `+${formatINR(selectedDepthSnap.change)}` : formatINR(selectedDepthSnap.change)}
                  {` (${selectedDepthSnap.change >= 0 ? '+' : ''}${selectedDepthSnap.change_pct.toFixed(2)}%)`}
                </span>
              </div>
              <button className="btn-close" onClick={() => setSelectedDepthKey(null)}>
                ×
              </button>
            </div>

            <div className="depth-modal-controls">
              <div className="flex-center gap-2">
                <span className="text-xs text-muted">Order Book Depth:</span>
                <span className="badge-status online" style={{ padding: '2px 6px', fontSize: '10px' }}>
                  Live Order Book
                </span>
              </div>
              <div className="depth-levels-selector">
                {[5, 10, 15].map((lvl) => (
                  <button
                    key={lvl}
                    className={`depth-toggle-pill ${depthLevelsCount === lvl ? 'active' : ''}`}
                    onClick={() => setDepthLevelsCount(lvl)}
                  >
                    {lvl} Levels
                  </button>
                ))}
              </div>
            </div>

            <div className="depth-metrics-bar">
              <span>Low: ₹{formatINR(selectedDepthSnap.low)}</span>
              <span>High: ₹{formatINR(selectedDepthSnap.high)}</span>
              <span>Open: ₹{formatINR(selectedDepthSnap.open)}</span>
              <span>Prev Close: ₹{formatINR(selectedDepthSnap.prev_close)}</span>
              <span>Volume: {formatVolume(selectedDepthSnap.volume)}</span>
            </div>

            {/* Side-by-Side Market Depth Tables (Up to 15 Levels) */}
            {(() => {
              const quotes = selectedDepthSnap.depth || [];
              const targetLevels = depthLevelsCount;
              const maxQty = Math.max(
                ...quotes.map((q) => Math.max(q.bid_qty || 0, q.ask_qty || 0)),
                1
              );
              const spread =
                selectedDepthSnap.ask_price > 0 && selectedDepthSnap.bid_price > 0
                  ? selectedDepthSnap.ask_price - selectedDepthSnap.bid_price
                  : 0;
              const spreadPct =
                selectedDepthSnap.ltp > 0 && spread > 0
                  ? (spread / selectedDepthSnap.ltp) * 100
                  : 0;

              const tbq =
                selectedDepthSnap.total_buy_qty > 0
                  ? selectedDepthSnap.total_buy_qty
                  : quotes.reduce((acc, q) => acc + (q.bid_qty || 0), 0);
              const tsq =
                selectedDepthSnap.total_sell_qty > 0
                  ? selectedDepthSnap.total_sell_qty
                  : quotes.reduce((acc, q) => acc + (q.ask_qty || 0), 0);
              const totalQ = tbq + tsq;
              const buyRatio = totalQ > 0 ? ((tbq / totalQ) * 100).toFixed(1) : '50.0';
              const sellRatio = totalQ > 0 ? ((tsq / totalQ) * 100).toFixed(1) : '50.0';

              // Pad quotes array to targetLevels so rows don't collapse when less levels exist
              const paddedQuotes = [...quotes];
              while (paddedQuotes.length < targetLevels) {
                paddedQuotes.push({ bid_price: 0, bid_qty: 0, ask_price: 0, ask_qty: 0 });
              }

              return (
                <>
                  <div className="depth-tables-container">
                    {/* BIDS / BUY ORDERS */}
                    <div className="depth-column buy-column">
                      <div className="depth-table-header buy-header">
                        <span>BUY ORDERS (BIDS)</span>
                        <span>{quotes.filter((q) => q.bid_qty > 0).length || 0} Levels</span>
                      </div>
                      <div className="depth-table-subhead">
                        <span>#</span>
                        <span>BID PRICE (₹)</span>
                        <span className="text-right">QUANTITY</span>
                      </div>
                      <div className="depth-table-body">
                        {paddedQuotes.slice(0, targetLevels).map((q, idx) => {
                          const barWidth = q.bid_qty > 0 ? (q.bid_qty / maxQty) * 100 : 0;
                          return (
                            <div key={`bid-${idx}`} className="depth-row">
                              <div className="depth-bg-bar buy-bar" style={{ width: `${barWidth}%` }} />
                              <span className="depth-level-idx">{idx + 1}</span>
                              <span className="text-green font-mono">
                                {q.bid_price > 0 ? `₹${formatINR(q.bid_price)}` : '-'}
                              </span>
                              <span className="text-right font-mono">
                                {q.bid_qty > 0 ? formatVolume(q.bid_qty) : '-'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* ASKS / SELL ORDERS */}
                    <div className="depth-column sell-column">
                      <div className="depth-table-header sell-header">
                        <span>SELL ORDERS (ASKS)</span>
                        <span>{quotes.filter((q) => q.ask_qty > 0).length || 0} Levels</span>
                      </div>
                      <div className="depth-table-subhead">
                        <span>#</span>
                        <span>ASK PRICE (₹)</span>
                        <span className="text-right">QUANTITY</span>
                      </div>
                      <div className="depth-table-body">
                        {paddedQuotes.slice(0, targetLevels).map((q, idx) => {
                          const barWidth = q.ask_qty > 0 ? (q.ask_qty / maxQty) * 100 : 0;
                          return (
                            <div key={`ask-${idx}`} className="depth-row">
                              <div className="depth-bg-bar sell-bar" style={{ width: `${barWidth}%` }} />
                              <span className="depth-level-idx">{idx + 1}</span>
                              <span className="text-red font-mono">
                                {q.ask_price > 0 ? `₹${formatINR(q.ask_price)}` : '-'}
                              </span>
                              <span className="text-right font-mono">
                                {q.ask_qty > 0 ? formatVolume(q.ask_qty) : '-'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Order Book Footer & Pressure Bar */}
                  <div className="depth-table-footer">
                    <div className="depth-spread-row">
                      <span>
                        Spread: <strong className="text-white">₹{spread.toFixed(2)}</strong> ({spreadPct.toFixed(2)}%)
                      </span>
                      <span>
                        Key: <code>{selectedDepthSnap.instrument_key}</code>
                      </span>
                    </div>

                    <div className="tbq-tsq-bar-container">
                      <div className="tbq-tsq-labels">
                        <span className="text-green">Total Buy: {formatVolume(tbq)} ({buyRatio}%)</span>
                        <span className="text-red">Total Sell: {formatVolume(tsq)} ({sellRatio}%)</span>
                      </div>
                      <div className="depth-ratio-bar">
                        <div className="depth-ratio-buy" style={{ width: `${buyRatio}%` }} />
                        <div className="depth-ratio-sell" style={{ width: `${sellRatio}%` }} />
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Real-Time Order Placed Toast Alert */}
      {orderToast && (
        <div className="order-live-toast">
          <div className="toast-icon-pulse">
            <Zap size={16} />
          </div>
          <div className="toast-body">
            <div className="toast-header-row">
              <strong className="toast-title">{orderToast.title}</strong>
              <span className="toast-time">Just now</span>
            </div>
            <p className="toast-subtitle">{orderToast.subtitle}</p>
          </div>
          <button
            type="button"
            className="toast-close-btn"
            onClick={() => setOrderToast(null)}
            aria-label="Dismiss Alert"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
};

export default App;
