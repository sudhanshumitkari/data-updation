import type {
  PaperTradingAccount,
  PaperPosition,
  PaperOrder,
  ClosedTrade,
  OrderSide,
  OrderType,
} from '../types/trading';
import type { MarketSnapshot } from '../types/market';
import { awsS3Service } from './awsS3Service';

export const DEFAULT_STARTING_BALANCE = 1000000; // ₹10,00,000 (10 Lakhs INR)

const getAccountStorageKey = (email?: string): string => {
  if (email && email.trim()) {
    const clean = email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
    return `paper_account_${clean}`;
  }
  return 'paper_trading_account_v1';
};

const GLOBAL_ORDERS_KEY = 'all_placed_orders_history';

let broadcastChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    broadcastChannel = new BroadcastChannel('paper_trading_orders');
  } catch {}
}

export class PaperTradingService {
  private static defaultAccount: PaperTradingAccount = {
    initial_balance: DEFAULT_STARTING_BALANCE,
    cash_balance: DEFAULT_STARTING_BALANCE,
    realized_pnl: 0,
    positions: [],
    pending_orders: [],
    closed_trades: [],
  };

  public static getAccount(userEmail?: string): PaperTradingAccount {
    const key = getAccountStorageKey(userEmail);
    try {
      const data = localStorage.getItem(key);
      if (!data) {
        return {
          ...this.defaultAccount,
          user_email: userEmail,
        };
      }
      const parsed = JSON.parse(data);
      return {
        user_email: userEmail || parsed.user_email,
        initial_balance: parsed.initial_balance || DEFAULT_STARTING_BALANCE,
        cash_balance:
          typeof parsed.cash_balance === 'number'
            ? parsed.cash_balance
            : DEFAULT_STARTING_BALANCE,
        realized_pnl: parsed.realized_pnl || 0,
        positions: parsed.positions || [],
        pending_orders: parsed.pending_orders || [],
        closed_trades: parsed.closed_trades || [],
      };
    } catch {
      return {
        ...this.defaultAccount,
        user_email: userEmail,
      };
    }
  }

