import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, registerUnauthorizedHandler, setApiAuthToken } from '../services/api';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  hasUsers: boolean;
  isAuthModalOpen: boolean;
  authNotice: string | null;
  openAuthModal: (notice?: string) => void;
  closeAuthModal: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hasUsers, setHasUsers] = useState<boolean>(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ hasUsers: boolean }>('/auth/status')
      .then((res) => setHasUsers(res.data.hasUsers))
      .catch(() => setHasUsers(true));

    registerUnauthorizedHandler(() => {
      setAuthNotice('Sign in or create an analyst account to apply changes.');
      setIsAuthModalOpen(true);
    });
  }, []);

  const openAuthModal = (notice?: string) => {
    setAuthNotice(notice ?? null);
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
    setAuthNotice(null);
  };

  const login = async (email: string, password: string) => {
    const res = await api.post<{ token: string; user: AuthUser }>('/auth/login', {
      email,
      password,
    });
    setApiAuthToken(res.data.token);
    setUser(res.data.user);
    setHasUsers(true);
    closeAuthModal();
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await api.post<{ token: string; user: AuthUser }>('/auth/register', {
      name,
      email,
      password,
    });
    setApiAuthToken(res.data.token);
    setUser(res.data.user);
    setHasUsers(true);
    closeAuthModal();
  };

  const logout = () => {
    setApiAuthToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        hasUsers,
        isAuthModalOpen,
        authNotice,
        openAuthModal,
        closeAuthModal,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
