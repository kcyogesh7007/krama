import type {
  AcceptInviteInput,
  AuthResponse,
  AuthUser,
  LoginInput,
  Permission,
  SignupInput,
} from '@krama/shared';
import { can } from '@krama/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { api, refreshSession, session } from './api';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  | { status: 'authenticated'; user: AuthUser };

interface AuthContextValue {
  state: AuthState;
  login(input: LoginInput): Promise<void>;
  signup(input: SignupInput): Promise<void>;
  acceptInvite(input: AcceptInviteInput): Promise<void>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });
  const queryClient = useQueryClient();

  const signedIn = useCallback((res: AuthResponse) => {
    session.set(res.accessToken);
    setState({ status: 'authenticated', user: res.user });
  }, []);

  const signedOut = useCallback(() => {
    session.set(null);
    queryClient.clear(); // never show one user's cached data to the next
    setState({ status: 'anonymous', user: null });
  }, [queryClient]);

  // On page load, the httpOnly refresh cookie (if any) gets us a fresh access token.
  useEffect(() => {
    session.onEnded(signedOut);
    void refreshSession().then((res) => (res ? signedIn(res) : signedOut()));
  }, [signedIn, signedOut]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      login: async (input) =>
        signedIn(
          await api<AuthResponse>('/auth/login', { method: 'POST', body: input, noRetry: true }),
        ),
      signup: async (input) =>
        signedIn(
          await api<AuthResponse>('/auth/signup', { method: 'POST', body: input, noRetry: true }),
        ),
      acceptInvite: async (input) =>
        signedIn(
          await api<AuthResponse>('/auth/accept-invite', {
            method: 'POST',
            body: input,
            noRetry: true,
          }),
        ),
      logout: async () => {
        await api('/auth/logout', { method: 'POST', noRetry: true }).catch(() => undefined);
        signedOut();
      },
    }),
    [state, signedIn, signedOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** The signed-in user. Only call this inside protected routes. */
export function useUser(): AuthUser {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('useUser called without a signed-in user');
  return state.user;
}

/** UI gating from the same permission matrix the API enforces. The API still has the final say. */
export function useCan(permission: Permission): boolean {
  const { state } = useAuth();
  return state.status === 'authenticated' && can(state.user.role, permission);
}
