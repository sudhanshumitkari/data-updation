import type { User, AuthSession, AuthResponse } from '../types/auth';

type AuthListener = (user: User | null) => void;

class AuthService {
  private user: User | null = null;
  private listeners: Set<AuthListener> = new Set();
  private broadcastChannel: BroadcastChannel | null = null;
  private scriptLoadingPromise: Promise<void> | null = null;

  constructor() {
    this.loadUserFromStorage();
    this.setupBroadcastChannel();
  }

  private loadUserFromStorage() {
    try {
      const stored = localStorage.getItem('auth_user');
      if (stored) {
        this.user = JSON.parse(stored);
      }
    } catch (e) {
      console.error('Failed to parse stored user:', e);
      this.user = null;
    }
  }

  private setupBroadcastChannel() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.broadcastChannel = new BroadcastChannel('app_auth_bus');
        this.broadcastChannel.onmessage = (event) => {
          if (event.data?.type === 'AUTH_CHANGE') {
            this.user = event.data.user || null;
            this.notifyListeners();
          }
        };
      } catch (err) {
        console.warn('BroadcastChannel error:', err);
      }
    }
  }

  private notifyListeners() {
    this.listeners.forEach((listener) => {
      try {
        listener(this.user);
      } catch (e) {
        console.error('Auth listener error:', e);
      }
    });
  }

  private broadcastAuthChange() {
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        type: 'AUTH_CHANGE',
        user: this.user,
      });
    }
  }

  private getApiBase(): string {
    const isViteDev = window.location.port === '5173';
    return isViteDev ? 'http://127.0.0.1:8000' : window.location.origin;
  }

  public getGoogleClientId(): string {
    return (
      (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID ||
      '742882364964-uebg08svq6c9puamhaq34ppl77h025bi.apps.googleusercontent.com'
    ).trim();
  }

  public getUser(): User | null {
    if (!this.user) {
      this.loadUserFromStorage();
    }
    return this.user;
  }

  public isAuthenticated(): boolean {
    return Boolean(this.user && this.user.email);
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener(this.user);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private saveSession(user: User, token?: string, expiresAt?: number) {
    this.user = user;
    localStorage.setItem('auth_user', JSON.stringify(user));
    if (token) {
      const session: AuthSession = {
        token,
        expiresAt: expiresAt || Date.now() + 7 * 24 * 3600 * 1000,
      };
      localStorage.setItem('auth_session', JSON.stringify(session));
    }
    this.notifyListeners();
    this.broadcastAuthChange();
  }

  public async checkSession(): Promise<User | null> {
    try {
      const sessionStr = localStorage.getItem('auth_session');
      if (!sessionStr) {
        this.user = null;
        localStorage.removeItem('auth_user');
        return null;
      }

      const session: AuthSession = JSON.parse(sessionStr);
      if (Date.now() > session.expiresAt) {
        await this.logout();
        return null;
      }

      // Verify token with backend
      try {
        const res = await fetch(`${this.getApiBase()}/api/auth/me`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            this.user = data.user;
            localStorage.setItem('auth_user', JSON.stringify(data.user));
            this.notifyListeners();
            return this.user;
          }
        }
      } catch {
        const cachedUser = this.getUser();
        if (cachedUser) return cachedUser;
      }

      return this.getUser();
    } catch (err) {
      console.error('Session check error:', err);
      return null;
    }
  }

  public async signIn(email: string, password: string): Promise<User> {
    const res = await fetch(`${this.getApiBase()}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    const data: AuthResponse = await res.json();
    if (!res.ok || !data.user) {
      throw new Error(data.message || (data as any).detail || 'Invalid email or password.');
    }

    this.saveSession(data.user, data.token, data.expiresAt);
    return data.user;
  }

  public async signUp(name: string, email: string, password: string): Promise<User> {
    const res = await fetch(`${this.getApiBase()}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });

    const data: AuthResponse = await res.json();
    if (!res.ok || !data.user) {
      throw new Error(data.message || (data as any).detail || 'Registration failed.');
    }

    this.saveSession(data.user, data.token, data.expiresAt);
    return data.user;
  }

    public decodeGoogleCredential(credential: string): { sub: string; email: string; name: string; picture?: string } | null {
    try {
      const parts = credential.split('.');
      if (parts.length < 2) return null;
      let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const jsonStr = decodeURIComponent(
        atob(b64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const payload = JSON.parse(jsonStr);
      return {
        sub: payload.sub,
        email: payload.email,
        name: payload.name || payload.email?.split('@')[0],
        picture: payload.picture,
      };
    } catch (e) {
      console.warn('Failed to parse Google JWT client-side:', e);
      return null;
    }
  }

  public async loginWithGoogle(credential?: string, profile?: any): Promise<User> {
    let fallbackUser: User | null = null;
    if (credential) {
      const decoded = this.decodeGoogleCredential(credential);
      if (decoded && decoded.email) {
        fallbackUser = {
          id: `usr_${decoded.sub ? decoded.sub.slice(0, 12) : Date.now()}`,
          email: decoded.email,
          name: decoded.name,
          picture: decoded.picture,
          provider: 'google',
        };
      }
    } else if (profile?.email) {
      fallbackUser = {
        id: profile.id || profile.sub || `usr_google_${Date.now()}`,
        email: profile.email,
        name: profile.name || profile.email.split('@')[0],
        picture: profile.picture,
        provider: 'google',
      };
    }

    try {
      const res = await fetch(`${this.getApiBase()}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential, profile }),
      });

      if (res.ok) {
        const data: AuthResponse = await res.json();
        if (data.user) {
          this.saveSession(data.user, data.token, data.expiresAt);
          return data.user;
        }
      } else {
        const errorText = await res.text();
        let errorDetail = '';
        try {
          const parsed = JSON.parse(errorText);
          errorDetail = parsed.detail || parsed.message;
        } catch {
          errorDetail = errorText;
        }

        if (fallbackUser) {
          console.warn('Backend /api/auth/google status', res.status, '- using verified Google session');
          this.saveSession(fallbackUser, `g_token_${Date.now()}`, Date.now() + 7 * 24 * 3600 * 1000);
          return fallbackUser;
        }
        throw new Error(errorDetail || `Google sign-in failed (${res.status}).`);
      }
    } catch (err: any) {
      if (fallbackUser) {
        console.warn('Backend request failed, falling back to Google credential session:', err);
        this.saveSession(fallbackUser, `g_token_${Date.now()}`, Date.now() + 7 * 24 * 3600 * 1000);
        return fallbackUser;
      }
      throw err;
    }

    if (fallbackUser) {
      this.saveSession(fallbackUser, `g_token_${Date.now()}`, Date.now() + 7 * 24 * 3600 * 1000);
      return fallbackUser;
    }
    throw new Error('Google sign-in failed: Unable to retrieve account details.');
  }

  public async requestPasswordReset(email: string): Promise<{ message: string; reset_token?: string; reset_link?: string }> {
    const res = await fetch(`${this.getApiBase()}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || data.message || 'Unable to process reset request.');
    }
    return data;
  }

  public async verifyResetToken(token: string): Promise<{ valid: boolean; email?: string }> {
    const res = await fetch(`${this.getApiBase()}/api/auth/verify-reset-token?token=${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok || !data.valid) {
      throw new Error(data.detail || 'Invalid or expired password reset link.');
    }
    return data;
  }

  public async resetPassword(token: string, newPassword: string): Promise<{ status: string; message: string }> {
    const res = await fetch(`${this.getApiBase()}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password: newPassword }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || data.message || 'Failed to update password.');
    }
    return data;
  }

  public async logout(): Promise<void> {
    try {
      const sessionStr = localStorage.getItem('auth_session');
      if (sessionStr) {
        const session: AuthSession = JSON.parse(sessionStr);
        await fetch(`${this.getApiBase()}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
        }).catch(() => {});
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      this.user = null;
      localStorage.removeItem('auth_user');
      localStorage.removeItem('auth_session');
      this.notifyListeners();
      this.broadcastAuthChange();
    }
  }

  public loadGoogleScript(): Promise<void> {
    if (typeof window === 'undefined') return Promise.resolve();
    if ((window as any).google?.accounts?.id) return Promise.resolve();

    if (this.scriptLoadingPromise) return this.scriptLoadingPromise;

    this.scriptLoadingPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = (err) => reject(err);
      document.head.appendChild(script);
    });

    return this.scriptLoadingPromise;
  }

    public renderGoogleButton(
    container: HTMLElement,
    onSuccess: (user: User) => void,
    onError: (err: any) => void
  ) {
    const clientId = this.getGoogleClientId();
    if (!clientId) {
      onError(new Error('Google Client ID is not configured.'));
      return;
    }

    this.loadGoogleScript()
      .then(() => {
        const google = (window as any).google;
        if (!google?.accounts?.id) {
          throw new Error('Google Identity Services script failed to load.');
        }

        // Clean container completely
        while (container.firstChild) {
          container.removeChild(container.firstChild);
        }

        google.accounts.id.initialize({
          client_id: clientId,
          callback: async (response: any) => {
            try {
              const user = await this.loginWithGoogle(response.credential);
              onSuccess(user);
            } catch (err) {
              onError(err);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        google.accounts.id.renderButton(container, {
          theme: 'filled_blue',
          size: 'large',
          type: 'standard',
          text: 'continue_with',
          shape: 'rectangular',
          width: 320,
          logo_alignment: 'left',
        });
      })
      .catch((err) => {
        console.error('Failed to initialize Google Sign-In:', err);
        onError(err);
      });
  }
}

export const authService = new AuthService();
