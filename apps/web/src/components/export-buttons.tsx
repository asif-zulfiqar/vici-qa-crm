// "CSV" and "PDF" buttons for a table. Only shown with `reports.export`.
// - CSV: with `csv` (an API list or metrics route) the API sends the full result for the
//   filters (`format=csv`, no paging). A route that does not export yet answers JSON: then the
//   CSV is made in the browser from the loaded rows, as before. Without `csv`: always the rows.
// - PDF: always made in the browser from the loaded rows.
import { useState } from "react";
import { FileDown, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/use-can";
import { api, errorMessage } from "@/lib/api";
import type { QueryValue } from "@/lib/api-url";
import { exportColumns, type Column } from "@/lib/columns";
import { downloadBlob, downloadText } from "@/lib/download";
import { exportFileName, toCsv } from "@/lib/export";
import { downloadPdf } from "@/lib/export-pdf";

export type CsvSource = { path: string; query: Record<string, QueryValue> };

export function ExportButtons<T>({
  title,
  fileBase,
  columns,
  rows,
  footerRows = [],
  subtitle,
  range,
  csv,
}: {
  /** PDF title, e.g. "Calls". */
  title: string;
  /** Start of the file name, e.g. "calls". */
  fileBase: string;
  columns: readonly Column<T>[];
  rows: readonly T[] | undefined;
  footerRows?: readonly T[];
  /** The filters in one line (see describeFilters). */
  subtitle: string;
  /** The day range, for the file name. */
  range?: { from: string; to: string };
  /** The API route that exports this list as CSV (the query without paging). */
  csv?: CsvSource;
}) {
  const canExport = useCan("reports.export");
  const [busy, setBusy] = useState<"csv" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canExport) return null;

  const cols = exportColumns(columns);
  const disabled = !rows || rows.length === 0;

  function localCsv() {
    if (!rows) return;
    const text = toCsv(cols, [...rows, ...footerRows]);
    downloadText(exportFileName(fileBase, "csv", range), text, "text/csv;charset=utf-8");
  }

  async function onCsv() {
    setError(null);
    if (!csv) {
      localCsv();
      return;
    }
    setBusy("csv");
    try {
      const file = await api.downloadCsv(csv.path, csv.query);
      if (file) downloadBlob(file.fileName ?? exportFileName(fileBase, "csv", range), file.blob);
      else localCsv();
    } catch (e) {
      setError(`CSV failed: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  }

  async function onPdf() {
    if (!rows) return;
    setBusy("pdf");
    setError(null);
    try {
      await downloadPdf({ title, subtitle, columns: cols, rows, footRows: footerRows }, exportFileName(fileBase, "pdf", range));
    } catch {
      setError("PDF failed, try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error && (
        <span role="alert" className="max-w-80 text-sm text-destructive">
          {error}
        </span>
      )}
      <Button variant="outline" size="sm" disabled={disabled || busy !== null} onClick={() => void onCsv()}>
        <FileDown aria-hidden />
        {busy === "csv" ? "CSV…" : "CSV"}
      </Button>
      <Button variant="outline" size="sm" disabled={disabled || busy !== null} onClick={() => void onPdf()}>
        <FileText aria-hidden />
        {busy === "pdf" ? "PDF…" : "PDF"}
      </Button>
    </div>
  );
}
