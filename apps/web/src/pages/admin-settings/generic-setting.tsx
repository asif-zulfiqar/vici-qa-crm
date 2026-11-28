// Any other registry setting (today qa.min_call_length_sec): the input follows the type of the
// value — a number, text or on/off — and anything else is edited as JSON. The API checks the
// value with the registry's schema; its message shows right under the field.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminSetting, AdminSettingsResponse } from "@vici/shared";
import { FieldStatus } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { adminKeys } from "@/hooks/use-admin";
import { useSave } from "@/hooks/use-save";
import { api } from "@/lib/api";
import { issueLines } from "@/lib/form-errors";

type Kind = "number" | "text" | "boolean" | "json";

function kindOf(value: unknown): Kind {
  if (typeof value === "number") return "number";
  if (typeof value === "string") return "text";
  if (typeof value === "boolean") return "boolean";
  return "json";
}

const toText = (value: unknown, kind: Kind) => (kind === "json" ? JSON.stringify(value, null, 2) : String(value));

export function GenericSetting({ setting }: { setting: AdminSetting }) {
  const queryClient = useQueryClient();
  const save = useSave();
  // Generic on purpose: today no key is a boolean or text, later keys may be.
  const current: unknown = setting.value;
  const fallback: unknown = setting.defaultValue;
  const kind = kindOf(fallback);
  const [text, setText] = useState(() => toText(current, kind));
  const [checked, setChecked] = useState(() => current === true);
  const [localError, setLocalError] = useState<string | null>(null);
  const [apiErrors, setApiErrors] = useState<string[]>([]);
  const dirty = kind === "boolean" ? checked !== (current === true) : text !== toText(current, kind);

  function readValue(): { ok: true; value: unknown } | { ok: false; message: string } {
    if (kind === "boolean") return { ok: true, value: checked };
    if (kind === "text") return { ok: true, value: text };
    if (kind === "number") {
      const t = text.trim();
      return /^-?\d+(\.\d+)?$/.test(t) ? { ok: true, value: Number(t) } : { ok: false, message: "Enter a number" };
    }
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch (error) {
      return { ok: false, message: `This is not valid JSON: ${error instanceof Error ? error.message : "parse error"}` };
    }
  }

  async function onSave() {
    const read = readValue();
    if (!read.ok) {
      setLocalError(read.message);
      return;
    }
    setLocalError(null);
    setApiErrors([]);
    await save.run(async () => {
      try {
        const updated = await api.put<AdminSetting>(`/admin/settings/${encodeURIComponent(setting.key)}`, { value: read.value });
        queryClient.setQueryData<AdminSettingsResponse>(adminKeys.settings, (old) =>
          old ? { items: old.items.map((s) => (s.key === updated.key ? updated : s)) } : old,
        );
        const saved: unknown = updated.value;
        setText(toText(saved, kind));
        setChecked(saved === true);
      } catch (error) {
        setApiErrors(issueLines(error));
        throw error;
      }
    });
  }

  const id = `setting-${setting.key}`;
  const message = localError ?? (apiErrors.length > 0 ? apiErrors.join("; ") : null);

  return (
    <div className="grid gap-2">
      {kind === "boolean" && (
        <div className="flex h-8 items-center gap-2">
          <Switch id={id} checked={checked} onCheckedChange={setChecked} />
          <span className="text-sm">{checked ? "On" : "Off"}</span>
        </div>
      )}
      {(kind === "number" || kind === "text") && (
        <Input
          id={id}
          aria-label={setting.key}
          type={kind === "number" ? "number" : "text"}
          className="w-40"
          value={text}
          aria-invalid={message ? true : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setLocalError(null);
            save.clear();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && dirty) void onSave();
          }}
        />
      )}
      {kind === "json" && (
        <Textarea
          id={id}
          aria-label={setting.key}
          className="min-h-40 font-mono text-xs"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setLocalError(null);
            save.clear();
          }}
        />
      )}
      <FieldStatus message={message} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!dirty || save.saving} onClick={() => void onSave()}>
          {save.saving ? "Saving…" : "Save"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={save.saving || (kind === "boolean" ? checked === (fallback === true) : text === toText(fallback, kind))}
          onClick={() => {
            setText(toText(fallback, kind));
            setChecked(fallback === true);
            setLocalError(null);
            save.clear();
          }}
        >
          Use the default ({kind === "json" ? "JSON" : String(fallback)})
        </Button>
        <FieldStatus saving={save.saving} saved={save.saved} />
      </div>
    </div>
  );
}
