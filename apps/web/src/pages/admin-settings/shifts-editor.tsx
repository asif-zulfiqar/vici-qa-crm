// hr.shifts as a table: one row per team (VICIdial user group), "*" for every team not
// listed. Every row is checked with the API's own shiftSchema before saving; the API's 400
// issues are put back on the row and field they belong to. "Edit as JSON" is the fallback for
// anything the table cannot show.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminSetting, AdminSettingsResponse } from "@vici/shared";
import { Plus, Trash2 } from "lucide-react";
import { FieldStatus, Segmented } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { adminKeys } from "@/hooks/use-admin";
import { useAgents } from "@/hooks/use-agents";
import { useSave } from "@/hooks/use-save";
import { api } from "@/lib/api";
import { issueLines, sentence, toProblem } from "@/lib/form-errors";
import {
  DEFAULT_TEAM,
  issuesToRowErrors,
  newRow,
  rowsToLooseValue,
  rowsToShifts,
  shiftsToRows,
  valueToRows,
  type RowErrors,
  type ShiftField,
  type ShiftRow,
} from "@/lib/shifts";

export type ShiftsSetting = Extract<AdminSetting, { key: "hr.shifts" }>;

type Mode = "table" | "json";

const COLUMNS: { field: ShiftField; header: string; hint: string }[] = [
  { field: "startEastern", header: "Shift start (ET)", hint: "24 hours, US Eastern" },
  { field: "lateGraceMinutes", header: "Late grace (min)", hint: "0–120" },
  { field: "allowedBreakMinutes", header: "Allowed break (min)", hint: "0–480 per day" },
  { field: "breakPauseCodes", header: "Break pause codes", hint: "e.g. BREAK, LUNCH" },
];

