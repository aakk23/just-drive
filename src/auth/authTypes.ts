export type AccountState = 'guest' | 'authenticated' | 'offline_authenticated' | 'signing_out';

export interface AuthUserSummary {
  id: string;
  email: string | null;
  displayName: string | null;
}

export interface AuthSnapshot {
  state: AccountState;
  configured: boolean;
  user: AuthUserSummary | null;
  initializing: boolean;
}
