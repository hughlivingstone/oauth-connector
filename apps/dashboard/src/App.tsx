import { useEffect } from "react";
import { AppShell } from "./components/AppShell";
import { ForbiddenState, LoadingState } from "./components/States";
import { useAuth } from "./context/AuthContext";
import { matchTenantRoute, useRouter } from "./lib/router";
import { AdminInvitesPage } from "./pages/AdminInvitesPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { ApiKeysPage } from "./pages/ApiKeysPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { LoginPage } from "./pages/LoginPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { TenantDetailPage } from "./pages/TenantDetailPage";
import { TenantsPage } from "./pages/TenantsPage";
import { WebhookPage } from "./pages/WebhookPage";

export function App() {
  const { path, navigate } = useRouter();
  const { status, permissions } = useAuth();

  useEffect(() => {
    if (status === "anonymous" && path !== "/login") {
      navigate("/login");
    }
  }, [navigate, path, status]);

  if (status === "loading") {
    return <LoadingState label="Checking session" />;
  }

  if (path === "/login") {
    return <LoginPage />;
  }

  if (status === "anonymous") {
    return <LoadingState label="Redirecting" />;
  }

  const tenantId = matchTenantRoute(path);
  let page = tenantId ? <TenantDetailPage tenantId={tenantId} /> : null;

  if (!page) {
    switch (path) {
      case "/tenants":
        page = <TenantsPage />;
        break;
      case "/integrations":
        page = <IntegrationsPage />;
        break;
      case "/connections":
        page = <ConnectionsPage />;
        break;
      case "/api-keys":
        page = <ApiKeysPage />;
        break;
      case "/webhook":
        page = <WebhookPage />;
        break;
      case "/admin/users":
        page = permissions.canManageAdmin ? (
          <AdminUsersPage />
        ) : (
          <ForbiddenState message="Managing console users requires the ADMIN role." />
        );
        break;
      case "/admin/invites":
        page = permissions.canManageAdmin ? (
          <AdminInvitesPage />
        ) : (
          <ForbiddenState message="Managing invite links requires the ADMIN role." />
        );
        break;
      default:
        page = <TenantsPage />;
        break;
    }
  }

  return <AppShell>{page}</AppShell>;
}
