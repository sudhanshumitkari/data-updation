export interface User {
  id: string;
  name: string;
  email: string;
  picture?: string;
  provider: 'google' | 'email';
  createdAt?: number;
  lastLogin?: number;
}

export type GoogleUser = User;

export interface AuthSession {
  token: string;
  expiresAt: number;
}

export interface AuthResponse {
  status: string;
  message?: string;
  user?: User;
  token?: string;
  expiresAt?: number;
  reset_token?: string;
  reset_link?: string;
}

export type AuthView = 'login' | 'signup' | 'forgot-password' | 'reset-password';

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error?: string | null;
}
