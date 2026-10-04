import { FeedResponse } from './marketDataProto';
import type { MarketSnapshot, StreamerStatus, DepthQuote } from '../types/market';
import rawInstruments from '../data/instruments.json';

const CHUNK_SIZE = 100;

export interface UpstoxFeedListener {
  (updates: MarketSnapshot[]): void;
}

export interface UpstoxStatusListener {
  (status: StreamerStatus): void;
}

export class UpstoxDirectStreamer {
  private ws: WebSocket | null = null;
  private token: string = '';
  public isConnected: boolean = false;
  public connectionError: string = '';
  private reconnectTimer: any = null;
  private reconnectAttempts: number = 0;
  private manualDisconnect: boolean = false;
  
  private feedListeners: Set<UpstoxFeedListener> = new Set();
  private statusListeners: Set<UpstoxStatusListener> = new Set();

  private totalTicks: number = 0;
  private ticksPerSec: number = 0;
  private ticksInCurrentSec: number = 0;
  private lastSecTimestamp: number = Date.now();
  private statsInterval: any = null;

  private buffer: Map<string, MarketSnapshot> = new Map();
  private flushTimer: any = null;
  private instrumentsMap: Map<string, { symbol: string; name: string; exchange: string }> = new Map();
  private prevSnapshots: Map<
    string,
    {
      ltp: number;
      prev_close: number;
      count: number;
      bid_price: number;
      ask_price: number;
      bid_qty: number;
      ask_qty: number;
      total_buy_qty: number;
      total_sell_qty: number;
      depth?: DepthQuote[];
    }
  > = new Map();

  constructor() {
    // Populate instrument metadata lookup
    for (const item of rawInstruments) {
      this.instrumentsMap.set(item.instrument_key, item);
      this.prevSnapshots.set(item.instrument_key, {
        ltp: 0,
        prev_close: 0,
        count: 0,
        bid_price: 0,
        ask_price: 0,
        bid_qty: 0,
        ask_qty: 0,
        total_buy_qty: 0,
        total_sell_qty: 0,
        depth: [],
      });
    }
  }

  public subscribeFeed(listener: UpstoxFeedListener) {
    this.feedListeners.add(listener);
    return () => {
      this.feedListeners.delete(listener);
    };
  }

