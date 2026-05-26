import type { ReactNode } from "react";

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-background p-6 text-foreground antialiased md:p-10">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