export function ShiftsEditor({ setting }: { setting: ShiftsSetting }) {
  const queryClient = useQueryClient();
  const { teams } = useAgents();
  const save = useSave();
  const [mode, setMode] = useState<Mode>("table");
  const [rows, setRows] = useState<ShiftRow[]>(() => shiftsToRows(setting.value));
  const [json, setJson] = useState(() => JSON.stringify(setting.value, null, 2));
  const [rowErrors, setRowErrors] = useState<Record<string, RowErrors>>({});
  const [tableError, setTableError] = useState<string | null>(null);
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [newTeam, setNewTeam] = useState("");
  const [newTeamError, setNewTeamError] = useState<string | null>(null);

  const usedTeams = new Set(rows.map((r) => r.team.trim()));
  const suggestions = teams.filter((t) => !usedTeams.has(t));

  function edited() {
    setDirty(true);
    save.clear();
  }

  function updateRow(id: string, field: keyof Omit<ShiftRow, "id">, value: string) {
    setRows((current) => current.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    setRowErrors((current) => {
      const own = current[id];
      if (!own) return current;
      return { ...current, [id]: { ...own, [field]: undefined, row: undefined } };
    });
    edited();
  }

  function removeRow(id: string) {
    setRows((current) => current.filter((r) => r.id !== id));
    edited();
  }

  function addTeam() {
    const team = newTeam.trim();
    if (!team) return setNewTeamError("Enter a team (user group).");
    if (usedTeams.has(team)) return setNewTeamError("This team is already in the table.");
    setNewTeamError(null);
    setRows((current) => [...current, newRow(team, current.find((r) => r.team === DEFAULT_TEAM))]);
    setNewTeam("");
    edited();
  }

  /** Puts the saved value everywhere (cache, table, JSON) after a successful save. */
  function applySaved(updated: ShiftsSetting) {
    queryClient.setQueryData<AdminSettingsResponse>(adminKeys.settings, (old) =>
      old ? { items: old.items.map((s) => (s.key === updated.key ? updated : s)) } : old,
    );
    setRows(shiftsToRows(updated.value));
    setJson(JSON.stringify(updated.value, null, 2));
    setRowErrors({});
    setTableError(null);
    setJsonErrors([]);
    setDirty(false);
  }

  async function put(value: unknown, onError: (error: unknown) => void) {
    await save.run(async () => {
      try {
        applySaved(await api.put<ShiftsSetting>(`/admin/settings/${encodeURIComponent(setting.key)}`, { value }));
      } catch (error) {
        onError(error);
        throw error;
      }
    });
  }

  async function saveTable() {
    const check = rowsToShifts(rows);
    if (!check.ok) {
      setRowErrors(check.rowErrors);
      setTableError(check.tableError ?? "Fix the marked fields first.");
      return;
    }
    setRowErrors({});
    setTableError(null);
    await put(check.value, (error) => {
      const problem = toProblem(error);
      if (problem.status === 400 && problem.issues.length > 0) {
        const mapped = issuesToRowErrors(problem.issues, rows);
        setRowErrors(mapped.rowErrors);
        setTableError(mapped.tableError);
      } else {
        setTableError(sentence(problem.message));
      }
    });
  }

  async function saveJson() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (error) {
      setJsonErrors([`This is not valid JSON: ${error instanceof Error ? error.message : "parse error"}`]);
      return;
    }
    setJsonErrors([]);
    await put(parsed, (error) => setJsonErrors(issueLines(error)));
  }

  function switchMode(next: Mode) {
    if (next === "json") {
      setJson(JSON.stringify(rowsToLooseValue(rows), null, 2));
      setJsonErrors([]);
      setMode("json");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      setJsonErrors(["Fix the JSON before going back to the table (or discard the changes)."]);
      return;
    }
    const fromJson = valueToRows(parsed);
    if (!fromJson) {
      setJsonErrors(['The value must be an object of teams, like { "*": { ... } }.']);
      return;
    }
    setRows(fromJson);
    setRowErrors({});
    setTableError(null);
    setMode("table");
  }

  function discard() {
    setRows(shiftsToRows(setting.value));
    setJson(JSON.stringify(setting.value, null, 2));
    setRowErrors({});
    setTableError(null);
    setJsonErrors([]);
    setDirty(false);
    save.clear();
  }

  function loadDefaults() {
    setRows(shiftsToRows(setting.defaultValue));
    setJson(JSON.stringify(setting.defaultValue, null, 2));
    setRowErrors({});
    setTableError(null);
    setJsonErrors([]);
    edited();
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          ariaLabel="Editor"
          value={mode}
          onChange={switchMode}
          options={[
            { value: "table", label: "Table" },
            { value: "json", label: "Edit as JSON" },
          ]}
        />
        <Button variant="ghost" size="sm" onClick={loadDefaults}>
          Load the defaults
        </Button>
      </div>

      {mode === "table" ? (
        <>
          <div className="min-w-0 overflow-hidden rounded-lg border [contain:inline-size]">
            <Table>
              <caption className="sr-only">Shift rules per team</caption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs">Team</TableHead>
                  {COLUMNS.map((c) => (
                    <TableHead key={c.field} className="text-xs" title={c.hint}>
                      {c.header}
                    </TableHead>
                  ))}
                  <TableHead className="w-px" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const errors = rowErrors[row.id] ?? {};
                  const isDefault = row.team === DEFAULT_TEAM;
                  return (
                    <TableRow key={row.id} className="align-top hover:bg-transparent">
                      <TableCell className="py-2">
                        {isDefault ? (
                          <div className="pt-1.5 text-sm font-medium" title='"*" is used for every team not listed'>
                            Every other team (*)
                          </div>
                        ) : (
                          <Input
                            aria-label="Team"
                            className="h-8 w-36"
                            value={row.team}
                            maxLength={40}
                            aria-invalid={errors.team ? true : undefined}
                            onChange={(e) => updateRow(row.id, "team", e.target.value)}
                          />
                        )}
                        <FieldStatus message={errors.team ?? errors.row ?? null} />
                      </TableCell>
                      <TableCell className="py-2">
                        <Input
                          type="time"
                          step={60}
                          aria-label={`Shift start of ${row.team}`}
                          className="h-8 w-32"
                          value={row.startEastern}
                          aria-invalid={errors.startEastern ? true : undefined}
                          onChange={(e) => updateRow(row.id, "startEastern", e.target.value)}
                        />
                        <FieldStatus message={errors.startEastern ?? null} />
                      </TableCell>
                      <TableCell className="py-2">
                        <Input
                          type="number"
                          min={0}
                          max={120}
                          step={1}
                          aria-label={`Late grace minutes of ${row.team}`}
                          className="h-8 w-24"
                          value={row.lateGraceMinutes}
                          aria-invalid={errors.lateGraceMinutes ? true : undefined}
                          onChange={(e) => updateRow(row.id, "lateGraceMinutes", e.target.value)}
                        />
                        <FieldStatus message={errors.lateGraceMinutes ?? null} />
                      </TableCell>
                      <TableCell className="py-2">
                        <Input
                          type="number"
                          min={0}
                          max={480}
                          step={1}
                          aria-label={`Allowed break minutes of ${row.team}`}
                          className="h-8 w-24"
                          value={row.allowedBreakMinutes}
                          aria-invalid={errors.allowedBreakMinutes ? true : undefined}
                          onChange={(e) => updateRow(row.id, "allowedBreakMinutes", e.target.value)}
                        />
                        <FieldStatus message={errors.allowedBreakMinutes ?? null} />
                      </TableCell>
                      <TableCell className="py-2">
                        <Input
                          aria-label={`Break pause codes of ${row.team}`}
                          placeholder="BREAK, LUNCH"
                          className="h-8 w-48"
                          value={row.breakPauseCodes}
                          aria-invalid={errors.breakPauseCodes ? true : undefined}
                          onChange={(e) => updateRow(row.id, "breakPauseCodes", e.target.value)}
                        />
                        <FieldStatus message={errors.breakPauseCodes ?? null} />
                      </TableCell>
                      <TableCell className="py-2">
                        {!isDefault && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove the row of ${row.team || "this team"}`}
                            onClick={() => removeRow(row.id)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-start gap-2">
            <datalist id="shift-team-suggestions">
              {suggestions.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <div className="grid gap-1">
              <Input
                aria-label="Team to add"
                placeholder="Team (user group)"
                list="shift-team-suggestions"
                className="h-8 w-48"
                maxLength={40}
                value={newTeam}
                onChange={(e) => {
                  setNewTeam(e.target.value);
                  setNewTeamError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addTeam();
                }}
              />
              <FieldStatus message={newTeamError} />
            </div>
            <Button variant="outline" size="sm" onClick={addTeam}>
              <Plus aria-hidden />
              Add team
            </Button>
          </div>
          <FieldStatus message={tableError} />
        </>
      ) : (
        <div className="grid gap-2">
          <Textarea
            aria-label="hr.shifts as JSON"
            className="min-h-64 font-mono text-xs"
            spellCheck={false}
            value={json}
            onChange={(e) => {
              setJson(e.target.value);
              setJsonErrors([]);
              edited();
            }}
          />
          {jsonErrors.length > 0 && (
            <ul role="alert" className="grid gap-0.5 text-xs text-destructive">
              {jsonErrors.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!dirty || save.saving} onClick={() => void (mode === "table" ? saveTable() : saveJson())}>
          {save.saving ? "Saving…" : "Save shifts"}
        </Button>
        <Button size="sm" variant="ghost" disabled={!dirty || save.saving} onClick={discard}>
          Discard changes
        </Button>
        {dirty && !save.saving && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
        <FieldStatus saving={save.saving} saved={save.saved} />
      </div>
    </div>
  );
}
