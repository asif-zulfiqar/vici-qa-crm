// Call detail (R8) in a drawer: the call's fields, the player, and the other calls to the same
// phone number (newest first, at most 50). A second tab shows the lead's history (Task 05).
// The open call is `?call=<recordingId>` in the URL, so a copied link opens the same call.
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CallDetailResponse, CallItem } from "@vici/shared";
import { OutcomeBadge } from "@/components/badges";
import { CallPlayer } from "@/components/call-player";
import { DataTable } from "@/components/data-table";
import { ErrorState, Spinner } from "@/components/page-state";
import { TimeCell } from "@/components/time-cell";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCan } from "@/hooks/use-can";
import { ApiRequestError, api } from "@/lib/api";
import type { Column } from "@/lib/columns";
import { formatDateEt, formatEtPkt, formatLength } from "@/lib/time";
import { AgentLink } from "@/components/agent-link";
import { LeadCell, StatusCell } from "./call-cells";
import { LeadHistory } from "./lead-history";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

const otherColumns: Column<CallItem>[] = [
  { id: "time", header: "Time", cell: (c) => <TimeCell value={c.startedAt} /> },
  { id: "agent", header: "Agent", cell: (c) => c.vicidialUser },
  { id: "length", header: "Length", align: "right", cell: (c) => formatLength(c.durationSec) },
  { id: "status", header: "Status", cell: (c) => <StatusCell call={c} /> },
  { id: "outcome", header: "Outcome", cell: (c) => <OutcomeBadge outcome={c.outcome} /> },
];

export function CallDetail({ data, onOpenCall }: { data: CallDetailResponse; onOpenCall: (recordingId: string) => void }) {
  const canListen = useCan("calls.listen");
  const [tab, setTab] = useState<"call" | "lead">("call");
  const { call, otherCalls } = data;
  return (
    <div className="grid gap-6 px-4 pb-6">
      {canListen && (
        // A new key per call: switching calls stops the old recording and starts fresh.
        <CallPlayer key={call.recordingId} recordingId={call.recordingId} durationSec={call.durationSec} />
      )}

      {/* shadcn Tabs: the two views are tab panels, so screen readers hear "tab 1 of 2". */}
      <Tabs value={tab} onValueChange={(value) => setTab(value === "lead" ? "lead" : "call")} className="gap-6">
        <TabsList aria-label="Show">
          <TabsTrigger value="call">This call</TabsTrigger>
          <TabsTrigger value="lead">Lead history</TabsTrigger>
        </TabsList>
        <TabsContent value="lead">{tab === "lead" && <LeadHistory call={call} onOpenCall={onOpenCall} />}</TabsContent>
        <TabsContent value="call" className="grid gap-6">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Field label="Time">
              {formatDateEt(call.startedAt, true)}
              <div className="text-xs text-muted-foreground tabular-nums">{formatEtPkt(call.startedAt)}</div>
            </Field>
            <Field label="Agent">
              <AgentLink agent={{ vicidialUser: call.vicidialUser, fullName: null }} />
            </Field>
            <Field label="Phone">
              <span className="tabular-nums">{call.phone ?? "—"}</span>
            </Field>
            <Field label="Lead">
              <LeadCell call={call} />
            </Field>
            <Field label="Campaign">{call.campaignId ?? "—"}</Field>
            <Field label="List">{call.listId ?? "—"}</Field>
            <Field label="Status">
              <StatusCell call={call} />
            </Field>
            <Field label="Outcome">
              <OutcomeBadge outcome={call.outcome} />
            </Field>
            <Field label="Recording length">
              <span className="tabular-nums">{formatLength(call.durationSec)}</span>
            </Field>
            <Field label="Call length (VICIdial log)">
              <span className="tabular-nums">{formatLength(call.callLengthSec)}</span>
            </Field>
            <Field label="Hung up by">{call.hangupReason ?? "—"}</Field>
            <Field label="Recording id">
              <span className="break-all tabular-nums">{call.recordingId}</span>
            </Field>
          </dl>
          <section className="grid gap-2">
            <h3 className="type-section-title">
              Other calls to this number{" "}
              <span className="font-normal text-muted-foreground">({otherCalls.length === 50 ? "newest 50" : otherCalls.length})</span>
            </h3>
            <DataTable
              columns={otherColumns}
              rows={otherCalls}
              rowKey={(c) => c.recordingId}
              empty={call.phone ? "No other calls to this number." : "This call has no phone number."}
              onRowClick={(c) => onOpenCall(c.recordingId)}
              caption="Other calls to the same phone number"
            />
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function CallDetailSheet({
  recordingId,
  onClose,
  onOpenCall,
}: {
  recordingId: string | null;
  onClose: () => void;
  onOpenCall: (recordingId: string) => void;
}) {
  // Keep showing the last call while the drawer slides closed.
  const [lastId, setLastId] = useState(recordingId);
  if (recordingId !== null && recordingId !== lastId) setLastId(recordingId);
  const shownId = recordingId ?? lastId;

  const query = useQuery({
    queryKey: ["call", shownId],
    queryFn: ({ signal }) => api.get<CallDetailResponse>(`/calls/${encodeURIComponent(shownId ?? "")}`, { signal }),
    // Only while open; while it slides closed the cached call stays on screen.
    enabled: recordingId !== null,
  });

  const notFound = query.error instanceof ApiRequestError && query.error.status === 404;

  return (
    <Sheet
      open={recordingId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" className="w-full gap-4 overflow-x-hidden overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Call details</SheetTitle>
          <SheetDescription>
            {query.data ? `Agent ${query.data.call.vicidialUser} · ${formatEtPkt(query.data.call.startedAt)}` : "Loading the call"}
          </SheetDescription>
        </SheetHeader>
        {query.isPending && (
          <div className="px-4">
            <Spinner />
          </div>
        )}
        {query.isError && (
          <div className="px-4">
            {notFound ? (
              <ErrorState error={query.error} title="Call not found">
                <span className="text-sm">It may not exist, or it belongs to an agent outside your team.</span>
              </ErrorState>
            ) : (
              <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            )}
          </div>
        )}
        {query.data && <CallDetail key={query.data.call.recordingId} data={query.data} onOpenCall={onOpenCall} />}
      </SheetContent>
    </Sheet>
  );
}
