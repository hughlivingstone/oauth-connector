import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../api/client";
import type { AdminRole, AdminUser } from "../api/types";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, PageHeader, RolePill, StatusBadge } from "../components/primitives";
import { formatDateTime } from "../lib/format";

export function AdminUsersPage() {
  const { showToast } = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listAdminUsers();
      setUsers(result.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load admin users");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const updateRole = async (user: AdminUser, role: AdminRole) => {
    try {
      await api.updateAdminUserRole(user.id, role);
      showToast("Role updated", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to update role", "error");
    }
  };

  const disable = async (user: AdminUser) => {
    try {
      await api.disableAdminUser(user.id);
      showToast("User disabled", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to disable user", "error");
    }
  };

  if (loading) {
    return <LoadingState label="Loading admin users" />;
  }

  if (error) {
    return (
      <ErrorState
        message={error}
        action={
          <Button variant="secondary" onClick={() => void load()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Admin users"
        description="People who can sign in to this console and change broker configuration."
        meta={<span className="result-count">{users.length} users</span>}
        actions={
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </Button>
        }
      />
      <Table
        rows={users}
        getRowKey={(user) => user.id}
        columns={[
          {
            key: "user",
            header: "User",
            render: (user) => (
              <div className="cell-stack">
                <span>{user.name}</span>
                <small>{user.email}</small>
              </div>
            )
          },
          {
            key: "role",
            header: "Role",
            render: (user) => <RolePill role={user.role} />
          },
          {
            key: "status",
            header: "Status",
            render: (user) => <StatusBadge status={user.status} />
          },
          {
            key: "last",
            header: "Last active",
            render: (user) => formatDateTime(user.lastLoginAt)
          },
          {
            key: "actions",
            header: "",
            className: "actions-cell",
            render: (user) => (
              <div className="row-actions">
                <select
                  value={user.role}
                  onChange={(event) => void updateRole(user, event.target.value as AdminRole)}
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="EDITOR">EDITOR</option>
                  <option value="VIEWER">VIEWER</option>
                </select>
                {user.status === "ACTIVE" ? (
                  <Button variant="ghost" onClick={() => void disable(user)}>
                    Disable
                  </Button>
                ) : null}
              </div>
            )
          }
        ]}
      />
    </div>
  );
}
