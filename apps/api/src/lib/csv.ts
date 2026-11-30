// CSV export (Task 05): one header line, then rows. Pure parts are tested; `sendCsv` streams.
//   - Times get two columns: US Eastern and Pakistan time.
//   - A text cell that starts with = + - @ (or a tab / carriage return) gets a leading ' so a
//     spreadsheet never runs it as a formula (CSV injection). Numbers are left as they are.
//   - At most 50,000 rows; more -> 400 asking for a smaller range.
//   - UTF-8 with a byte order mark, so Excel shows non-English characters correctly.
import type { Response } from "express";
import { formatInZone, REFERENCE_TZ, VICIDIAL_TZ } from "@vici/shared";
import { badRequest } from "../http/errors";

export const MAX_CSV_ROWS = 50_000;

export type CsvValue = string | number | boolean | null;

export function csvCell(value: CsvValue): string {
  if (value === null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "yes" : "no";
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const csvLine = (cells: readonly CsvValue[]) => cells.map(csvCell).join(",");

/** A moment as two cells: Eastern and Pakistan time. */
export const timeCells = (date: Date | string | null): [string | null, string | null] => {
  if (date === null) return [null, null];
  const d = typeof date === "string" ? new Date(date) : date;
  return [formatInZone(d, VICIDIAL_TZ), formatInZone(d, REFERENCE_TZ)];
};

/** Header cells of a time column: "started (ET)", "started (PKT)". */
export const timeHeader = (name: string) => [`${name} (ET)`, `${name} (PKT)`];

/** "agents-2026-11-20_2026-11-26.csv"; only safe characters. */
export function csvFileName(name: string, from?: string, to?: string): string {
  const range = from ? (to && to !== from ? `-${from}_${to}` : `-${from}`) : "";
  return `${name}${range}.csv`.replace(/[^A-Za-z0-9._-]/g, "_");
}

export type CsvTable = { name: string; header: readonly string[]; rows: readonly (readonly CsvValue[])[] };

/** Refuses a table over the limit (before anything is sent). */
export function checkCsvSize(rowCount: number): void {
  if (rowCount > MAX_CSV_ROWS)
    throw badRequest(`the export has ${rowCount} rows, more than ${MAX_CSV_ROWS}; choose a smaller range or filter`);
}

/** Writes the CSV in chunks, waiting when the connection is busy (backpressure). */
export async function sendCsv(res: Response, table: CsvTable, fileName: string): Promise<void> {
  checkCsvSize(table.rows.length);
  res.status(200);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.setHeader("Cache-Control", "no-store");
  const write = (chunk: string) =>
    new Promise<void>((resolve, reject) => {
      if (res.destroyed) return reject(new Error("client went away"));
      if (res.write(chunk)) return resolve();
      // Wait for the buffer to empty, or stop when the connection closes meanwhile.
      const onDrain = () => {
        res.off("close", onClose);
        resolve();
      };
      const onClose = () => {
        res.off("drain", onDrain);
        reject(new Error("client went away"));
      };
      res.once("drain", onDrain);
      res.once("close", onClose);
    });
  try {
    await write(`﻿${csvLine(table.header)}\r\n`);
    for (let i = 0; i < table.rows.length; i += 1000) {
      await write(table.rows.slice(i, i + 1000).map((row) => `${csvLine(row)}\r\n`).join(""));
    }
    res.end();
  } catch {
    res.destroy(); // the browser left: nothing more to send
  }
}