  public subscribeStatus(listener: UpstoxStatusListener) {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public getStatus(): StreamerStatus {
    return {
      is_connected: this.isConnected,
      has_token: !!this.token,
      total_instruments: this.instrumentsMap.size,
      ticks_per_sec: this.ticksPerSec,
      total_ticks: this.totalTicks,
      error: this.connectionError || undefined,
    };
  }

  private notifyStatus() {
    const s = this.getStatus();
    this.statusListeners.forEach((l) => l(s));
  }

  public static sanitizeToken(raw: string): string {
    let t = (raw || '').trim().replace(/^['"]+|['"]+$/g, '');
    if (t.toLowerCase().startsWith('bearer ')) {
      t = t.substring(7).trim();
    }
    return t;
  }

  public async connect(rawToken: string, mode: string = 'full'): Promise<{ status: 'success' | 'error'; message: string }> {
    const token = UpstoxDirectStreamer.sanitizeToken(rawToken);
    if (!token) {
      this.connectionError = 'Access Token is empty. Please configure your Access Token.';
      this.notifyStatus();
      return { status: 'error', message: this.connectionError };
    }

    if (!token.startsWith('eyJ') && token.length < 100) {
      this.connectionError =
        "The entered key looks like an API Key/Secret, NOT an OAuth Access Token. " +
        "Live data stream requires a daily OAuth token (starting with 'eyJ...').";
      this.notifyStatus();
      return { status: 'error', message: this.connectionError };
    }

    this.disconnect();
    this.manualDisconnect = false;
    this.token = token;
    this.connectionError = '';
    this.notifyStatus();

    try {
      // Step 1: Authorize feed endpoint directly with Upstox API
      const authUrl = 'https://api.upstox.com/v3/feed/market-data-feed/authorize';
      let res = await fetch(authUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });

      if (res.status === 401) {
        // Try v2 fallback
        try {
          res = await fetch('https://api.upstox.com/v2/feed/market-data-feed/authorize', {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          });
        } catch {
          // ignore v2 error
        }
      }

      if (res.status === 401) {
        let detail = 'Invalid or expired token';
        try {
          const errJson = await res.json();
          if (errJson?.errors?.length) {
            detail = errJson.errors.map((e: any) => e.message).filter(Boolean).join(' - ');
          }
        } catch {
          // ignore parse error
        }
        this.connectionError = `401 Unauthorized: ${detail}. Please verify your access token in Developer Portal.`;
        this.notifyStatus();
        return { status: 'error', message: this.connectionError };
      }

      if (!res.ok) {
        const txt = await res.text();
        this.connectionError = `API Error (${res.status}): ${txt}`;
        this.notifyStatus();
        return { status: 'error', message: this.connectionError };
      }

      const resData = await res.json();
      const redirectUri = resData?.data?.authorizedRedirectUri;
      if (!redirectUri) {
        this.connectionError = 'Server response did not contain authorizedRedirectUri.';
        this.notifyStatus();
        return { status: 'error', message: this.connectionError };
      }

      // Step 2: Open WebSocket to authorized redirect URI
      const ws = new WebSocket(redirectUri);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      this.startStatsTimer();

      ws.onopen = () => {
        this.isConnected = true;
        this.connectionError = '';
        this.reconnectAttempts = 0;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.notifyStatus();

        // Subscribe to all 831 instruments in batches of 100 with 'full' mode (limit is 2,000 instruments)
        const allKeys = Array.from(this.instrumentsMap.keys());
        for (let i = 0; i < allKeys.length; i += CHUNK_SIZE) {
          const chunk = allKeys.slice(i, i + CHUNK_SIZE);
          const subPayload = {
            guid: `direct-${Date.now()}-${i}`,
            method: 'sub',
            data: {
              instrumentKeys: chunk,
              mode: mode.toLowerCase(),
            },
          };

          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            const bin = new TextEncoder().encode(JSON.stringify(subPayload));
            this.ws.send(bin);
          }
        }
      };

      ws.onmessage = async (event: MessageEvent) => {
        try {
          let buffer: Uint8Array;
          if (event.data instanceof ArrayBuffer) {
            buffer = new Uint8Array(event.data);
          } else if (event.data instanceof Blob) {
            const ab = await event.data.arrayBuffer();
            buffer = new Uint8Array(ab);
          } else {
            return;
          }

          const decoded = FeedResponse.decode(buffer);
          const data = FeedResponse.toObject(decoded, { longs: Number, defaults: true });
          this.handleFeedResponse(data);
        } catch (err) {
          console.warn('Error decoding Protobuf frame:', err);
        }
      };

      ws.onerror = (err) => {
        console.error('Direct WebSocket error:', err);
        this.connectionError = 'WebSocket connection error with live feed server.';
        this.notifyStatus();
      };

      ws.onclose = () => {
        this.isConnected = false;
        this.notifyStatus();

        if (!this.manualDisconnect && this.token) {
          const delay = Math.min(30000, 2000 * Math.pow(1.5, this.reconnectAttempts));
          this.reconnectAttempts++;
          console.log(`[Streamer] Connection dropped. Auto-reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${this.reconnectAttempts})...`);
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            if (!this.isConnected && !this.manualDisconnect && this.token) {
              this.connect(this.token);
            }
          }, delay);
        }
      };

      return { status: 'success', message: 'Connected to Live WebSocket Feed!' };
    } catch (err: any) {
      this.connectionError = err?.message || 'Network error connecting to live feed.';
      this.isConnected = false;
      this.notifyStatus();
      return { status: 'error', message: this.connectionError };
    }
  }

  public changeMode(instrumentKeys: string[], mode: 'full' | 'full_d30' | 'ltpc' = 'full_d30') {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || instrumentKeys.length === 0) return;
    try {
      const payload = {
        guid: `change-mode-${Date.now()}`,
        method: 'change_mode',
        data: {
          instrumentKeys,
          mode: mode.toLowerCase(),
        },
      };
      const bin = new TextEncoder().encode(JSON.stringify(payload));
      this.ws.send(bin);
    } catch (err) {
      console.warn('Error sending change_mode to Upstox WebSocket:', err);
    }
  }

  private handleFeedResponse(data: any) {
    const feeds = data?.feeds;
    if (!feeds) return;

    const now = Date.now();
    let tickBatchCount = 0;

    for (const [key, feedData] of Object.entries<any>(feeds)) {
      const meta = this.instrumentsMap.get(key) || {
        symbol: key,
        name: key,
        exchange: 'NSE',
      };

      let ltp = 0;
      let prev_close = 0;
      let open = 0;
      let high = 0;
      let low = 0;
      let close = 0;
      let volume = 0;
      let bid_price = 0;
      let ask_price = 0;
      let bid_qty = 0;
      let ask_qty = 0;
      let total_buy_qty = 0;
      let total_sell_qty = 0;
      let depthQuotes: DepthQuote[] = [];
      let timestamp_ms = now;

      // LTPC
      if (feedData.ltpc) {
        const ltpc = feedData.ltpc;
        ltp = Number(ltpc.ltp || 0);
        close = Number(ltpc.cp || 0);
        prev_close = close;
        timestamp_ms = Number(ltpc.ltt || timestamp_ms);
      }

      // Full Feed (Market Data Feed V3)
      if (feedData.fullFeed?.marketFF) {
        const mff = feedData.fullFeed.marketFF;
        if (mff.ltpc) {
          ltp = Number(mff.ltpc.ltp || ltp);
          close = Number(mff.ltpc.cp || close);
          prev_close = close;
          timestamp_ms = Number(mff.ltpc.ltt || timestamp_ms);
        }
        volume = Number(mff.vtt || 0);

        // OHLC
        if (mff.marketOHLC?.ohlc?.length > 0) {
          const daily = mff.marketOHLC.ohlc[0];
          open = Number(daily.open || 0);
          high = Number(daily.high || 0);
          low = Number(daily.low || 0);
          close = Number(daily.close || close);
        }

        // Market Depth (Bid/Ask Quotes - up to 5 levels)
        if (Array.isArray(mff.marketLevel?.bidAskQuote) && mff.marketLevel.bidAskQuote.length > 0) {
          for (const q of mff.marketLevel.bidAskQuote) {
            const bP = Number(q.bidP || 0);
            const bQ = Number(q.bidQ || 0);
            const aP = Number(q.askP || 0);
            const aQ = Number(q.askQ || 0);
            if (bP > 0 || aP > 0 || bQ > 0 || aQ > 0) {
              depthQuotes.push({
                bid_price: bP,
                bid_qty: bQ,
                ask_price: aP,
                ask_qty: aQ,
              });
            }
          }
        }

        total_buy_qty = Number(mff.tbq || 0);
        total_sell_qty = Number(mff.tsq || 0);

        if (depthQuotes.length > 0) {
          bid_price = depthQuotes[0].bid_price;
          ask_price = depthQuotes[0].ask_price;
          bid_qty = depthQuotes[0].bid_qty;
          ask_qty = depthQuotes[0].ask_qty;
        }
      } else if (feedData.fullFeed?.indexFF) {
        const iff = feedData.fullFeed.indexFF;
        if (iff.ltpc) {
          ltp = Number(iff.ltpc.ltp || ltp);
          close = Number(iff.ltpc.cp || close);
          prev_close = close;
          timestamp_ms = Number(iff.ltpc.ltt || timestamp_ms);
        }
        if (iff.marketOHLC?.ohlc?.length > 0) {
          const daily = iff.marketOHLC.ohlc[0];
          open = Number(daily.open || 0);
          high = Number(daily.high || 0);
          low = Number(daily.low || 0);
          close = Number(daily.close || close);
        }
      }

      // First Level with Greeks Fallback
      if (feedData.firstLevelWithGreeks?.firstDepth) {
        const fd = feedData.firstLevelWithGreeks.firstDepth;
        const bP = Number(fd.bidP || 0);
        const bQ = Number(fd.bidQ || 0);
        const aP = Number(fd.askP || 0);
        const aQ = Number(fd.askQ || 0);
        if (bid_price === 0 && bP > 0) bid_price = bP;
        if (ask_price === 0 && aP > 0) ask_price = aP;
        if (bid_qty === 0 && bQ > 0) bid_qty = bQ;
        if (ask_qty === 0 && aQ > 0) ask_qty = aQ;
        if (depthQuotes.length === 0 && (bP > 0 || aP > 0)) {
          depthQuotes.push({ bid_price: bP, bid_qty: bQ, ask_price: aP, ask_qty: aQ });
        }
      }

      // Fallback for prev_close if cp was 0
      const prev = this.prevSnapshots.get(key);
      if (prev_close === 0 && prev && prev.prev_close > 0) {
        prev_close = prev.prev_close;
      }

      // Depth Persistence: retain previous depth if current tick is LTPC-only
      if (depthQuotes.length === 0 && prev?.depth && prev.depth.length > 0) {
        depthQuotes = prev.depth;
      }
      if (bid_price === 0 && prev && prev.bid_price > 0) {
        bid_price = prev.bid_price;
        bid_qty = prev.bid_qty;
      }
      if (ask_price === 0 && prev && prev.ask_price > 0) {
        ask_price = prev.ask_price;
        ask_qty = prev.ask_qty;
      }
      if (total_buy_qty === 0 && prev && prev.total_buy_qty > 0) {
        total_buy_qty = prev.total_buy_qty;
      }
      if (total_sell_qty === 0 && prev && prev.total_sell_qty > 0) {
        total_sell_qty = prev.total_sell_qty;
      }

      const change = prev_close > 0 && ltp > 0 ? ltp - prev_close : 0;
      const change_pct = prev_close > 0 && ltp > 0 ? (change / prev_close) * 100 : 0;
      const price_direction = prev && prev.ltp > 0 ? (ltp > prev.ltp ? 1 : ltp < prev.ltp ? -1 : 0) : 0;
      const count = (prev?.count || 0) + 1;

      this.prevSnapshots.set(key, {
        ltp: ltp > 0 ? ltp : (prev?.ltp || 0),
        prev_close: prev_close > 0 ? prev_close : (prev?.prev_close || 0),
        count,
        bid_price,
        ask_price,
        bid_qty,
        ask_qty,
        total_buy_qty,
        total_sell_qty,
        depth: depthQuotes,
      });

      const snap: MarketSnapshot = {
        instrument_key: key,
        symbol: meta.symbol,
        ltp,
        prev_close,
        open,
        high,
        low,
        close,
        change: Number(change.toFixed(2)),
        change_pct: Number(change_pct.toFixed(2)),
        volume,
        bid_price,
        ask_price,
        bid_qty,
        ask_qty,
        total_buy_qty,
        total_sell_qty,
        depth: depthQuotes,
        last_trade_time: timestamp_ms,
        update_count: count,
        price_direction,
      };

      this.buffer.set(key, snap);
      tickBatchCount++;
    }

    this.ticksInCurrentSec += tickBatchCount;
    this.totalTicks += tickBatchCount;

    // Schedule batch dispatch
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushBuffer();
      }, 50);
    }
  }

  private flushBuffer() {
    this.flushTimer = null;
    if (this.buffer.size === 0) return;

    const updates = Array.from(this.buffer.values());
    this.buffer.clear();
    this.feedListeners.forEach((listener) => listener(updates));
  }

  private startStatsTimer() {
    if (this.statsInterval) clearInterval(this.statsInterval);
    this.statsInterval = setInterval(() => {
      const now = Date.now();
      const elapsedSec = (now - this.lastSecTimestamp) / 1000;
      if (elapsedSec >= 1.0) {
        this.ticksPerSec = Math.round(this.ticksInCurrentSec / elapsedSec);
        this.ticksInCurrentSec = 0;
        this.lastSecTimestamp = now;
        this.notifyStatus();
      }
    }, 1000);
  }

  public disconnect() {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.isConnected = false;
    this.buffer.clear();
    this.ticksPerSec = 0;
    this.notifyStatus();
  }
}

export const directStreamer = new UpstoxDirectStreamer();
