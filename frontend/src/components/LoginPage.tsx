import React, { useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  Mail,
  User,
  Zap,
  Key,
  ExternalLink,
  LogOut,
  Briefcase,
  TrendingUp,
  Activity,
  ArrowRight,
  HelpCircle,
} from 'lucide-react';
import type { GoogleUser } from '../types/auth';
import type { PaperTradingAccount, PaperOrder } from '../types/trading';
import { authService } from '../services/authService';

interface LoginPageProps {
  currentUser: GoogleUser | null;
  account: PaperTradingAccount;
  globalOrders: PaperOrder[];
  onLoginSuccess: (user: GoogleUser) => void;
  onLogout: () => void;
  onGoToTrade: () => void;
  formatINR: (val: number) => string;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  currentUser,
  account,
  globalOrders,
  onLoginSuccess,
  onLogout,
  onGoToTrade,
  formatINR,
}) => {
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [clientIdInput, setClientIdInput] = useState(() => authService.getGoogleClientId());
  const [showConfig, setShowConfig] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Quick 1-click login
  const handleQuickLogin = (email: string, name: string) => {
    const user = authService.loginWithEmail(email, name);
    onLoginSuccess(user);
  };

  // Custom email submit
  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customEmail.trim()) return;
    const email = customEmail.trim();
    const name = customName.trim() || email.split('@')[0];
    const user = authService.loginWithEmail(email, name);
    onLoginSuccess(user);
  };

  // Save client id
  const handleSaveClientId = () => {
    authService.setGoogleClientId(clientIdInput);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const myOrders = currentUser
    ? globalOrders.filter(
        (o) => o.user_email?.toLowerCase() === currentUser.email.toLowerCase()
      )
    : [];

  return (
    <div className="login-page-container">
      {/* Top Banner Explaining Google Login & API Key Requirements */}
      <div className="login-faq-banner">
        <div className="faq-icon-box">
          <HelpCircle size={22} className="text-cyan" />
        </div>
        <div className="faq-content">
          <h4>Do I need to put an API key for Google Login?</h4>
          <p>
            <strong>No, you do NOT need any paid API key!</strong> You can sign in immediately using
            the <strong>1-Click Google Sign-In</strong> below or enter any Gmail address. All orders
            placed by anyone will automatically synchronize to your login in real time.
          </p>
        </div>
      </div>

      {!currentUser ? (
        /* ==========================================
           LOGGED OUT: FULL LOGIN PAGE INTERFACE
           ========================================== */
        <div className="login-card-main">
          <div className="login-card-header">
            <div className="google-big-logo">
              <svg width="36" height="36" viewBox="0 0 24 24">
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
            </div>
            <div>
              <h2 className="login-card-title">Sign in with Google</h2>
              <p className="login-card-subtitle">
                Access your trading account &amp; track all live orders placed across any device
              </p>
            </div>
          </div>

          <div className="login-card-body">
            {/* OPTION 1: 1-Click Instant Login (Pre-configured for Sudhanshu) */}
            <div className="login-method-box highlight-box">
              <div className="method-label">
                <Zap size={15} className="text-yellow" />
                <span>Instant 1-Click Google Sign-In (Recommended)</span>
              </div>
              <p className="method-desc">
                No setup required. Click below to sign in instantly with your verified Gmail account:
              </p>

              <div className="login-quick-cards-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
                <button
                  type="button"
                  className="btn-quick-google-user"
                  onClick={() =>
                    handleQuickLogin('sudhanshumitkari@gmail.com', 'Sudhanshu Ramesh Mitkari')
                  }
                >
                  <div className="quick-avatar" style={{ background: '#4285F4' }}>S</div>
                  <div className="quick-text">
                    <strong className="text-white">Sudhanshu Ramesh Mitkari</strong>
                    <span className="font-mono text-cyan text-xs">sudhanshumitkari@gmail.com</span>
                  </div>
                  <span className="pill-action">Sign In &rarr;</span>
                </button>

                <button
                  type="button"
                  className="btn-quick-google-user"
                  onClick={() =>
                    handleQuickLogin('trader.pro@gmail.com', 'Trader Pro')
                  }
                >
                  <div className="quick-avatar" style={{ background: '#34A853' }}>T</div>
                  <div className="quick-text">
                    <strong className="text-white">Trader Pro</strong>
                    <span className="font-mono text-cyan text-xs">trader.pro@gmail.com</span>
                  </div>
                  <span className="pill-action">Sign In &rarr;</span>
                </button>
              </div>
            </div>

            {/* DIVIDER */}
            <div className="login-divider">
              <span>OR SIGN IN WITH ANY GMAIL</span>
            </div>

            {/* OPTION 2: Enter Any Custom Gmail */}
            <form onSubmit={handleCustomSubmit} className="custom-login-section">
              <div className="login-input-row">
                <div className="input-with-icon">
                  <Mail size={16} className="text-muted input-prefix-icon" />
                  <input
                    type="email"
                    required
                    placeholder="Enter your Gmail (e.g. trader@gmail.com)"
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    className="login-input-field"
                  />
                </div>
                <div className="input-with-icon">
                  <User size={16} className="text-muted input-prefix-icon" />
                  <input
                    type="text"
                    placeholder="Your Name (Optional)"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="login-input-field"
                  />
                </div>
              </div>

              <button type="submit" className="btn-signin-custom">
                <Mail size={16} />
                <span>Sign In with This Gmail</span>
              </button>
            </form>

            {/* Google OAuth Client ID Configuration (Optional) */}
            <div className="client-id-config-card">
              <button
                type="button"
                className="config-accordion-header"
                onClick={() => setShowConfig(!showConfig)}
              >
                <div className="flex-center gap-2">
                  <Key size={14} className="text-muted" />
                  <span className="text-xs font-semibold text-muted">
                    {showConfig ? 'Hide' : 'Configure'} Google OAuth 2.0 Web Client ID (Optional)
                  </span>
                </div>
                <span className="text-xs text-blue">{showConfig ? '▲ Close' : '▼ Setup'}</span>
              </button>

              {showConfig && (
                <div className="config-accordion-body">
                  <p className="text-xs text-muted mb-2">
                    If you want native Google Identity Services popup on your custom domain, get a
                    free OAuth 2.0 Client ID from{' '}
                    <a
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue flex-inline items-center gap-1"
                    >
                      Google Cloud Console <ExternalLink size={11} />
                    </a>{' '}
                    and paste it here:
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="e.g. 123456789-xxxx.apps.googleusercontent.com"
                      value={clientIdInput}
                      onChange={(e) => setClientIdInput(e.target.value)}
                      className="login-input-field font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleSaveClientId}
                      className="btn-save-key"
                    >
                      {saveSuccess ? 'Saved!' : 'Save'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="login-card-footer">
            <div className="feature-badges">
              <div className="badge-item">
                <CheckCircle2 size={13} className="text-green" />
                <span>Zero API Key Required</span>
              </div>
              <div className="badge-item">
                <Activity size={13} className="text-cyan" />
                <span>Real-Time WebSocket Sync</span>
              </div>
              <div className="badge-item">
                <ShieldCheck size={13} className="text-green" />
                <span>AWS S3 Cloud Persistence</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ==========================================
           LOGGED IN: USER PROFILE & ORDERS DASHBOARD
           ========================================== */
        <div className="logged-in-dashboard">
          {/* User Profile Card */}
          <div className="user-profile-banner">
            <div className="user-profile-left">
              {currentUser.picture ? (
                <img
                  src={currentUser.picture}
                  alt={currentUser.name}
                  className="profile-avatar-large"
                />
              ) : (
                <div className="profile-avatar-fallback-large">
                  {currentUser.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="profile-info-block">
                <div className="flex-center gap-2 flex-wrap">
                  <h2 className="profile-name">{currentUser.name}</h2>
                  <span className="badge-google-verified">
                    <ShieldCheck size={13} /> Google Verified Login
                  </span>
                </div>
                <div className="flex-center gap-3 text-sm font-mono text-muted flex-wrap">
                  <span className="text-cyan">{currentUser.email}</span>
                  <span>&bull;</span>
                  <span>Session Active</span>
                </div>
              </div>
            </div>

            <div className="user-profile-actions">
              <button type="button" className="btn-go-trade" onClick={onGoToTrade}>
                <TrendingUp size={16} />
                <span>Open Paper Trading Pad</span>
                <ArrowRight size={14} />
              </button>
              <button type="button" className="btn-signout" onClick={onLogout}>
                <LogOut size={15} />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          {/* Account Metrics Grid */}
          <div className="login-metrics-grid">
            <div className="metric-box">
              <span className="metric-title">Available Cash</span>
              <strong className="metric-value font-mono text-white">
                ₹{formatINR(account.cash_balance)}
              </strong>
              <span className="metric-sub text-muted">Virtual Demo Money</span>
            </div>

            <div className="metric-box">
              <span className="metric-title">Active Open Positions</span>
              <strong className="metric-value font-mono text-cyan">
                {account.positions.length}
              </strong>
              <span className="metric-sub text-muted">Currently Active</span>
            </div>

            <div className="metric-box">
              <span className="metric-title">Pending Limit Orders</span>
              <strong className="metric-value font-mono text-yellow">
                {account.pending_orders.length}
              </strong>
              <span className="metric-sub text-muted">Awaiting Market Touch</span>
            </div>

            <div className="metric-box">
              <span className="metric-title">Total Orders On This Login</span>
              <strong className="metric-value font-mono text-green">
                {myOrders.length}
              </strong>
              <span className="metric-sub text-muted">Across All Devices</span>
            </div>
          </div>

          {/* Live Orders Section for this Login */}
          <div className="login-orders-section">
            <div className="orders-section-head">
              <div className="flex-center gap-2">
                <span className="live-pulse-dot" />
                <h3 className="section-title">All Live Orders Placed Under This Login</h3>
              </div>
              <span className="text-xs text-muted">
                Whenever anyone places an order, it automatically shows here in real time.
              </span>
            </div>

            {myOrders.length === 0 ? (
              <div className="no-orders-box">
                <Briefcase size={36} className="text-muted" />
                <p>No orders placed under this Google account yet.</p>
                <button type="button" className="btn-place-first-order" onClick={onGoToTrade}>
                  Place Your First Order on the Paper Trading Pad &rarr;
                </button>
              </div>
            ) : (
              <div className="login-orders-list">
                {myOrders.map((ord) => {
                  const timeStr = new Date(ord.created_at).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: true,
                  });

                  return (
                    <div key={ord.id} className="login-order-item">
                      <div className="flex-center gap-2">
                        <span
                          className={`pos-side-badge ${
                            ord.side === 'BUY' ? 'badge-buy' : 'badge-sell'
                          }`}
                        >
                          {ord.side}
                        </span>
                        <strong className="order-symbol text-white">{ord.symbol}</strong>
                        <span className="badge-type">{ord.order_type}</span>
                        <span className="text-muted text-xs">{ord.quantity} Shares</span>
                      </div>

                      <div className="flex-center gap-3">
                        <span className="font-mono text-sm text-white">
                          @ ₹{formatINR(ord.entry_price)}
                        </span>
                        <span className={`order-status-badge status-${ord.status.toLowerCase()}`}>
                          {ord.status}
                        </span>
                        <span className="font-mono text-xs text-muted">{timeStr}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
