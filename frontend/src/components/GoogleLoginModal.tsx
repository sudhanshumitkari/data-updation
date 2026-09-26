import React, { useState } from 'react';
import { X, Mail, HelpCircle, User, ArrowRight, Key } from 'lucide-react';
import type { GoogleUser } from '../types/auth';
import { authService } from '../services/authService';

interface GoogleLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: GoogleUser) => void;
}

export const GoogleLoginModal: React.FC<GoogleLoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [showConfig, setShowConfig] = useState(false);
  const [clientIdInput, setClientIdInput] = useState(() => authService.getGoogleClientId());
  const [saveSuccess, setSaveSuccess] = useState(false);

  if (!isOpen) return null;

  const handleQuickLogin = (email: string, name: string) => {
    const user = authService.loginWithEmail(email, name);
    onLoginSuccess(user);
    onClose();
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    const email = emailInput.trim();
    const name = nameInput.trim() || email.split('@')[0];
    const user = authService.loginWithEmail(email, name);
    onLoginSuccess(user);
    onClose();
  };

  const handleSaveClientId = () => {
    authService.setGoogleClientId(clientIdInput);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-content google-login-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '460px' }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <svg width="22" height="22" viewBox="0 0 24 24">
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
            <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Google Sign In</h3>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: '16px' }}>
          {/* FAQ Callout Box */}
          <div className="api-key-info-box">
            <HelpCircle size={16} className="text-cyan" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '12px', lineHeight: '1.4' }}>
              <strong>Do you need an API key? No!</strong>
              <div>You don't need any API key for Google sign-in. Just click below or enter your Gmail. All placed orders sync in real-time.</div>
            </div>
          </div>

          {/* 1-Click Fast Accounts */}
          <div style={{ marginBottom: '16px' }}>
            <label style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: '8px' }}>
              Instant 1-Click Sign-In
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-secondary quick-login-btn"
                onClick={() => handleQuickLogin('trader.pro@gmail.com', 'Trader Pro')}
              >
                <div className="btn-avatar" style={{ background: '#4285F4' }}>T</div>
                <div style={{ textAlign: 'left', overflow: 'hidden' }}>
                  <div style={{ fontWeight: 600, fontSize: '12px' }}>Trader Pro</div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden' }}>trader.pro@gmail.com</div>
                </div>
              </button>

              <button
                type="button"
                className="btn btn-secondary quick-login-btn"
                onClick={() => handleQuickLogin('investor.alpha@gmail.com', 'Alpha Investor')}
              >
                <div className="btn-avatar" style={{ background: '#34A853' }}>A</div>
                <div style={{ textAlign: 'left', overflow: 'hidden' }}>
                  <div style={{ fontWeight: 600, fontSize: '12px' }}>Alpha Investor</div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', textOverflow: 'ellipsis', overflow: 'hidden' }}>investor.alpha@gmail.com</div>
                </div>
              </button>
            </div>
          </div>

          <div className="modal-divider" style={{ margin: '14px 0', textAlign: 'center', position: 'relative' }}>
            <span style={{ background: 'var(--card-bg)', padding: '0 8px', fontSize: '11px', color: 'var(--text-muted)' }}>
              OR SIGN IN WITH YOUR GMAIL
            </span>
          </div>

          {/* Custom Gmail Form */}
          <form onSubmit={handleCustomSubmit}>
            <div style={{ marginBottom: '10px' }}>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Your Name
              </label>
              <div className="token-input-wrapper">
                <User size={14} className="input-icon" style={{ left: '10px' }} />
                <input
                  type="text"
                  placeholder="e.g. Sudhanshu Mitkari"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="header-token-input full-width"
                  style={{ paddingLeft: '32px' }}
                />
              </div>
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Gmail Address *
              </label>
              <div className="token-input-wrapper">
                <Mail size={14} className="input-icon" style={{ left: '10px' }} />
                <input
                  type="email"
                  required
                  placeholder="e.g. yourname@gmail.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="header-token-input full-width"
                  style={{ paddingLeft: '32px' }}
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary full-width"
              style={{ padding: '9px', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
            >
              <span>Continue with Google Gmail</span>
              <ArrowRight size={14} />
            </button>
          </form>

          {/* Optional OAuth Client ID collapse */}
          <div style={{ marginTop: '16px', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
            <button
              type="button"
              className="text-btn"
              onClick={() => setShowConfig(!showConfig)}
              style={{ fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <Key size={12} />
              <span>{showConfig ? 'Hide' : 'Optional:'} Google OAuth Web Client ID Setup</span>
            </button>

            {showConfig && (
              <div style={{ marginTop: '8px', padding: '10px', background: 'rgba(0,0,0,0.2)', borderRadius: '6px' }}>
                <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '0 0 6px 0' }}>
                  If you have a Google Cloud OAuth 2.0 Web Client ID, you can paste it here for native GIS popup:
                </p>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    placeholder="xxxx.apps.googleusercontent.com"
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    className="header-token-input"
                    style={{ flex: 1, fontSize: '11px' }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSaveClientId}
                  >
                    Save
                  </button>
                </div>
                {saveSuccess && (
                  <span style={{ fontSize: '11px', color: 'var(--green)', display: 'block', marginTop: '4px' }}>
                    ✓ Client ID saved!
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
