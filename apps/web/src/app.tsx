import { Navigate, Route, Routes } from "react-router";

import { GuestOnlyRoute, ProtectedRoute } from "@/components/auth/route-guards";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { DashboardPage } from "@/pages/dashboard";
import { DeploymentsPage } from "@/pages/deployments";
import { DocsPage } from "@/pages/docs";
import { DomainsPage } from "@/pages/domains";
import { LoginPage } from "@/pages/login";
import { LogsPage } from "@/pages/logs";
import { MarketplacePage } from "@/pages/marketplace";
import { NotFoundPage } from "@/pages/not-found";
import { ProjectDetailPage } from "@/pages/project-detail";
import { ProjectsPage } from "@/pages/projects";
import { SettingsPage } from "@/pages/settings";
import { SetupPage } from "@/pages/setup";
import { SupportPage } from "@/pages/support";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />

      <Route
        path="/login"
        element={
          <GuestOnlyRoute mode="login">
            <LoginPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/setup"
        element={
          <GuestOnlyRoute mode="setup">
            <SetupPage />
          </GuestOnlyRoute>
        }
      />

      <Route
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:id" element={<ProjectDetailPage />} />
        <Route path="/deployments" element={<DeploymentsPage />} />
        <Route path="/marketplace" element={<MarketplacePage />} />
        <Route path="/domains" element={<DomainsPage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/docs" element={<DocsPage />} />
        <Route path="/support" element={<SupportPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
