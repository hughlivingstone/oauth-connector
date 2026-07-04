import { FormEvent, useEffect, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { api } from "../api/client";
import type { AdminInvite, AdminRole } from "../api/types";
import { Modal } from "../components/Modal";
import { Reveal } from "../components/Reveal";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, PageHeader, RolePill, StatusBadge } from "../components/primitives";
import { formatDateTime } from "../lib/format";

export function AdminInvitesPage() {
  const { showToast } = useToast();
  const [invites, setInvites] = useState<AdminInvite[]>([]);
  const [role, setRole] = useState<AdminRole>("EDITOR");
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listAdminInvites();
      setInvites(result.invites);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load invites");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const result = await api.createAdminInvite(role);
      setCreatedLink(result.inviteLink);
      showToast("Invite created", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to create invite", "error");
    }
  };

  const revoke = async (invite: AdminInvite) => {
    try {
      await api.revokeAdminInvite(invite.id);
      showToast("Invite revoked", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to revoke invite", "error");
    }
  };

  if (loading) {
    return <LoadingState label="Loading invite links" />;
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
        title="Invite links"
        description="Single-use, role-based links for granting admin console access."
        meta={<span className="result-count">{invites.length} links</span>}
        actions={
          <div className="toolbar-actions">
            <Button variant="secondary" onClick={() => void load()}>
              <RefreshCw size={15} aria-hidden="true" />
              Refresh
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={15} aria-hidden="true" />
              Create invite
            </Button>
          </div>
        }
      />
      <Table
        rows={invites}
        getRowKey={(invite) => invite.id}
        emptyTitle="No invites"
        emptyMessage="Create an invite link to grant console access."
        columns={[
          {
            key: "for",
            header: "For",
            render: () => "Any email - open link"
          },
          {
            key: "role",
            header: "Role",
            render: (invite) => <RolePill role={invite.role} />
          },
          {
            key: "token",
            header: "Invite",
            render: (invite) => <code>{invite.id}</code>
          },
          {
            key: "expires",
            header: "Expires",
            render: (invite) => formatDateTime(invite.expiresAt)
          },
          {
            key: "status",
            header: "Status",
            render: (invite) => <StatusBadge status={invite.status} />
          },
          {
            key: "actions",
            header: "",
            className: "actions-cell",
            render: (invite) =>
              invite.status === "ACTIVE" ? (
                <Button variant="ghost" onClick={() => void revoke(invite)}>
                  Revoke
                </Button>
              ) : null
          }
        ]}
      />

      <Modal
        open={createOpen}
        title="Create invite"
        onClose={() => {
          setCreateOpen(false);
          setCreatedLink(null);
        }}
        footer={
          createdLink ? (
            <Button
              onClick={() => {
                setCreateOpen(false);
                setCreatedLink(null);
              }}
            >
              Done
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="create-invite-form">
                Create
              </Button>
            </>
          )
        }
      >
        {createdLink ? (
          <div className="page-stack compact">
            <p className="muted-line">Copy this invite link now. The raw token is not stored.</p>
            <Reveal value={createdLink} label="invite link" />
          </div>
        ) : (
          <form id="create-invite-form" className="form-grid" onSubmit={create}>
            <label>
              <span>Role</span>
              <select value={role} onChange={(event) => setRole(event.target.value as AdminRole)}>
                <option value="ADMIN">ADMIN</option>
                <option value="EDITOR">EDITOR</option>
                <option value="VIEWER">VIEWER</option>
              </select>
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
}