  public static saveAccount(
    account: PaperTradingAccount,
    userEmail?: string,
    apiBase?: string
  ): void {
    const emailToUse = userEmail || account.user_email;
    const key = getAccountStorageKey(emailToUse);
    try {
      localStorage.setItem(key, JSON.stringify(account));
    } catch (e) {
      console.error('Failed to save paper trading account to localStorage', e);
    }

    // Background sync to backend
    if (apiBase && emailToUse) {
      fetch(`${apiBase}/api/account/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailToUse, account }),
      }).catch(() => {});
    }

    // Background sync to AWS S3
    if (emailToUse && awsS3Service.isAvailable()) {
      awsS3Service.saveAccountToS3(emailToUse, account).catch(() => {});
    }
  }

  public static resetAccount(userEmail?: string): PaperTradingAccount {
    const fresh: PaperTradingAccount = {
      ...this.defaultAccount,
      user_email: userEmail,
    };
    this.saveAccount(fresh, userEmail);
    return fresh;
  }

  public static placeOrder(
    account: PaperTradingAccount,
    params: {
      instrument_key: string;
      symbol: string;
      side: OrderSide;
      order_type: OrderType;
      quantity: number;
      price: number;
      target_price?: number;
      stop_loss?: number;
      currentLtp: number;
      user_email?: string;
      user_name?: string;
      user_picture?: string;
      apiBase?: string;
    }
  ): { success: boolean; message: string; account: PaperTradingAccount } {
    const {
      instrument_key,
      symbol,
      side,
      order_type,
      quantity,
      price,
      target_price,
      stop_loss,
      currentLtp,
      user_email,
      user_name,
      user_picture,
      apiBase,
    } = params;

    if (quantity <= 0) {
      return { success: false, message: 'Quantity must be greater than 0', account };
    }

    const execPrice = order_type === 'MARKET' ? (currentLtp > 0 ? currentLtp : price) : price;
    if (execPrice <= 0) {
      return { success: false, message: 'Invalid execution price', account };
    }

    const requiredCapital = execPrice * quantity;
    if (account.cash_balance < requiredCapital) {
      return {
        success: false,
        message: `Insufficient dummy balance. Required: ₹${requiredCapital.toLocaleString(
          'en-IN'
        )}, Available: ₹${account.cash_balance.toLocaleString('en-IN')}`,
        account,
      };
    }

    const updated = { ...account };
    const now = Date.now();

    const orderRecord: PaperOrder = {
      id: `ord-${now}-${Math.random().toString(36).substring(2, 7)}`,
      instrument_key,
      symbol,
      side,
      order_type,
      quantity,
      entry_price: execPrice,
      target_price: target_price && target_price > 0 ? target_price : undefined,
      stop_loss: stop_loss && stop_loss > 0 ? stop_loss : undefined,
      created_at: now,
      status: order_type === 'MARKET' ? 'OPEN' : 'PENDING',
      user_email,
      user_name,
      user_picture,
    };

    if (order_type === 'MARKET') {
      // Execute immediately as an open position
      updated.cash_balance -= requiredCapital;
      const newPos: PaperPosition = {
        id: orderRecord.id,
        instrument_key,
        symbol,
        side,
        quantity,
        entry_price: execPrice,
        target_price: target_price && target_price > 0 ? target_price : undefined,
        stop_loss: stop_loss && stop_loss > 0 ? stop_loss : undefined,
        opened_at: now,
        invested_amount: requiredCapital,
        user_email,
        user_name,
        user_picture,
      };

      updated.positions = [newPos, ...updated.positions];
    } else {
      // Reserve margin for limit order
      updated.cash_balance -= requiredCapital;
      updated.pending_orders = [orderRecord, ...updated.pending_orders];
    }

    this.saveAccount(updated, user_email, apiBase);

    // Save into global orders history
    this.addGlobalOrder(orderRecord);

    // Notify other tabs via BroadcastChannel
    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'ORDER_PLACED', order: orderRecord });
      } catch {}
    }

    // Sync to backend API if available
    if (apiBase) {
      fetch(`${apiBase}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderRecord),
      }).catch(() => {});
    }

    // Sync to AWS S3 if available
    if (awsS3Service.isAvailable()) {
      const allOrders = this.getLocalGlobalOrders();
      awsS3Service.saveOrdersToS3(allOrders).catch(() => {});
    }

    const typeMsg = order_type === 'MARKET' ? 'Market Order Executed!' : 'Limit Order Placed!';
    return {
      success: true,
      message: `${typeMsg} ${side} ${quantity} ${symbol} @ ₹${execPrice.toFixed(2)}`,
      account: updated,
    };
  }

  public static closePosition(
    account: PaperTradingAccount,
    positionId: string,
    exitPrice: number,
    exitReason: 'TARGET_HIT' | 'STOP_LOSS_HIT' | 'MANUAL_EXIT',
    apiBase?: string
  ): PaperTradingAccount {
    const pos = account.positions.find((p) => p.id === positionId);
    if (!pos) return account;

    const pnl =
      pos.side === 'BUY'
        ? (exitPrice - pos.entry_price) * pos.quantity
        : (pos.entry_price - exitPrice) * pos.quantity;

    const pnl_pct = pos.entry_price > 0 ? (pnl / pos.invested_amount) * 100 : 0;
    const returnedCapital = pos.invested_amount + pnl;

    const closedTrade: ClosedTrade = {
      id: `trade-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      instrument_key: pos.instrument_key,
      symbol: pos.symbol,
      side: pos.side,
      quantity: pos.quantity,
      entry_price: pos.entry_price,
      exit_price: exitPrice,
      target_price: pos.target_price,
      stop_loss: pos.stop_loss,
      pnl,
      pnl_pct,
      exit_reason: exitReason,
      opened_at: pos.opened_at,
      closed_at: Date.now(),
      user_email: pos.user_email,
      user_name: pos.user_name,
      user_picture: pos.user_picture,
    };

    const updated: PaperTradingAccount = {
      ...account,
      cash_balance: Math.max(0, account.cash_balance + returnedCapital),
      realized_pnl: account.realized_pnl + pnl,
      positions: account.positions.filter((p) => p.id !== positionId),
      closed_trades: [closedTrade, ...account.closed_trades],
    };

    this.saveAccount(updated, account.user_email, apiBase);

    // Update global orders state
    this.updateGlobalOrderStatus(pos.id, 'CLOSED');

    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'ORDER_CLOSED', trade: closedTrade });
      } catch {}
    }

    if (apiBase) {
      fetch(`${apiBase}/api/orders/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: pos.id, exit_price: exitPrice, exit_reason: exitReason }),
      }).catch(() => {});
    }

    return updated;
  }

  public static cancelPendingOrder(
    account: PaperTradingAccount,
    orderId: string,
    apiBase?: string
  ): PaperTradingAccount {
    const order = account.pending_orders.find((o) => o.id === orderId);
    if (!order) return account;

    const refundedCapital = order.entry_price * order.quantity;
    const updated: PaperTradingAccount = {
      ...account,
      cash_balance: account.cash_balance + refundedCapital,
      pending_orders: account.pending_orders.filter((o) => o.id !== orderId),
    };

    this.saveAccount(updated, account.user_email, apiBase);

    this.updateGlobalOrderStatus(orderId, 'CANCELLED');

    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'ORDER_CANCELLED', orderId });
      } catch {}
    }

    if (apiBase) {
      fetch(`${apiBase}/api/orders/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: orderId }),
      }).catch(() => {});
    }

    return updated;
  }

  public static evaluateLiveTicks(
    account: PaperTradingAccount,
    snapshots: Map<string, MarketSnapshot>
  ): {
    updatedAccount: PaperTradingAccount;
    exits: ClosedTrade[];
    filledOrders: PaperPosition[];
  } {
    let currentAccount = { ...account };
    const exits: ClosedTrade[] = [];
    const filledOrders: PaperPosition[] = [];
    let stateChanged = false;

    // 1. Check Open Positions for Target / Stop Loss
    for (const pos of [...currentAccount.positions]) {
      const snap = snapshots.get(pos.instrument_key);
      if (!snap || snap.ltp <= 0) continue;

      const ltp = snap.ltp;

      if (pos.side === 'BUY') {
        if (pos.target_price && ltp >= pos.target_price) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'TARGET_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        } else if (pos.stop_loss && ltp <= pos.stop_loss) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'STOP_LOSS_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        }
      } else {
        if (pos.target_price && ltp <= pos.target_price) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'TARGET_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        } else if (pos.stop_loss && ltp >= pos.stop_loss) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'STOP_LOSS_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        }
      }
    }

    // 2. Check Pending Limit Orders for Fill
    for (const ord of [...currentAccount.pending_orders]) {
      const snap = snapshots.get(ord.instrument_key);
      if (!snap || snap.ltp <= 0) continue;

      const ltp = snap.ltp;
      let shouldFill = false;

      if (ord.side === 'BUY' && ltp <= ord.entry_price) {
        shouldFill = true;
      } else if (ord.side === 'SELL' && ltp >= ord.entry_price) {
        shouldFill = true;
      }

      if (shouldFill) {
        const now = Date.now();
        const newPos: PaperPosition = {
          id: ord.id,
          instrument_key: ord.instrument_key,
          symbol: ord.symbol,
          side: ord.side,
          quantity: ord.quantity,
          entry_price: ord.entry_price,
          target_price: ord.target_price,
          stop_loss: ord.stop_loss,
          opened_at: now,
          invested_amount: ord.entry_price * ord.quantity,
          user_email: ord.user_email,
          user_name: ord.user_name,
          user_picture: ord.user_picture,
        };

        currentAccount = {
          ...currentAccount,
          positions: [newPos, ...currentAccount.positions],
          pending_orders: currentAccount.pending_orders.filter((o) => o.id !== ord.id),
        };

        this.updateGlobalOrderStatus(ord.id, 'OPEN');
        filledOrders.push(newPos);
        stateChanged = true;
      }
    }

    if (stateChanged) {
      this.saveAccount(currentAccount, account.user_email);
    }

    return { updatedAccount: currentAccount, exits, filledOrders };
  }

  // --- Global Orders Storage Helpers ---
  public static getLocalGlobalOrders(): PaperOrder[] {
    try {
      const raw = localStorage.getItem(GLOBAL_ORDERS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  public static addGlobalOrder(order: PaperOrder) {
    try {
      const orders = this.getLocalGlobalOrders();
      if (!orders.some((o) => o.id === order.id)) {
        const updated = [order, ...orders].slice(0, 300);
        localStorage.setItem(GLOBAL_ORDERS_KEY, JSON.stringify(updated));
      }
    } catch {}
  }

  public static updateGlobalOrderStatus(
    orderId: string,
    status: 'OPEN' | 'CLOSED' | 'CANCELLED'
  ) {
    try {
      const orders = this.getLocalGlobalOrders();
      const updated = orders.map((o) => (o.id === orderId ? { ...o, status } : o));
      localStorage.setItem(GLOBAL_ORDERS_KEY, JSON.stringify(updated));
    } catch {}
  }

  public static async fetchAllGlobalOrders(apiBase?: string, userEmail?: string): Promise<PaperOrder[]> {
    let serverOrders: PaperOrder[] = [];
    const cleanEmail = userEmail?.trim().toLowerCase();

    // 1. Try Backend API strictly filtered by userEmail
    if (apiBase) {
      try {
        const url = cleanEmail
          ? `${apiBase}/api/orders?email=${encodeURIComponent(cleanEmail)}`
          : `${apiBase}/api/orders`;
        const res = await fetch(url);
        if (res.ok) {
          serverOrders = await res.json();
        }
      } catch {}
    }

    // 2. Local fallback strictly filtered to userEmail
    const localOrders = this.getLocalGlobalOrders();
    const mergedMap = new Map<string, PaperOrder>();

    [...serverOrders, ...localOrders].forEach((ord) => {
      if (ord && ord.id && !mergedMap.has(ord.id)) {
        if (!cleanEmail || (ord.user_email && ord.user_email.trim().toLowerCase() === cleanEmail)) {
          mergedMap.set(ord.id, ord);
        }
      }
    });

    const result = Array.from(mergedMap.values()).sort((a, b) => b.created_at - a.created_at);
    return result;
  }
}
