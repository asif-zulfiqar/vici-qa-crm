// Small form parts for the admin pages. Every field shows its own state right under it:
// "Saving…", "Saved", or the API's message for that field (400 issue or 409 conflict).
import { useState, type ReactNode } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSave } from "@/hooks/use-save";
import { fieldMessage } from "@/lib/form-errors";
import { cn } from "@/lib/utils";

/** The line under a field. */
export function FieldStatus({
  saving,
  saved,
  error,
  field,
  message,
}: {
  saving?: boolean;
  saved?: boolean;
  error?: unknown;
  /** The body field, to pick its 400 issue ("fullName" -> "body.fullName"). */
  field?: string;
  /** A message made by the page (e.g. a check before saving). */
  message?: string | null;
}) {
  const text = message ?? (error ? fieldMessage(error, field ?? "") : null);
  if (text) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {text}
      </p>
    );
  }
  if (saving) {
    return (
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <LoaderCircle className="size-3 animate-spin" aria-hidden /> Saving…
      </p>
    );
  }
  if (saved) {
    return (
      <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
        <Check className="size-3" aria-hidden /> Saved
      </p>
    );
  }
  return null;
}

export function FormRow({
  label,
  htmlFor,
  hint,
  hideLabel,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  /** Label only for screen readers (inside a table row). */
  hideLabel?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className={hideLabel ? "sr-only" : "text-xs font-medium text-muted-foreground"}>
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * A text field that saves on its own: on Enter or when it loses focus, only when the value
 * changed. Escape puts the saved value back. An empty field saves null (clears the value).
 */
export function InlineTextField({
  id,
  label,
  value,
  field,
  placeholder,
  list,
  maxLength,
  disabled,
  hint,
  hideLabel,
  className,
  onSave,
}: {
  id: string;
  label: string;
  value: string | null;
  field: string;
  placeholder?: string;
  /** id of a <datalist> with suggestions. */
  list?: string;
  maxLength?: number;
  disabled?: boolean;
  hint?: ReactNode;
  hideLabel?: boolean;
  className?: string;
  onSave: (value: string | null) => Promise<unknown>;
}) {
  const save = useSave();
  // A new key resets the input to the saved value (after Escape or a save from elsewhere).
  const [version, setVersion] = useState(0);

  async function commit(raw: string) {
    const next = raw.trim() === "" ? null : raw.trim();
    if (next === value) return;
    const ok = await save.run(() => onSave(next));
    if (ok) setVersion((v) => v + 1);
  }

  return (
    <FormRow label={label} htmlFor={id} hint={hint} hideLabel={hideLabel}>
      <Input
        className={className}
        key={`${value ?? ""}-${version}`}
        id={id}
        defaultValue={value ?? ""}
        placeholder={placeholder}
        list={list}
        maxLength={maxLength}
        disabled={disabled || save.saving}
        aria-invalid={save.error ? true : undefined}
        onBlur={(e) => void commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void commit(e.currentTarget.value);
          if (e.key === "Escape") {
            save.clear();
            setVersion((v) => v + 1);
          }
        }}
      />
      <FieldStatus saving={save.saving} saved={save.saved} error={save.error} field={field} />
    </FormRow>
  );
}

export type PlainOption = { value: string; label: string };

/** A dropdown without an "All" choice (for role, category, ...). */
export function PlainSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  disabled,
  className,
  placeholder,
}: {
  id?: string;
  value: string | null;
  options: readonly PlainOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next !== value) onChange(String(next));
      }}
    >
      <SelectTrigger id={id} aria-label={ariaLabel} className={cn("min-w-40", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Three or so buttons, one chosen (e.g. Role default / Granted / Removed). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex h-7 rounded-lg border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => {
            if (o.value !== value) onChange(o.value);
          }}
          className={cn(
            "rounded-md px-2 text-xs whitespace-nowrap transition-colors disabled:opacity-50",
            value === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
