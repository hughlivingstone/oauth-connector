import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { AdminRole } from "../api/types";
import { titleCase } from "../lib/format";

export function StatusBadge({ status }: { status: string }) {
  const tone = statusTone(status);
  return <span className={`status-badge ${tone}`}>{titleCase(status)}</span>;
}

export function RolePill({ role }: { role: AdminRole }) {
  return <span className={`role-pill role-${role.toLowerCase()}`}>{titleCase(role)}</span>;
}

export function Chip({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

export function PageHeader({
  title,
  description,
  actions,
  meta
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-heading-copy">
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
        {meta ? <div className="page-header-meta">{meta}</div> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`toggle ${checked ? "on" : ""}`}
      aria-pressed={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
      <span>{label}</span>
    </button>
  );
}

export function Segment<T extends string>({
  value,
  options,
  onChange,
  ariaLabel
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="segment" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          className={option.value === value ? "active" : ""}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function StatCard({
  label,
  value,
  detail,
  icon,
  tone = "neutral"
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
}) {
  return (
    <section className={`stat-card stat-card-${tone}`}>
      <div className="stat-card-top">
        <span>{label}</span>
        {icon ? <span className="stat-card-icon">{icon}</span> : null}
      </div>
      <strong>{value}</strong>
      {detail ? <small>{detail}</small> : null}
    </section>
  );
}

export function Button({
  children,
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
}) {
  return (
    <button type="button" className={`button ${variant}`} {...props}>
      {children}
    </button>
  );
}

function statusTone(status: string): string {
  if (["ACTIVE", "ACCEPTED"].includes(status)) {
    return "success";
  }
  if (["REVOKED", "DISABLED", "DELETED", "EXPIRED"].includes(status)) {
    return "muted";
  }
  if (["RECONNECT_REQUIRED", "REFRESH_FAILED_RETRYABLE"].includes(status)) {
    return "warning";
  }
  return "neutral";
}
