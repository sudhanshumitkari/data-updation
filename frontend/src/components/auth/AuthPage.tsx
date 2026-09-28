import React, { useState, useEffect, useRef } from 'react';
import {
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  KeyRound,
  ShieldCheck,
  ChevronLeft,
  TrendingUp,
  Zap,
  BarChart3,
  Activity
} from 'lucide-react';
import type { User, AuthView } from '../../types/auth';
import { authService } from '../../services/authService';

interface AuthPageProps {
  initialView?: AuthView;
  redirectUrl?: string;
  onAuthSuccess: (user: User, redirectUrl?: string) => void;
  onNavigate: (view: AuthView) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialView = 'login',
  redirectUrl = '/market',
  onAuthSuccess,
  onNavigate,
}) => {
  const [view, setView] = useState<AuthView>(initialView);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [resetToken, setResetToken] = useState('');
  const [tokenVerified, setTokenVerified] = useState<boolean | null>(null);
  const [, setTokenEmail] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [generatedResetLink, setGeneratedResetLink] = useState<string | null>(null);

  const googleBtnMountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setView(initialView);
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [initialView]);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');
    if (token) {
      setResetToken(token);
      setView('reset-password');
      authService
        .verifyResetToken(token)
        .then((res) => {
          setTokenVerified(true);
          if (res.email) setTokenEmail(res.email);
        })
        .catch((err) => {
          setTokenVerified(false);
          setErrorMessage(err.message || 'Invalid or expired password reset link.');
        });
    }
  }, []);

  const onAuthSuccessRef = useRef(onAuthSuccess);
  onAuthSuccessRef.current = onAuthSuccess;
  const redirectUrlRef = useRef(redirectUrl);
  redirectUrlRef.current = redirectUrl;

  useEffect(() => {
    if (view !== 'login' && view !== 'signup') return;
    let active = true;

    const timer = setTimeout(() => {
      const container = googleBtnMountRef.current;
      if (!container || !active) return;

      container.innerHTML = '';
      authService.renderGoogleButton(
        container,
        (authenticatedUser) => {
          if (active) onAuthSuccessRef.current(authenticatedUser, redirectUrlRef.current);
        },
        (err) => {
          if (active) setErrorMessage(err.message || 'Google authentication was cancelled or failed.');
        }
      );
    }, 30);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [view]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMessage('Please enter your email address.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const user = await authService.signIn(cleanEmail, password);
      onAuthSuccess(user, redirectUrl);
    } catch (err: any) {
      setErrorMessage(err.message || 'Authentication failed. Please verify your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanName = name.trim();
    const cleanEmail = email.trim();

    if (!cleanName || cleanName.length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please verify and re-enter.');
      return;
    }

    setIsSubmitting(true);
    try {
      const user = await authService.signUp(cleanName, cleanEmail, password);
      onAuthSuccess(user, redirectUrl);
    } catch (err: any) {
      setErrorMessage(err.message || 'Registration failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setGeneratedResetLink(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authService.requestPasswordReset(cleanEmail);
      setSuccessMessage(res.message || 'Password reset link sent to your email.');
      if (res.reset_link) {
        setGeneratedResetLink(res.reset_link);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to process password reset request.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (password.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please verify and re-enter.');
      return;
    }

    setIsSubmitting(true);
    try {
      await authService.resetPassword(resetToken, password);
      setSuccessMessage('Your password has been reset successfully! You can now sign in.');
      setTimeout(() => {
        switchView('login');
      }, 2000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to reset password. Link may be expired.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchView = (newView: AuthView) => {
    setView(newView);
    setErrorMessage(null);
    setSuccessMessage(null);
    setGeneratedResetLink(null);
    onNavigate(newView);
  };

  return (
    <div className="auth-portal-page">
      <div className="auth-portal-glow" />

      <div className="auth-card">
        <div className="auth-card-header">
          <div className="tv-brand-lockup">
            <div className="tv-logo-icon">
              <BarChart3 size={24} className="text-blue" />
              <Activity size={14} className="tv-logo-pulse-icon text-green" />
            </div>
            <div className="tv-brand-text-block">
              <div className="tv-brand-badge-row">
                <span className="tv-brand-tag">TRADINGVIEW ENGINE</span>
                <span className="tv-live-pill"><span className="tv-pulse-dot" />NSE 831 LIVE</span>
              </div>
              <h1 className="auth-brand-title">StockPulse Terminal</h1>
              <p className="auth-brand-subtitle">
                Institutional Depth Signals &bull; High-Frequency Order Flow &bull; Simulated Trading
              </p>
            </div>
          </div>
        </div>

        {/* TradingView Segmented Mode Switcher */}
        {(view === 'login' || view === 'signup') && (
          <div className="tv-auth-segmented-switch" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'login'}
              className={`tv-auth-tab-btn ${view === 'login' ? 'active' : ''}`}
              onClick={() => switchView('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'signup'}
              className={`tv-auth-tab-btn ${view === 'signup' ? 'active' : ''}`}
              onClick={() => switchView('signup')}
            >
              Create Account
            </button>
          </div>
        )}

        {errorMessage && (
          <div className="auth-alert alert-error">
            <AlertCircle size={16} className="shrink-0 text-red" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="auth-alert alert-success">
            <CheckCircle2 size={16} className="shrink-0 text-green" />
            <span>{successMessage}</span>
          </div>
        )}

        {generatedResetLink && (
          <div className="auth-test-link-box">
            <div className="test-link-header">
              <KeyRound size={14} className="text-cyan" />
              <span>Password Reset Token Generated:</span>
            </div>
            <a
              href={generatedResetLink}
              className="test-link-anchor"
              onClick={(e) => {
                e.preventDefault();
                const urlParams = new URLSearchParams(generatedResetLink.split('?')[1]);
                const token = urlParams.get('token') || '';
                setResetToken(token);
                switchView('reset-password');
              }}
            >
              Click here to proceed to Set New Password &rarr;
            </a>
          </div>
        )}

        {view === 'login' && (
          <div className="auth-form-container">
            <div className="auth-view-header">
              <h2 className="view-title">Welcome back</h2>
              <p className="view-desc">Sign in with your email address or Google account</p>
            </div>

            <form onSubmit={handleLogin} className="auth-form">
              <div className="form-group">
                <label htmlFor="login-email" className="form-label">
                  Email address
                </label>
                <div className="input-wrapper">
                  <Mail size={16} className="input-icon" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    placeholder="trader@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="auth-input"
                    autoComplete="email"
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              <div className="form-group">
                <div className="label-row">
                  <label htmlFor="login-password" className="form-label">
                    Password
                  </label>
                  <button
                    type="button"
                    className="form-link"
                    onClick={() => switchView('forgot-password')}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="input-wrapper">
                  <Lock size={16} className="input-icon" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="auth-input password-input"
                    autoComplete="current-password"
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    className="toggle-eye-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block btn-lg auth-submit-btn"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <span className="btn-spinner-text">
                    <span className="auth-spinner" />
                    Signing In...
                  </span>
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            <div className="auth-divider">
              <span>OR</span>
            </div>

            <div className="google-auth-container">
              <div ref={googleBtnMountRef} className="google-gis-mount-point" />
            </div>

            <div className="auth-footer-prompt">
              Don't have an account?{' '}
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => switchView('signup')}
              >
                Sign Up
              </button>
            </div>
          </div>
        )}

        {view === 'signup' && (
          <div className="auth-form-container">
            <div className="auth-view-header">
              <h2 className="view-title">Create your account</h2>
              <p className="view-desc">Sign up with your email to unlock live continuous streaming</p>
            </div>

            <form onSubmit={handleSignUp} className="auth-form">
              <div className="form-group">
                <label htmlFor="signup-name" className="form-label">
                  Full name
                </label>
                <div className="input-wrapper">
                  <UserIcon size={16} className="input-icon" />
                  <input
                    id="signup-name"
                    type="text"
                    required
                    placeholder="Trader Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="auth-input"
                    autoComplete="name"
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="signup-email" className="form-label">
                  Email address
                </label>
                <div className="input-wrapper">
                  <Mail size={16} className="input-icon" />
                  <input
                    id="signup-email"
                    type="email"
                    required
                    placeholder="trader@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="auth-input"
                    autoComplete="email"
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="signup-password" className="form-label">
                  Password (min 8 characters)
                </label>
                <div className="input-wrapper">
                  <Lock size={16} className="input-icon" />
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Create a strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="auth-input password-input"
                    autoComplete="new-password"
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    className="toggle-eye-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="signup-confirm-password" className="form-label">
                  Confirm password
                </label>
                <div className="input-wrapper">
                  <ShieldCheck size={16} className="input-icon" />
                  <input
                    id="signup-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    placeholder="Re-type your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="auth-input password-input"
                    autoComplete="new-password"
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    className="toggle-eye-btn"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    tabIndex={-1}
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block btn-lg auth-submit-btn"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <span className="btn-spinner-text">
                    <span className="auth-spinner" />
                    Creating Account...
                  </span>
                ) : (
                  <>
                    <span>Create Account</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            <div className="auth-divider">
              <span>OR</span>
            </div>

            <div className="google-auth-container">
              <div ref={googleBtnMountRef} className="google-gis-mount-point" />
            </div>

            <div className="auth-footer-prompt">
              Already have an account?{' '}
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => switchView('login')}
              >
                Sign In
              </button>
            </div>
          </div>
        )}

        {view === 'forgot-password' && (
          <div className="auth-form-container">
            <div className="auth-view-header">
              <button
                type="button"
                className="back-btn"
                onClick={() => switchView('login')}
              >
                <ChevronLeft size={16} />
                <span>Back to sign in</span>
              </button>
              <h2 className="view-title">Reset your password</h2>
              <p className="view-desc">
                Enter your registered email address and we'll send a password reset link.
              </p>
            </div>

            <form onSubmit={handleForgotPassword} className="auth-form">
              <div className="form-group">
                <label htmlFor="reset-email" className="form-label">
                  Email address
                </label>
                <div className="input-wrapper">
                  <Mail size={16} className="input-icon" />
                  <input
                    id="reset-email"
                    type="email"
                    required
                    placeholder="trader@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="auth-input"
                    autoComplete="email"
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block btn-lg auth-submit-btn"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <span className="btn-spinner-text">
                    <span className="auth-spinner" />
                    Processing...
                  </span>
                ) : (
                  <span>Send Reset Link</span>
                )}
              </button>
            </form>
          </div>
        )}

        {view === 'reset-password' && (
          <div className="auth-form-container">
            <div className="auth-view-header">
              <h2 className="view-title">Set new password</h2>
              <p className="view-desc">
                {tokenVerified === false
                  ? 'The reset link is invalid or has expired.'
                  : 'Enter your new password below.'}
              </p>
            </div>

            {tokenVerified === false ? (
              <div className="expired-token-box">
                <button
                  type="button"
                  className="btn btn-outline-cyan btn-block"
                  onClick={() => switchView('forgot-password')}
                >
                  Request a new reset link
                </button>
              </div>
            ) : (
              <form onSubmit={handleResetPassword} className="auth-form">
                <div className="form-group">
                  <label htmlFor="new-password" className="form-label">
                    New password (min 8 characters)
                  </label>
                  <div className="input-wrapper">
                    <Lock size={16} className="input-icon" />
                    <input
                      id="new-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="Enter new password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="auth-input password-input"
                      autoComplete="new-password"
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      className="toggle-eye-btn"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="confirm-new-password" className="form-label">
                    Confirm new password
                  </label>
                  <div className="input-wrapper">
                    <ShieldCheck size={16} className="input-icon" />
                    <input
                      id="confirm-new-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      placeholder="Confirm new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="auth-input password-input"
                      autoComplete="new-password"
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      className="toggle-eye-btn"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      tabIndex={-1}
                    >
                      {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-block btn-lg auth-submit-btn"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <span className="btn-spinner-text">
                      <span className="auth-spinner" />
                      Updating Password...
                    </span>
                  ) : (
                    <span>Update Password &amp; Sign In</span>
                  )}
                </button>
              </form>
            )}
          </div>
        )}

        {/* TradingView Terminal Badges & Security */}
        <div className="tv-auth-footer-features">
          <div className="tv-feature-grid">
            <div className="tv-feature-chip">
              <Zap size={12} className="text-blue" />
              <span>831 Live Tickers</span>
            </div>
            <div className="tv-feature-chip">
              <TrendingUp size={12} className="text-green" />
              <span>15-Level Book</span>
            </div>
            <div className="tv-feature-chip">
              <ShieldCheck size={12} className="text-purple" />
              <span>₹10L Virtual Capital</span>
            </div>
          </div>
          <div className="tv-security-badge">
            <Lock size={11} className="text-muted" />
            <span>256-Bit Encrypted TLS Session &bull; Zero Upstox Credential Exposure</span>
          </div>
        </div>
      </div>
    </div>
  );
};
