import { AlertTriangle, Ban, Loader2, Search } from "lucide-react";
import type { ReactNode } from "react";

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <div className="state-panel">
      <Loader2 className="spin" size={22} aria-hidden="true" />
      <strong>{label}</strong>
    </div>
  );
}

export function ErrorState({
  title = "Request failed",
  message,
  action
}: {
  title?: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-panel error">
      <AlertTriangle size={22} aria-hidden="true" />
      <strong>{title}</strong>
      <span>{message}</span>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  message,
  action
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-panel">
      <Search size={22} aria-hidden="true" />
      <strong>{title}</strong>
      <span>{message}</span>
      {action}
    </div>
  );
}

export function ForbiddenState({
  message = "Your admin role does not allow this action."
}: {
  message?: string;
}) {
  return (
    <div className="state-panel">
      <Ban size={22} aria-hidden="true" />
      <strong>Forbidden</strong>
      <span>{message}</span>
    </div>
  );
}
