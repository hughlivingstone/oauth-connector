import {
  Cable,
  ChevronRight,
  DatabaseZap,
  KeyRound,
  LogOut,
  Moon,
  PlugZap,
  Send,
  ShieldCheck,
  Sun,
  Users,
  UserPlus,
  Webhook
} from "lucide-react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { useTheme } from "../context/ThemeContext";
import { Link, useRouter } from "../lib/router";
import { shortId } from "../lib/format";
import { RolePill } from "./primitives";

interface NavItem {
  to: string;
  label: string;
  icon: typeof DatabaseZap;
  adminOnly?: boolean;
}

const navItems: NavItem[] = [
  { to: "/tenants", label: "Tenants", icon: DatabaseZap },
  { to: "/integrations", label: "Integrations", icon: PlugZap },
  { to: "/connections", label: "Connections", icon: Cable },
  { to: "/api-keys", label: "API Keys", icon: KeyRound },
  { to: "/webhook", label: "Webhook", icon: Webhook },
  { to: "/admin/users", label: "Admin Users", icon: Users, adminOnly: true },
  { to: "/admin/invites", label: "Invites", icon: UserPlus, adminOnly: true }
];

export function AppShell({ children }: { children: ReactNode }) {
  const { path, navigate } = useRouter();
  const { logout, session, permissions } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const {
    tenants,
    selectedTenantId,
    selectedTenant,
    setSelectedTenantId,
    loading: tenantsLoading
  } = useTenants();

  const page = navItems.find((item) => activePath(path, item.to));

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <Link to="/tenants" className="brand">
          <span className="brand-mark">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
          <span>
            <strong>OAuth Vault</strong>
            <small>Admin</small>
          </span>
        </Link>
        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            const locked = item.adminOnly && !permissions.canManageAdmin;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`nav-item ${activePath(path, item.to) ? "active" : ""} ${
                  locked ? "locked" : ""
                }`}
                title={locked ? "Requires ADMIN role" : item.label}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{item.label}</span>
                {locked ? <small>Admin</small> : null}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <div className="session-card">
            <span>{session?.user?.name ?? "Admin key"}</span>
            <small>{session?.user?.email ?? "Authenticated with admin API key"}</small>
            {session ? <RolePill role={session.role} /> : null}
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div>
            <div className="breadcrumbs">
              <span>Dashboard</span>
              <ChevronRight size={14} aria-hidden="true" />
              <span>{page?.label ?? routeTitle(path)}</span>
            </div>
            <h1>{page?.label ?? routeTitle(path)}</h1>
          </div>
          <div className="topbar-actions">
            <label className="tenant-select">
              <span>Tenant</span>
              <select
                value={selectedTenantId}
                disabled={tenantsLoading || tenants.length === 0}
                onChange={(event) => setSelectedTenantId(event.target.value)}
              >
                {tenants.length === 0 ? (
                  <option value="">No tenants</option>
                ) : (
                  tenants.map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name || shortId(tenant.id)}
                    </option>
                  ))
                )}
              </select>
            </label>
            <div className="selected-tenant">
              <span>{selectedTenant?.name || "Selected tenant"}</span>
              <small>{selectedTenant ? shortId(selectedTenant.id) : "None"}</small>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? (
                <Sun size={16} aria-hidden="true" />
              ) : (
                <Moon size={16} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={handleLogout}
              aria-label="Log out"
            >
              <LogOut size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="page-main">{children}</main>
      </div>
    </div>
  );
}

function activePath(path: string, to: string): boolean {
  if (to === "/tenants") {
    return path === "/tenants" || path.startsWith("/tenants/");
  }
  return path === to;
}

function routeTitle(path: string): string {
  if (path.startsWith("/tenants/")) {
    return "Tenant Detail";
  }
  if (path === "/login") {
    return "Login";
  }
  return path
    .split("/")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
