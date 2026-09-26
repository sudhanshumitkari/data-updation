import React, { useState, useRef, useEffect } from 'react';
import { LogOut, ChevronDown, User, ShoppingBag, ShieldCheck } from 'lucide-react';
import type { GoogleUser } from '../types/auth';

interface GoogleAuthButtonProps {
  user: GoogleUser | null;
  onOpenLoginModal: () => void;
  onLogout: () => void;
  onViewAccount?: () => void;
  orderCount?: number;
}

export const GoogleAuthButton: React.FC<GoogleAuthButtonProps> = ({
  user,
  onOpenLoginModal,
  onLogout,
  onViewAccount,
  orderCount = 0,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) {
    return (
      <button
        type="button"
        className="google-sign-in-btn"
        onClick={onOpenLoginModal}
        title="Sign in with Google Account"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" className="google-icon">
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
        <span className="google-btn-text">Google Sign In</span>
      </button>
    );
  }

  return (
    <div className="google-user-container" ref={containerRef}>
      <button
        type="button"
        className="google-profile-btn"
        onClick={() => setDropdownOpen(!dropdownOpen)}
        title={`${user.name} (${user.email})`}
      >
        <div className="google-avatar-wrapper">
          {user.picture ? (
            <img src={user.picture} alt={user.name} className="google-avatar-img" />
          ) : (
            <div className="google-avatar-placeholder">
              <User size={14} />
            </div>
          )}
          <span className="online-indicator" title="Connected & Active" />
        </div>
        <div className="google-user-meta hide-on-mobile">
          <span className="google-user-name">{user.name.split(' ')[0]}</span>
          {orderCount > 0 && (
            <span className="google-order-pill" title={`${orderCount} orders placed under this account`}>
              {orderCount}
            </span>
          )}
        </div>
        <ChevronDown size={14} className="dropdown-caret" />
      </button>

      {dropdownOpen && (
        <div className="google-profile-dropdown">
          <div className="dropdown-user-header">
            <div className="dropdown-avatar">
              {user.picture ? (
                <img src={user.picture} alt={user.name} />
              ) : (
                <User size={20} />
              )}
            </div>
            <div className="dropdown-info">
              <div className="dropdown-name" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span>{user.name}</span>
                <span title="Google Verified" style={{ display: 'inline-flex' }}>
                  <ShieldCheck size={13} className="text-green" />
                </span>
              </div>
              <div className="dropdown-email">{user.email}</div>
            </div>
          </div>

          <div className="dropdown-divider" />

          <button
            type="button"
            className="dropdown-item clickable"
            onClick={() => {
              setDropdownOpen(false);
              if (onViewAccount) onViewAccount();
            }}
            style={{ width: '100%', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' }}
          >
            <ShoppingBag size={14} className="text-cyan" />
            <span>My Placed Orders</span>
            <span className="badge-count">{orderCount}</span>
          </button>

          <div className="dropdown-divider" />

          <button
            type="button"
            className="dropdown-item logout-btn"
            onClick={() => {
              setDropdownOpen(false);
              onLogout();
            }}
            style={{ width: '100%', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' }}
          >
            <LogOut size={14} className="text-red" />
            <span>Sign Out</span>
          </button>
        </div>
      )}
    </div>
  );
};
