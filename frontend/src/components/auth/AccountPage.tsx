import React from 'react';
import {
  ShieldCheck,
  TrendingUp,
  LogOut,
  Briefcase,
  ArrowRight
} from 'lucide-react';
import type { User } from '../../types/auth';
import type { PaperTradingAccount, PaperOrder } from '../../types/trading';

interface AccountPageProps {
  user: User;
  account: PaperTradingAccount;
  globalOrders: PaperOrder[];
  onLogout: () => void;
  onGoToTrade: () => void;
  formatINR: (val: number) => string;
}

export const AccountPage: React.FC<AccountPageProps> = ({
  user,
  account,
  globalOrders,
  onLogout,
  onGoToTrade,
  formatINR,
}) => {
  const myOrders = globalOrders.filter(
    (o) => o.user_email?.toLowerCase() === user.email.toLowerCase()
  );

  return (
    <div className="account-dashboard-page">
      <div className="account-hero-card">
        <div className="account-hero-avatar-area">
          {user.picture ? (
            <img src={user.picture} alt={user.name} className="account-large-avatar" />
          ) : (
            <div className="account-large-initial">
              {(user.name || 'U').charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <h2 className="account-hero-name">{user.name}</h2>
            <div className="account-hero-email-row">
              <span className="account-hero-email">{user.email}</span>
              <span className="account-provider-badge">
                <ShieldCheck size={12} className="text-green" />
                {user.provider === 'google' ? 'Google Account' : 'Email Account'}
              </span>
            </div>
          </div>
        </div>

        <button type="button" className="btn btn-outline-danger" onClick={onLogout}>
          <LogOut size={14} />
          <span>Sign Out</span>
        </button>
      </div>

      <div className="account-kpi-grid">
        <div className="account-kpi-card">
          <div className="account-kpi-label">Virtual Demo Capital</div>
          <div className="account-kpi-val text-cyan">{formatINR(account.cash_balance)}</div>
          <div className="account-kpi-sub">₹10,00,000 Starting Allocation</div>
        </div>

        <div className="account-kpi-card">
          <div className="account-kpi-label">Active Open Positions</div>
          <div className="account-kpi-val text-yellow">{account.positions?.length || 0}</div>
          <div className="account-kpi-sub">Simulated trades in market</div>
        </div>

        <div className="account-kpi-card">
          <div className="account-kpi-label">Total Realized P&amp;L</div>
          <div className={`account-kpi-val ${account.realized_pnl >= 0 ? 'text-green' : 'text-red'}`}>
            {formatINR(account.realized_pnl)}
          </div>
          <div className="account-kpi-sub">Closed trade gains/losses</div>
        </div>

        <div className="account-kpi-card">
          <div className="account-kpi-label">Total Orders Placed</div>
          <div className="account-kpi-val text-purple">{myOrders.length}</div>
          <div className="account-kpi-sub">Tracked in this session</div>
        </div>
      </div>

      <div className="account-trade-cta">
        <div className="cta-content">
          <Briefcase size={20} className="text-cyan" />
          <div>
            <div className="cta-title">Ready to test order flow strategies?</div>
            <div className="cta-desc">Place paper orders against real-time NSE market depth ticks with automatic target exit.</div>
          </div>
        </div>
        <button type="button" className="btn btn-primary" onClick={onGoToTrade}>
          <span>Open Paper Trading Terminal</span>
          <ArrowRight size={14} />
        </button>
      </div>

      <div className="account-orders-section">
        <h3 className="section-title">
          <TrendingUp size={16} className="text-cyan" />
          <span>My Placed Orders History ({myOrders.length})</span>
        </h3>

        {myOrders.length === 0 ? (
          <div className="empty-orders-card">
            <p>You have not placed any orders yet in this session.</p>
            <button type="button" className="btn btn-outline-cyan btn-sm" onClick={onGoToTrade}>
              Start Trading Now
            </button>
          </div>
        ) : (
          <div className="orders-table-wrapper">
            <table className="orders-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Side</th>
                  <th>Quantity</th>
                  <th>Entry Price</th>
                  <th>Target</th>
                  <th>Stop Loss</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {myOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td><strong>{ord.symbol}</strong></td>
                    <td>
                      <span className={`order-side-tag side-${ord.side.toLowerCase()}`}>
                        {ord.side}
                      </span>
                    </td>
                    <td>{ord.quantity}</td>
                    <td>₹{ord.entry_price.toFixed(2)}</td>
                    <td className="text-green">{ord.target_price ? `₹${ord.target_price.toFixed(2)}` : '—'}</td>
                    <td className="text-red">{ord.stop_loss ? `₹${ord.stop_loss.toFixed(2)}` : '—'}</td>
                    <td>
                      <span className={`status-pill status-${ord.status.toLowerCase()}`}>
                        {ord.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
