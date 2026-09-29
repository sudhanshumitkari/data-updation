import React, { useState, useRef, useEffect, useCallback } from 'react';
import { LogOut, ChevronDown, ShoppingBag, ShieldCheck, X } from 'lucide-react';
import type { User } from '../../types/auth';

interface UserMenuProps {
  user: User | null;
  onLogout: () => void;
  onViewAccount?: () => void;
  orderCount?: number;
}

export const UserMenu: React.FC<UserMenuProps> = ({
  user,
  onLogout,
  onViewAccount,
  orderCount = 0,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{ top: number; left?: number; right?: number }>({ top: 50, right: 12 });
  const buttonRef = useRef<HTMLButtonElement>(null);

  const updatePosition = useCallback(() => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const topPos = Math.round(rect.bottom + 6);

      // On mobile screens (<= 640px) or if the trigger button is on the left half of the screen:
      // Anchor by 'left' and clamp between 12px and (viewportWidth - menuWidth) so it never clips on the left
      if (viewportWidth <= 640 || rect.left < viewportWidth / 2) {
        const safeLeft = Math.max(12, Math.min(rect.left, viewportWidth - 270));
        setMenuCoords({
          top: topPos,
          left: Math.round(safeLeft),
          right: undefined,
        });
      } else {
        // Desktop / right half: anchor from the right edge
        const rightDistance = Math.max(12, viewportWidth - rect.right);
        setMenuCoords({
          top: topPos,
          left: undefined,
          right: Math.round(rightDistance),
        });
      }
    }
  }, []);

  const handleToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dropdownOpen) {
      updatePosition();
      setDropdownOpen(true);
    } else {
      setDropdownOpen(false);
    }
  };

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleScrollOrResize = () => {
      updatePosition();
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [dropdownOpen, updatePosition]);

  if (!user) return null;

  return (
    <div className="user-menu-container">
      <button
        ref={buttonRef}
        type="button"
        className="user-profile-trigger-btn"
        onClick={handleToggle}
        title={`${user.name} (${user.email})`}
      >
        <div className="user-avatar-wrapper">
          {user.picture ? (
            <img src={user.picture} alt={user.name} className="user-avatar-img" />
          ) : (
            <div className="user-avatar-initial">
              {(user.name || 'U').charAt(0).toUpperCase()}
            </div>
          )}
          <span className="user-online-dot" title="Active Session" />
        </div>

        <div className="user-meta-label hide-on-mobile">
          <span className="user-display-name">{user.name.split(' ')[0]}</span>
          {orderCount > 0 && (
            <span className="user-orders-pill" title={`${orderCount} orders on this account`}>
              {orderCount}
            </span>
          )}
        </div>
        <ChevronDown size={14} className="dropdown-chevron" />
      </button>

      {dropdownOpen && (
        <>
          <div
            className="user-dropdown-backdrop"
            onClick={(e) => {
              e.stopPropagation();
              setDropdownOpen(false);
            }}
            aria-hidden="true"
          />
          <div
            className="user-dropdown-menu"
            style={{
              position: 'fixed',
              top: `${menuCoords.top}px`,
              ...(menuCoords.left !== undefined
                ? { left: `${menuCoords.left}px`, right: 'auto' }
                : { right: `${menuCoords.right}px`, left: 'auto' }),
              zIndex: 100000,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="user-dropdown-header">
              <div className="user-dropdown-header-top">
                <div className="dropdown-user-name">{user.name}</div>
                <button
                  type="button"
                  className="dropdown-close-btn"
                  onClick={() => setDropdownOpen(false)}
                  aria-label="Close"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="dropdown-user-email">{user.email}</div>
              <div className="dropdown-provider-tag">
                <ShieldCheck size={12} className="text-green" />
                <span>{user.provider === 'google' ? 'Google Verified' : 'Email Verified'}</span>
              </div>
            </div>

            <div className="user-dropdown-divider" />

            {onViewAccount && (
              <button
                type="button"
                className="user-dropdown-item"
                onClick={() => {
                  setDropdownOpen(false);
                  onViewAccount();
                }}
              >
                <ShoppingBag size={14} />
                <span>My Profile &amp; Orders</span>
                {orderCount > 0 && <span className="dropdown-badge">{orderCount}</span>}
              </button>
            )}

            <div className="user-dropdown-divider" />

            <button
              type="button"
              className="user-dropdown-item text-danger"
              onClick={() => {
                setDropdownOpen(false);
                onLogout();
              }}
            >
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
