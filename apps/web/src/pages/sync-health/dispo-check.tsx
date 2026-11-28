// Sync health additions (Task 05): the disposition check (VICIdial's own count per status vs
// the calls in our database, today and yesterday) and today's live floor gaps (over 2 minutes
// without a successful live floor run: pauses and timelines are missing there).
import type { DispoCheckDay, DispoCheckRow, SnapshotGap, SyncHealthResponse } from "@vici/shared";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { TimeCell } from "@/components/time-cell";
import type { Column } from "@/lib/columns";
import { signed } from "@/lib/sync";
import { formatDay, formatLength, formatStamp } from "@/lib/time";

const dispoColumns: Column<DispoCheckRow>[] = [
  {
    id: "status",
    header: "Status",
    cell: (r) => (
      <div className="leading-tight">
        <div className="font-medium">{r.status}</div>
        {r.statusName && r.statusName !== r.status && <div className="text-xs text-muted-foreground">{r.statusName}</div>}
      </div>
    ),
    exportValue: (r) => r.status,
  },
  { id: "name", header: "Name", exportOnly: true, cell: (r) => r.statusName, exportValue: (r) => r.statusName },
  { id: "vicidial", header: "VICIdial", align: "right", cell: (r) => r.vicidial.toLocaleString("en-US"), exportValue: (r) => r.vicidial },
  { id: "ours", header: "Ours", align: "right", cell: (r) => r.ours.toLocaleString("en-US"), exportValue: (r) => r.ours },
  { id: "difference", header: "Difference", align: "right", cell: (r) => signed(r.difference), exportValue: (r) => signed(r.difference) },
  {
    id: "ok",
    header: "Check",
    cell: (r) =>
      r.ok ? (
        <span className="text-muted-foreground">ok</span>
      ) : (
        <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
          <TriangleAlert className="size-3.5" aria-hidden />
          differs
        </span>
      ),
    exportValue: (r) => (r.ok ? "ok" : "differs"),
  },
];

const gapColumns: Column<SnapshotGap>[] = [
  { id: "start", header: "From", cell: (g) => <TimeCell value={g.start} withSeconds />, exportValue: (g) => formatStamp(g.start) },
  { id: "end", header: "To", cell: (g) => <TimeCell value={g.end} withSeconds />, exportValue: (g) => formatStamp(g.end) },
  { id: "length", header: "Length", align: "right", cell: (g) => formatLength(g.seconds), exportValue: (g) => formatLength(g.seconds) },
];

function DayCheck({ day }: { day: DispoCheckDay }) {
  return (
    <section className="grid gap-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          {formatDay(day.day)}
          {!day.available ? (
            <span className="font-normal text-muted-foreground">No counts from VICIdial for this day yet.</span>
          ) : day.ok ? (
            <span className="inline-flex items-center gap-1 font-normal text-emerald-700 dark:text-emerald-300">
              <CircleCheck className="size-4" aria-hidden />
              Counts match
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-normal text-rose-700 dark:text-rose-300">
              <TriangleAlert className="size-4" aria-hidden />
              Some statuses differ
            </span>
          )}
        </h3>
        <ExportButtons
          title={`Disposition check ${day.day}`}
          fileBase="dispo-check"
          columns={dispoColumns}
          rows={day.rows}
          subtitle={`${formatDay(day.day)} (ET): VICIdial's count per status vs the calls in our database`}
          range={{ from: day.day, to: day.day }}
        />
      </div>
      {day.available && (
        <DataTable
          columns={dispoColumns}
          rows={day.rows}
          rowKey={(r) => r.status}
          rowClassName={(r) => (r.ok ? undefined : "bg-rose-50/60 dark:bg-rose-950/20")}
          empty="No calls on this day."
          caption={`Disposition check for ${day.day}`}
        />
      )}
    </section>
  );
}

export function DispoCheckSection({ health }: { health: SyncHealthResponse }) {
  return (
    <section className="grid gap-4">
      <div className="grid gap-0.5">
        <h2 className="text-base font-semibold">Disposition check</h2>
        <p className="text-sm text-muted-foreground">
          Calls per status: VICIdial&apos;s own report vs our database. A status differs when it is off by more than 5% and more
          than 3 calls.
        </p>
      </div>
      {health.dispoCheck === undefined ? (
        <p className="text-sm text-muted-foreground">The API does not send the disposition check yet.</p>
      ) : health.dispoCheck.length === 0 ? (
        <p className="text-sm text-muted-foreground">No days to check yet.</p>
      ) : (
        health.dispoCheck.map((day) => <DayCheck key={day.day} day={day} />)
      )}
    </section>
  );
}

export function SnapshotGapsSection({ health }: { health: SyncHealthResponse }) {
  return (
    <section className="grid gap-2">
      <div className="grid gap-0.5">
        <h2 className="text-base font-semibold">Live floor gaps today</h2>
        <p className="text-sm text-muted-foreground">
          Over 2 minutes without a successful live floor run. Pause times and timelines miss these periods.
        </p>
      </div>
      {health.snapshotGaps === undefined ? (
        <p className="text-sm text-muted-foreground">The API does not send the gaps yet.</p>
      ) : (
        <DataTable
          columns={gapColumns}
          rows={health.snapshotGaps}
          rowKey={(g) => g.start}
          empty="No gaps today."
          caption="Live floor gaps today"
        />
      )}
    </section>
  );
}
