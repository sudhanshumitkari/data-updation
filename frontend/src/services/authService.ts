import type { GoogleUser } from '../types/auth';

type AuthListener = (user: GoogleUser | null) => void;

class AuthService {
  private user: GoogleUser | null = null;
  private listeners: Set<AuthListener> = new Set();
  private broadcastChannel: BroadcastChannel | null = null;
  private scriptLoadingPromise: Promise<void> | null = null;

  constructor() {
    this.loadUserFromStorage();
    this.setupBroadcastChannel();
  }

  private loadUserFromStorage() {
    try {
      const stored = localStorage.getItem('google_user');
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
        this.broadcastChannel = new BroadcastChannel('trading_auth_channel');
        this.broadcastChannel.onmessage = (event) => {
          if (event.data?.type === 'AUTH_CHANGE') {
            this.user = event.data.user || null;
            this.notifyListeners();
          }
        };
      } catch (err) {
        console.warn('BroadcastChannel not supported or error:', err);
      }
    }
  }

  public getUser(): GoogleUser | null {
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
    // Emit current user immediately
    listener(this.user);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    this.listeners.forEach((listener) => {
      try {
        listener(this.user);
      } catch (e) {
        console.error('Error in auth listener:', e);
      }
    });
  }

  public setUser(user: GoogleUser | null) {
    this.user = user;
    if (user) {
      localStorage.setItem('google_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('google_user');
    }

    this.notifyListeners();

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'AUTH_CHANGE',
          user: this.user,
        });
      } catch {}
    }
  }

  /**
   * Instant 1-Click Login via Gmail address.
   * NO API key or OAuth setup needed!
   */
  public loginWithEmail(email: string, name?: string): GoogleUser {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = (name && name.trim()) || cleanEmail.split('@')[0];
    const initial = cleanName.charAt(0).toUpperCase() || 'U';

    // Generates a nice colorful SVG data URI avatar
    const colors = ['#4285F4', '#EA4335', '#FBBC05', '#34A853', '#8B5CF6', '#EC4899'];
    const colorIndex = Math.abs(cleanEmail.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)) % colors.length;
    const bg = colors[colorIndex];
    const picture = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="${encodeURIComponent(bg)}"/><text x="50%" y="54%" font-family="Arial,sans-serif" font-weight="bold" font-size="34" fill="%23ffffff" dominant-baseline="middle" text-anchor="middle">${initial}</text></svg>`;

    const user: GoogleUser = {
      id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: cleanName,
      email: cleanEmail,
      picture,
      loginTime: Date.now(),
      provider: 'google',
    };

    this.setUser(user);
    return user;
  }

  /**
   * Decodes JWT credential returned by Google Identity Services.
   */
  public loginWithCredential(jwtCredential: string): GoogleUser {
    try {
      const parts = jwtCredential.split('.');
      if (parts.length < 2) {
        throw new Error('Invalid JWT format');
      }
      const payloadBase64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payloadJson = decodeURIComponent(
        atob(payloadBase64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const payload = JSON.parse(payloadJson);

      const user: GoogleUser = {
        id: payload.sub || `usr_${Date.now()}`,
        name: payload.name || payload.given_name || payload.email?.split('@')[0] || 'Google User',
        email: payload.email || '',
        picture: payload.picture,
        loginTime: Date.now(),
        provider: 'google',
      };

      this.setUser(user);
      return user;
    } catch (err) {
      console.error('Failed to parse Google JWT credential:', err);
      throw err;
    }
  }

  public logout() {
    this.setUser(null);
  }

  public getGoogleClientId(): string {
    return (
      localStorage.getItem('google_client_id') ||
      (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID ||
      ''
    );
  }

  public setGoogleClientId(clientId: string) {
    if (clientId && clientId.trim()) {
      localStorage.setItem('google_client_id', clientId.trim());
    } else {
      localStorage.removeItem('google_client_id');
    }
  }

  public loadGsiScript(): Promise<void> {
    if (typeof window === 'undefined') return Promise.resolve();
    if ((window as any).google?.accounts?.id) {
      return Promise.resolve();
    }
    if (this.scriptLoadingPromise) {
      return this.scriptLoadingPromise;
    }

    this.scriptLoadingPromise = new Promise((resolve, reject) => {
      const existing = document.getElementById('google-gsi-script');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Failed to load Google GSI script')));
        return;
      }

      const script = document.createElement('script');
      script.id = 'google-gsi-script';
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load Google GSI script'));
      document.head.appendChild(script);
    });

    return this.scriptLoadingPromise;
  }

  public async initializeGsi(callback: (user: GoogleUser) => void) {
    const clientId = this.getGoogleClientId();
    if (!clientId) return;

    try {
      await this.loadGsiScript();
      if ((window as any).google?.accounts?.id) {
        (window as any).google.accounts.id.initialize({
          client_id: clientId,
          callback: (response: any) => {
            if (response.credential) {
              const u = this.loginWithCredential(response.credential);
              callback(u);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
      }
    } catch (err) {
      console.warn('Could not initialize Google Identity Services:', err);
    }
  }

  public renderGoogleButton(
    container: HTMLElement,
    callback: (user: GoogleUser) => void,
    options?: any
  ) {
    const clientId = this.getGoogleClientId();
    if (!clientId) return;

    this.initializeGsi(callback).then(() => {
      if ((window as any).google?.accounts?.id && container) {
        (window as any).google.accounts.id.renderButton(container, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: 'signin_with',
          logo_alignment: 'left',
          width: 280,
          ...options,
        });
      }
    });
  }
}

export const authService = new AuthService();
