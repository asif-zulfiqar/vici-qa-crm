// A moment in a table: Eastern time first, the date and Pakistan time small and grey below.
//   10:36 AM ET
//   Nov 25 · 8:36 PM PKT
import { formatDateEt, formatTimeEt, formatTimePkt } from "@/lib/time";

export function TimeCell({ value, withSeconds = false }: { value: string | null; withSeconds?: boolean }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="leading-tight whitespace-nowrap tabular-nums">
      <div>{formatTimeEt(value, withSeconds)}</div>
      <div className="text-xs text-muted-foreground">
        {formatDateEt(value)} · {formatTimePkt(value)}
      </div>
    </div>
  );
}
