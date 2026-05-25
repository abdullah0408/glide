import { Navigate, Route, Routes } from "react-router";

import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { DashboardPage } from "@/pages/dashboard";
import { DeploymentsPage } from "@/pages/deployments";
import { DomainsPage } from "@/pages/domains";
import { LogsPage } from "@/pages/logs";
import { MarketplacePage } from "@/pages/marketplace";
import { NotFoundPage } from "@/pages/not-found";
import { ProjectsPage } from "@/pages/projects";
import { SettingsPage } from "@/pages/settings";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route element={<DashboardLayout />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/deployments" element={<DeploymentsPage />} />
        <Route path="/marketplace" element={<MarketplacePage />} />
        <Route path="/domains" element={<DomainsPage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
