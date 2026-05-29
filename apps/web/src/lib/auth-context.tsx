import { type Permission, type UserRole } from "@glide/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { ApiError, apiFetch } from "./api";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  role: UserRole;
  permissions: Permission[];
  createdAt: string;
  updatedAt: string;
};

type AuthStatus = {
  needsSetup: boolean;
  user: AuthUser | null;
};

type AuthContextValue = {
  user: AuthUser | null;
  needsSetup: boolean;
  isLoading: boolean;
  authError: string | null;
  login: (input: { email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (permission: Permission) => boolean;
  setupRoot: (input: {
    name: string;
    email: string;
    password: string;
  }) => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);

    try {
      const status = await apiFetch<AuthStatus>("/auth/status");
      setUser(status.user);
      setNeedsSetup(status.needsSetup);
      setAuthError(null);
    } catch (error) {
      setUser(null);
      setNeedsSetup(false);
      setAuthError(authStatusErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setIsLoading(true);

      const status = await loadAuthStatus();
      if (cancelled) return;

      setUser(status.user);
      setNeedsSetup(status.needsSetup);
      setAuthError(status.error);
      setIsLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback<AuthContextValue["login"]>(async (input) => {
    const result = await apiFetch<{ user: AuthUser; expiresAt: string }>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
    setUser(result.user);
    setNeedsSetup(false);
    setAuthError(null);
  }, []);

  const logout = useCallback<AuthContextValue["logout"]>(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setAuthError(null);
    }
  }, []);

  const hasPermission = useCallback<AuthContextValue["hasPermission"]>(
    (permission) =>
      user?.role === "super_admin" ||
      Boolean(user?.permissions.includes(permission)),
    [user],
  );

  const setupRoot = useCallback<AuthContextValue["setupRoot"]>(
    async (input) => {
      await apiFetch<AuthUser>("/auth/setup", {
        method: "POST",
        body: JSON.stringify(input),
      });

      await login({ email: input.email, password: input.password });
    },
    [login],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      needsSetup,
      isLoading,
      authError,
      login,
      logout,
      hasPermission,
      setupRoot,
      refresh,
    }),
    [
      user,
      needsSetup,
      isLoading,
      authError,
      login,
      logout,
      hasPermission,
      setupRoot,
      refresh,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

async function loadAuthStatus(): Promise<
  AuthStatus & { error: string | null }
> {
  try {
    const status = await apiFetch<AuthStatus>("/auth/status");
    return { ...status, error: null };
  } catch (error) {
    return {
      needsSetup: false,
      user: null,
      error: authStatusErrorMessage(error),
    };
  }
}

function authStatusErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  return "Unable to reach the Glide API";
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
}
