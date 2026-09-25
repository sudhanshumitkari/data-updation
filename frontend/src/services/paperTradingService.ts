import type {
  PaperTradingAccount,
  PaperPosition,
  PaperOrder,
  ClosedTrade,
  OrderSide,
  OrderType,
} from '../types/trading';
import type { MarketSnapshot } from '../types/market';

const STORAGE_KEY = 'paper_trading_account_v1';
export const DEFAULT_STARTING_BALANCE = 1000000; // ₹10,00,000 (10 Lakhs INR)

export class PaperTradingService {
  private static defaultAccount: PaperTradingAccount = {
    initial_balance: DEFAULT_STARTING_BALANCE,
    cash_balance: DEFAULT_STARTING_BALANCE,
    realized_pnl: 0,
    positions: [],
    pending_orders: [],
    closed_trades: [],
  };

  public static getAccount(): PaperTradingAccount {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) return { ...this.defaultAccount };
      const parsed = JSON.parse(data);
      return {
        initial_balance: parsed.initial_balance || DEFAULT_STARTING_BALANCE,
        cash_balance: typeof parsed.cash_balance === 'number' ? parsed.cash_balance : DEFAULT_STARTING_BALANCE,
        realized_pnl: parsed.realized_pnl || 0,
        positions: parsed.positions || [],
        pending_orders: parsed.pending_orders || [],
        closed_trades: parsed.closed_trades || [],
      };
    } catch {
      return { ...this.defaultAccount };
    }
  }

  public static saveAccount(account: PaperTradingAccount): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(account));
    } catch (e) {
      console.error('Failed to save paper trading account to localStorage', e);
    }
  }

  public static resetAccount(): PaperTradingAccount {
    const fresh = { ...this.defaultAccount };
    this.saveAccount(fresh);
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
        message: `Insufficient dummy balance. Required: ₹${requiredCapital.toLocaleString('en-IN')}, Available: ₹${account.cash_balance.toLocaleString('en-IN')}`,
        account,
      };
    }

    const updated = { ...account };
    const now = Date.now();

    if (order_type === 'MARKET') {
      // Execute immediately as an open position
      updated.cash_balance -= requiredCapital;
      const newPos: PaperPosition = {
        id: `pos-${now}-${Math.random().toString(36).substring(2, 7)}`,
        instrument_key,
        symbol,
        side,
        quantity,
        entry_price: execPrice,
        target_price: target_price && target_price > 0 ? target_price : undefined,
        stop_loss: stop_loss && stop_loss > 0 ? stop_loss : undefined,
        opened_at: now,
        invested_amount: requiredCapital,
      };

      updated.positions = [newPos, ...updated.positions];
      this.saveAccount(updated);
      return {
        success: true,
        message: `Market Order Executed! Bought ${quantity} shares of ${symbol} at ₹${execPrice.toFixed(2)}`,
        account: updated,
      };
    } else {
      // Create pending limit order (reserve margin)
      updated.cash_balance -= requiredCapital;
      const newOrder: PaperOrder = {
        id: `ord-${now}-${Math.random().toString(36).substring(2, 7)}`,
        instrument_key,
        symbol,
        side,
        order_type: 'LIMIT',
        quantity,
        entry_price: execPrice,
        target_price: target_price && target_price > 0 ? target_price : undefined,
        stop_loss: stop_loss && stop_loss > 0 ? stop_loss : undefined,
        created_at: now,
        status: 'PENDING',
      };

      updated.pending_orders = [newOrder, ...updated.pending_orders];
      this.saveAccount(updated);
      return {
        success: true,
        message: `Limit Order Placed! Waiting for ${symbol} to reach ₹${execPrice.toFixed(2)}`,
        account: updated,
      };
    }
  }

  public static closePosition(
    account: PaperTradingAccount,
    positionId: string,
    exitPrice: number,
    exitReason: 'TARGET_HIT' | 'STOP_LOSS_HIT' | 'MANUAL_EXIT'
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
    };

    const updated: PaperTradingAccount = {
      ...account,
      cash_balance: Math.max(0, account.cash_balance + returnedCapital),
      realized_pnl: account.realized_pnl + pnl,
      positions: account.positions.filter((p) => p.id !== positionId),
      closed_trades: [closedTrade, ...account.closed_trades],
    };

    this.saveAccount(updated);
    return updated;
  }

  public static cancelPendingOrder(account: PaperTradingAccount, orderId: string): PaperTradingAccount {
    const order = account.pending_orders.find((o) => o.id === orderId);
    if (!order) return account;

    const refundedCapital = order.entry_price * order.quantity;
    const updated: PaperTradingAccount = {
      ...account,
      cash_balance: account.cash_balance + refundedCapital,
      pending_orders: account.pending_orders.filter((o) => o.id !== orderId),
    };

    this.saveAccount(updated);
    return updated;
  }

  /**
   * Evaluates all open positions and pending orders against live market snapshots:
   * - Automatically exits positions when Target or Stop Loss price is touched
   * - Automatically executes pending limit orders when entry price is reached
   */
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
        // Target Exit
        if (pos.target_price && ltp >= pos.target_price) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'TARGET_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        }
        // Stop Loss Exit
        else if (pos.stop_loss && ltp <= pos.stop_loss) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'STOP_LOSS_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        }
      } else {
        // Short Sell Position Target Exit
        if (pos.target_price && ltp <= pos.target_price) {
          currentAccount = this.closePosition(currentAccount, pos.id, ltp, 'TARGET_HIT');
          stateChanged = true;
          const closed = currentAccount.closed_trades[0];
          if (closed) exits.push(closed);
        }
        // Short Sell Position Stop Loss Exit
        else if (pos.stop_loss && ltp >= pos.stop_loss) {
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
          id: `pos-${now}-${Math.random().toString(36).substring(2, 7)}`,
          instrument_key: ord.instrument_key,
          symbol: ord.symbol,
          side: ord.side,
          quantity: ord.quantity,
          entry_price: ord.entry_price,
          target_price: ord.target_price,
          stop_loss: ord.stop_loss,
          opened_at: now,
          invested_amount: ord.entry_price * ord.quantity,
        };

        currentAccount = {
          ...currentAccount,
          positions: [newPos, ...currentAccount.positions],
          pending_orders: currentAccount.pending_orders.filter((o) => o.id !== ord.id),
        };

        filledOrders.push(newPos);
        stateChanged = true;
      }
    }

    if (stateChanged) {
      this.saveAccount(currentAccount);
    }

    return { updatedAccount: currentAccount, exits, filledOrders };
  }
}
