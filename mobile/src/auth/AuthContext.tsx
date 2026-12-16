import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';

import {
  clearAuthToken,
  getCurrentUser,
  login as loginRequest,
  setAuthToken,
  setUnauthorizedHandler,
} from '../api';
import { clearAllDrafts } from '../lib/drafts';
import { resetClinicContext } from '../store/clinicContextStore';
import { getToken, removeToken, saveToken } from './tokenStorage';
import type { Role } from './routes';

export type User = {
  id: number;
  name: string;
  email: string;
  role: Role;
};

type AuthContextType = {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** Whether the adult/child profile has been created (null = unknown). */
  profileComplete: boolean | null;
  /** True after a 401 cleared the session, so sign-in can explain why. */
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<User>;
  /** Used after registration, which already returns a token. */
  signInWithToken: (token: string, user: User) => Promise<void>;
  refreshProfileStatus: () => Promise<boolean | null>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isUser(value: unknown): value is User {
  const v = value as Partial<User> | null;
  return Boolean(v?.id && v?.email && v?.role);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileComplete, setProfileComplete] = useState<boolean | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const tokenRef = useRef<string | null>(null);

  const clearSession = useCallback(async () => {
    try {
      await removeToken();
    } catch (error) {
      console.error('Unable to remove saved authentication token:', error);
    }
    clearAuthToken();
    resetClinicContext();
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    setProfileComplete(null);
    // Never leave one account's cached health data visible to the next.
    queryClient.clear();
  }, [queryClient]);

  const refreshProfileStatus = useCallback(async () => {
    try {
      const response = await getCurrentUser();
      const complete = response.data?.profile_complete === true;
      setProfileComplete(complete);
      return complete;
    } catch {
      return null;
    }
  }, []);

  // Restore the saved session when the app opens.
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const savedToken = await getToken();
        if (!savedToken || !mounted) return;
        setAuthToken(savedToken);
        tokenRef.current = savedToken;
        const response = await getCurrentUser();
        if (!mounted) return;
        const data = response.data as (User & { profile_complete?: boolean }) | null;
        if (isUser(data)) {
          setToken(savedToken);
          setUser({ id: data.id, name: data.name, email: data.email, role: data.role });
          setProfileComplete(data.profile_complete === true);
        } else {
          await clearSession();
        }
      } catch {
        // Expired token, offline, or server down: start signed out.
        if (mounted) await clearSession();
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [clearSession]);

  // Any 401 on an authenticated request ends the session.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (!tokenRef.current) return;
      setSessionExpired(true);
      void clearSession();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const establish = useCallback(async (newToken: string, newUser: User) => {
    await saveToken(newToken);
    setAuthToken(newToken);
    tokenRef.current = newToken;
    setToken(newToken);
    setUser(newUser);
    setSessionExpired(false);
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<User> => {
      const response = await loginRequest(email.trim(), password);
      const receivedToken = response.data?.token;
      const receivedUser = response.data?.user;
      if (!receivedToken || !isUser(receivedUser)) {
        throw new Error('The server returned an incomplete login response.');
      }
      queryClient.clear();
      await establish(receivedToken, receivedUser);
      return receivedUser;
    },
    [establish, queryClient]
  );

  const signInWithToken = useCallback(
    async (newToken: string, newUser: User) => {
      queryClient.clear();
      await establish(newToken, newUser);
      setProfileComplete(false);
    },
    [establish, queryClient]
  );

  const logout = useCallback(async () => {
    setSessionExpired(false);
    // Unfinished answers must not stay on a shared device.
    await clearAllDrafts().catch(() => undefined);
    await clearSession();
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(token && user),
      isLoading,
      profileComplete,
      sessionExpired,
      login,
      signInWithToken,
      refreshProfileStatus,
      logout,
    }),
    [
      user,
      token,
      isLoading,
      profileComplete,
      sessionExpired,
      login,
      signInWithToken,
      refreshProfileStatus,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return context;
}
