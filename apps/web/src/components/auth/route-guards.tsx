import { type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { CircleNotch, Warning } from "@phosphor-icons/react";

import { useAuth } from "@/lib/auth-context";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, needsSetup, isLoading, authError, refresh } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <FullScreenSpinner label="Authenticating" />;
  }

  if (authError) {
    return <FullScreenAuthError message={authError} onRetry={refresh} />;
  }

  if (needsSetup) {
    return <Navigate to="/setup" replace />;
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: `${location.pathname}${location.search}${location.hash}`,
        }}
      />
    );
  }

  return <>{children}</>;
}

export function GuestOnlyRoute({
  children,
  mode,
}: {
  children: ReactNode;
  mode: "login" | "setup";
}) {
  const { user, needsSetup, isLoading, authError, refresh } = useAuth();

  if (isLoading) {
    return <FullScreenSpinner label="Authenticating" />;
  }

  if (authError) {
    return <FullScreenAuthError message={authError} onRetry={refresh} />;
  }

  if (mode === "login" && needsSetup) {
    return <Navigate to="/setup" replace />;
  }

  if (mode === "setup" && !needsSetup) {
    return <Navigate to={user ? "/dashboard" : "/login"} replace />;
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

function FullScreenSpinner({ label }: { label: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
      <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em]">
        <CircleNotch size={14} className="animate-spin" />
        {label}
      </span>
    </div>
  );
}

function FullScreenAuthError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => Promise<void>;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <div className="flex size-9 items-center justify-center rounded-md border border-destructive/40 bg-destructive/10 text-destructive">
          <Warning size={18} weight="fill" />
        </div>
        <div>
          <h1 className="text-base font-semibold">API connection failed</h1>
          <p className="mt-1 text-sm text-muted-foreground">{message}</p>
        </div>
        <button
          type="button"
          onClick={() => void onRetry()}
          className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
        >
          Retry
        </button>
      </div>
    </div>
  );
}
