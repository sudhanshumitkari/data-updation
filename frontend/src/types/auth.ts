export interface GoogleUser {
  id: string;
  name: string;
  email: string;
  picture?: string;
  loginTime: number;
  provider?: 'google' | 'custom';
}

export interface AuthState {
  user: GoogleUser | null;
  isAuthenticated: boolean;
  googleClientId?: string;
}
