// call_dispo_report with status_breakdown=1: VICIdial's own count of calls per status.
// The answer is CSV (no JSON option, no "SUCCESS" line), checked against our server on 1 Dec:
//   CAMPAIGN,TOTAL CALLS,A,B,CALLBK,DAIR,...
//   MAIN,63,7,10,7,17,...
//   TOTAL,63,7,10,7,17,...
// One row per campaign, then a TOTAL row (left out: we keep the campaigns). The status columns
// change with the data: only statuses that occur are listed.
import { z } from "zod";
import { VicidialError } from "../errors";
import { readText } from "../envelope";

const FN = "call_dispo_report";
const HEADER_START = ["CAMPAIGN", "TOTAL CALLS"];

const count = z.string().trim().regex(/^\d{1,9}$/, "expected a whole number").transform(Number);
const code = z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/, "expected a code");

export type DispoReportRow = {
  campaignId: string;
  totalCalls: number;
  /** One entry per status column, in the answer's order (zero counts included). */
  statuses: { status: string; count: number }[];
};

function fail(reason: string): never {
  throw new VicidialError(FN, "parse", reason);
}

/** "" (VICIdial found nothing) -> []. Any shape we do not know -> a parse error (never values). */
export function parseCallDispoReport(body: string): DispoReportRow[] {
  const text = readText(FN, body);
  if (text === "") return [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  const header = lines[0]!.split(",").map((cell) => cell.trim());
  if (header[0] !== HEADER_START[0] || header[1] !== HEADER_START[1])
    fail('the first line is not "CAMPAIGN,TOTAL CALLS,..."');
  const statusColumns = header.slice(2).map((cell, i) => {
    const parsed = code.safeParse(cell);
    return parsed.success ? parsed.data : fail(`header column ${i + 3}: ${parsed.error.issues[0]!.message}`);
  });
  if (new Set(statusColumns).size !== statusColumns.length) fail("a status appears twice in the header");

  const rows: DispoReportRow[] = [];
  for (const [index, line] of lines.slice(1).entries()) {
    const cells = line.split(",");
    const lineNo = index + 2;
    if (cells.length !== header.length) fail(`line ${lineNo}: ${cells.length} columns, the header has ${header.length}`);
    const campaign = code.safeParse(cells[0]);
    if (!campaign.success) fail(`line ${lineNo}, column 1: ${campaign.error.issues[0]!.message}`);
    const numbers = cells.slice(1).map((cell, i) => {
      const parsed = count.safeParse(cell);
      return parsed.success ? parsed.data : fail(`line ${lineNo}, column ${i + 2}: ${parsed.error.issues[0]!.message}`);
    });
    if (campaign.data === "TOTAL") continue;
    rows.push({
      campaignId: campaign.data,
      totalCalls: numbers[0]!,
      statuses: statusColumns.map((status, i) => ({ status, count: numbers[i + 1]! })),
    });
  }
  return rows;
}
