// Columns of the call list, for the screen and for CSV / PDF.
import type { CallItem } from "@vici/shared";
import { AudioLines, PanelRightOpen, Play } from "lucide-react";
import { OutcomeBadge } from "@/components/badges";
import { TimeCell } from "@/components/time-cell";
import { Button } from "@/components/ui/button";
import type { Column } from "@/lib/columns";
import { formatLength, formatStamp } from "@/lib/time";
import { LeadCell, StatusCell } from "./call-cells";

const statusExport = (c: CallItem) => (c.status ? (c.statusName ? `${c.status} (${c.statusName})` : c.status) : "");

export function callColumns(options: {
  canListen: boolean;
  playingId: string | null;
  onPlay: (call: CallItem) => void;
  onOpen: (call: CallItem) => void;
}): Column<CallItem>[] {
  const columns: Column<CallItem>[] = [
    {
      id: "time",
      header: "Time",
      cell: (c) => <TimeCell value={c.startedAt} />,
      exportValue: (c) => formatStamp(c.startedAt),
    },
    { id: "agent", header: "Agent", cell: (c) => c.vicidialUser, exportValue: (c) => c.vicidialUser },
    { id: "campaign", header: "Campaign", cell: (c) => c.campaignId ?? "—", exportValue: (c) => c.campaignId },
    { id: "list", header: "List", cell: (c) => c.listId ?? "—", exportValue: (c) => c.listId },
    {
      id: "phone",
      header: "Phone",
      cell: (c) => <span className="whitespace-nowrap tabular-nums">{c.phone ?? "—"}</span>,
      exportValue: (c) => c.phone,
    },
    {
      id: "lead",
      header: "Lead",
      cell: (c) => <LeadCell call={c} />,
      exportValue: (c) => (c.leadMasked ? "hidden" : c.leadId),
    },
    {
      id: "length",
      header: "Length",
      align: "right",
      cell: (c) => formatLength(c.durationSec),
      exportValue: (c) => (c.durationSec === null ? null : formatLength(c.durationSec)),
    },
    { id: "status", header: "Status", cell: (c) => <StatusCell call={c} />, exportValue: statusExport },
    {
      id: "outcome",
      header: "Outcome",
      cell: (c) => <OutcomeBadge outcome={c.outcome} />,
      exportValue: (c) => c.outcome?.name ?? "",
    },
  ];

  columns.push({
    id: "actions",
    header: "",
    className: "w-px",
    cell: (c) => (
      <div className="flex justify-end gap-0.5">
        {options.canListen && (
          <Button
            size="icon-sm"
            variant={options.playingId === c.recordingId ? "secondary" : "ghost"}
            aria-label={options.playingId === c.recordingId ? "Playing in the player below" : "Play recording"}
            onClick={(e) => {
              e.stopPropagation();
              options.onPlay(c);
            }}
          >
            {options.playingId === c.recordingId ? <AudioLines /> : <Play />}
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Open call details"
          onClick={(e) => {
            e.stopPropagation();
            options.onOpen(c);
          }}
        >
          <PanelRightOpen />
        </Button>
      </div>
    ),
  });

  return columns;
}
