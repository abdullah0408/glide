import { useEffect } from "react";
import { Outlet } from "react-router";

import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";

export function DashboardLayout() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <div className="flex min-h-screen bg-background text-foreground antialiased">
      <Sidebar />

      <div className="ml-60 flex min-h-screen flex-1 flex-col">
        <TopBar />

        <main className="flex-1 px-8 pb-12 pt-24">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
