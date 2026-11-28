// Small cells shared by the call list and the call detail drawer.
import type { CallItem } from "@vici/shared";

/** Lead id, or "hidden" when the API masked it (no calls.view_pii). Never unmasked here. */
export function LeadCell({ call }: { call: Pick<CallItem, "leadId" | "leadMasked"> }) {
  if (call.leadMasked) return <span className="text-muted-foreground">hidden</span>;
  return <span className="tabular-nums">{call.leadId ?? "—"}</span>;
}

/** VICIdial status code with its name below (e.g. GVM / Gatekeeper voicemail). */
export function StatusCell({ call }: { call: Pick<CallItem, "status" | "statusName"> }) {
  if (!call.status) {
    return (
      <span className="text-muted-foreground" title="The sync has not found this call's disposition yet">
        not yet
      </span>
    );
  }
  return (
    <div className="leading-tight">
      <div className="font-medium">{call.status}</div>
      {call.statusName && call.statusName !== call.status && (
        <div className="text-xs text-muted-foreground">{call.statusName}</div>
      )}
    </div>
  );
}
