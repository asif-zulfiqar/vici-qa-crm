// Lead history (Task 05, calls.view), inside the call drawer: the lead's fields, how often it
// was dialed, first vs latest disposition, total talk vs the latest call's talk, the callback,
// and every call to it (newest first). With the lead id: GET /api/leads/:leadId. Without it
// (masked, no calls.view_pii): GET /api/calls/:recordingId/lead, so the id is never needed.
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CallItem, LeadCall, LeadInfo, LeadResponse } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { OutcomeBadge } from "@/components/badges";
import { DataTable } from "@/components/data-table";
import { ErrorState, Spinner } from "@/components/page-state";
import { TimeCell } from "@/components/time-cell";
import { api } from "@/lib/api";
import type { Column } from "@/lib/columns";
import { formatDuration, formatLength, formatStamp } from "@/lib/time";
import { StatusCell } from "./call-cells";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

const dash = <span className="text-muted-foreground">—</span>;
const hidden = <span className="text-muted-foreground">hidden</span>;

/** A personal field: "hidden" when the API masked it, "—" when empty. */
function pii(lead: LeadInfo, value: string | null): ReactNode {
  if (value) return value;
  return lead.piiMasked ? hidden : dash;
}

/** An ISO time as ET · PKT; anything else (VICIdial text) as it came. */
function moment(value: string | null): ReactNode {
  if (!value) return dash;
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? formatStamp(value) : value;
}

function statusText(code: string | null, lead: LeadInfo | null): string {
  if (!code) return "—";
  return lead?.status === code && lead.statusName && lead.statusName !== code ? `${code} (${lead.statusName})` : code;
}

const callColumns: Column<LeadCall>[] = [
  { id: "time", header: "Time", cell: (c) => <TimeCell value={c.callDate} /> },
  { id: "agent", header: "Agent", cell: (c) => <AgentLink agent={{ vicidialUser: c.vicidialUser, fullName: null }} /> },
  { id: "status", header: "Status", cell: (c) => <StatusCell call={c} /> },
  { id: "outcome", header: "Outcome", cell: (c) => <OutcomeBadge outcome={c.outcome} /> },
  { id: "length", header: "Length", align: "right", cell: (c) => formatLength(c.lengthSec) },
  { id: "hangup", header: "Hung up by", cell: (c) => c.hangupReason ?? dash },
];

function Summary({ data }: { data: LeadResponse }) {
  const lead = data.lead;
  const changed = data.firstStatus !== null && data.latestStatus !== null && data.firstStatus !== data.latestStatus;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-4">
      <Field label="Times dialed">{data.timesDialed.toLocaleString("en-US")}</Field>
      <Field label="First → latest status">
        <span className={changed ? "font-medium" : undefined}>
          {statusText(data.firstStatus, lead)} → {statusText(data.latestStatus, lead)}
        </span>
      </Field>
      <Field label="Total talk">
        <span className="tabular-nums">{formatDuration(data.totalTalkSec)}</span>
      </Field>
      <Field label="Latest call's talk">
        <span className="tabular-nums">{formatLength(data.latestCallTalkSec)}</span>
      </Field>
    </dl>
  );
}

function LeadFields({ lead }: { lead: LeadInfo }) {
  const name = [lead.firstName, lead.lastName].filter(Boolean).join(" ");
  const address = [lead.address1, lead.address2].filter(Boolean).join(", ");
  const place = [lead.city, lead.state, lead.postalCode].filter(Boolean).join(", ");
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      <Field label="Name">{pii(lead, name || null)}</Field>
      <Field label="Phone">
        <span className="tabular-nums">{lead.phone ?? dash}</span>
      </Field>
      <Field label="Lead id">{lead.leadId ? <span className="tabular-nums">{lead.leadId}</span> : lead.piiMasked ? hidden : dash}</Field>
      <Field label="List">{lead.listId ?? dash}</Field>
      <Field label="Lead status">{lead.status ? statusText(lead.status, lead) : dash}</Field>
      <Field label="City, state">{place || dash}</Field>
      <Field label="Address">{pii(lead, address || null)}</Field>
      <Field label="Email">{pii(lead, lead.email)}</Field>
      <Field label="Vendor lead code">{lead.vendorLeadCode ?? dash}</Field>
      <Field label="Source">{lead.sourceId ?? dash}</Field>
      <Field label="Called count (VICIdial)">{lead.calledCount ?? dash}</Field>
      <Field label="Last call (VICIdial)">{moment(lead.lastLocalCallTime)}</Field>
      <Field label="Entry date">{moment(lead.entryDate)}</Field>
    </dl>
  );
}

export function LeadHistory({ call, onOpenCall }: { call: CallItem; onOpenCall: (recordingId: string) => void }) {
  const path =
    call.leadId && !call.leadMasked
      ? `/leads/${encodeURIComponent(call.leadId)}`
      : `/calls/${encodeURIComponent(call.recordingId)}/lead`;
  const query = useQuery({
    queryKey: ["lead", path],
    queryFn: ({ signal }) => api.get<LeadResponse>(path, { signal }),
  });

  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorState error={query.error} title="Could not load the lead" onRetry={() => void query.refetch()} />;

  const data = query.data;
  return (
    <div className="grid gap-5">
      <Summary data={data} />

      {data.lead ? (
        <LeadFields lead={data.lead} />
      ) : (
        <p className="text-sm text-muted-foreground">
          This lead is not in our database yet. The worker reads it with the next calls sync.
        </p>
      )}

      <section className="grid gap-1">
        <h3 className="type-section-title">Callback</h3>
        {data.callback ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Field label="Callback time">{formatStamp(data.callback.callbackAt)}</Field>
            <Field label="Agent">{data.callback.vicidialUser ?? "anyone"}</Field>
            <Field label="Status">{data.callback.status ?? dash}</Field>
            <Field label="Comments">{data.callback.comments ?? (data.lead?.piiMasked ? hidden : dash)}</Field>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">No callback.</p>
        )}
      </section>

      <section className="grid gap-2">
        <h3 className="type-section-title">
          Calls to this lead <span className="font-normal text-muted-foreground">({data.calls.length})</span>
        </h3>
        <DataTable
          columns={callColumns}
          rows={data.calls}
          rowKey={(c) => `${c.callDate}|${c.vicidialUser}|${c.recordingId ?? ""}`}
          empty="No calls in VICIdial's call log for this lead yet."
          onRowClick={(c) => {
            if (c.recordingId) onOpenCall(c.recordingId);
          }}
          isSelected={(c) => c.recordingId === call.recordingId}
          rowClassName={(c) => (c.recordingId ? undefined : "cursor-default")}
          caption="Every call to this lead, newest first"
        />
        <p className="text-xs text-muted-foreground">Click a call with a recording to open it.</p>
      </section>
    </div>
  );
}
