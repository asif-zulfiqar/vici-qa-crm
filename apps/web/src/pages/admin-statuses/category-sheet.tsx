// Create or edit a business outcome category (R16) in a drawer. One Save for the whole form;
// the API's 400 issues show under their own fields, a 409 under the field that causes it
// (a duplicate key when creating; deactivating a category that mappings still use).
import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminOutcomeCategory } from "@vici/shared";
import { FieldStatus, FormRow } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { adminKeys } from "@/hooks/use-admin";
import { OUTCOME_OPTIONS_KEY } from "@/hooks/use-outcome-options";
import { useSave } from "@/hooks/use-save";
import { api } from "@/lib/api";
import { formErrors } from "@/lib/form-errors";

const FIELDS = ["key", "name", "color", "isSuccess", "sortOrder", "active"] as const;
const DEFAULT_COLOR = "#2563eb";

type FormState = {
  key: string;
  name: string;
  useColor: boolean;
  color: string;
  isSuccess: boolean;
  sortOrder: string;
  active: boolean;
};

function initialState(category: AdminOutcomeCategory | null): FormState {
  return {
    key: category?.key ?? "",
    name: category?.name ?? "",
    useColor: Boolean(category?.color),
    color: (category?.color ?? DEFAULT_COLOR).toLowerCase(),
    isSuccess: category?.isSuccess ?? false,
    sortOrder: String(category?.sortOrder ?? 0),
    active: category?.active ?? true,
  };
}

/** The fields of an edit that really change (the API rejects an empty change). */
function changedFields(category: AdminOutcomeCategory, body: Record<string, unknown>): Record<string, unknown> {
  const original: Record<string, unknown> = {
    name: category.name,
    color: category.color?.toLowerCase() ?? null,
    isSuccess: category.isSuccess,
    sortOrder: category.sortOrder,
    active: category.active,
  };
  return Object.fromEntries(Object.entries(body).filter(([key, value]) => original[key] !== value));
}

export function CategoryForm({ category, onDone }: { category: AdminOutcomeCategory | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const save = useSave();
  const [form, setForm] = useState(() => initialState(category));
  const [localError, setLocalError] = useState<Partial<Record<(typeof FIELDS)[number], string>>>({});
  const creating = category === null;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const errors = formErrors(save.error, FIELDS, creating ? "key" : "active");
  const errorOf = (field: (typeof FIELDS)[number]) => localError[field] ?? errors.byField[field] ?? null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sortOrder = form.sortOrder.trim();
    if (!/^\d+$/.test(sortOrder)) {
      setLocalError({ sortOrder: "Must be a whole number from 0" });
      return;
    }
    setLocalError({});
    const body = {
      name: form.name.trim(),
      color: form.useColor ? form.color.toLowerCase() : null,
      isSuccess: form.isSuccess,
      sortOrder: Number(sortOrder),
    };
    if (!creating) {
      const change = changedFields(category, { ...body, active: form.active });
      if (Object.keys(change).length === 0) {
        onDone();
        return;
      }
      const ok = await save.run(() => api.patch<AdminOutcomeCategory>(`/admin/outcome-categories/${category.id}`, change));
      if (ok) finish();
      return;
    }
    const ok = await save.run(() => api.post<AdminOutcomeCategory>("/admin/outcome-categories", { key: form.key.trim(), ...body }));
    if (ok) finish();
  }

  function finish() {
    // Names and colours appear in the mapping table and in every call's outcome.
    void queryClient.invalidateQueries({ queryKey: adminKeys.categories });
    void queryClient.invalidateQueries({ queryKey: adminKeys.statuses });
    void queryClient.invalidateQueries({ queryKey: OUTCOME_OPTIONS_KEY });
    void queryClient.invalidateQueries({ queryKey: ["calls"] });
    void queryClient.invalidateQueries({ queryKey: ["call"] });
    onDone();
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4 px-4 pb-6">
      <FormRow
        label="Key"
        htmlFor="category-key"
        hint={creating ? "Lower-case letters, digits and _, e.g. appointment. It cannot change later." : "The key never changes."}
      >
        <Input
          id="category-key"
          value={form.key}
          disabled={!creating}
          required
          maxLength={40}
          placeholder="appointment"
          aria-invalid={errorOf("key") ? true : undefined}
          onChange={(e) => set("key", e.target.value)}
        />
        <FieldStatus message={errorOf("key")} />
      </FormRow>

      <FormRow label="Name" htmlFor="category-name">
        <Input
          id="category-name"
          value={form.name}
          required
          maxLength={80}
          placeholder="Appointment scheduled"
          aria-invalid={errorOf("name") ? true : undefined}
          onChange={(e) => set("name", e.target.value)}
        />
        <FieldStatus message={errorOf("name")} />
      </FormRow>

      <FormRow label="Colour" htmlFor="category-color">
        <div className="flex h-8 items-center gap-3">
          <Switch
            aria-label="Use a colour"
            checked={form.useColor}
            onCheckedChange={(useColor) => set("useColor", useColor)}
          />
          <input
            id="category-color"
            type="color"
            value={form.color}
            disabled={!form.useColor}
            onChange={(e) => set("color", e.target.value)}
            className="h-8 w-12 cursor-pointer rounded border bg-transparent disabled:cursor-default disabled:opacity-40"
          />
          <span className="text-sm text-muted-foreground tabular-nums">{form.useColor ? form.color : "No colour"}</span>
        </div>
        <FieldStatus message={errorOf("color")} />
      </FormRow>

      <FormRow label="Counts as a success" htmlFor="category-success" hint="Successes and conversion use this (R10).">
        <div className="flex h-8 items-center gap-2">
          <Switch id="category-success" checked={form.isSuccess} onCheckedChange={(v) => set("isSuccess", v)} />
          <span className="text-sm">{form.isSuccess ? "Yes" : "No"}</span>
        </div>
        <FieldStatus message={errorOf("isSuccess")} />
      </FormRow>

      <FormRow label="Order" htmlFor="category-order" hint="Lower numbers come first in lists.">
        <Input
          id="category-order"
          type="number"
          min={0}
          max={10000}
          step={1}
          className="w-28"
          value={form.sortOrder}
          aria-invalid={errorOf("sortOrder") ? true : undefined}
          onChange={(e) => set("sortOrder", e.target.value)}
        />
        <FieldStatus message={errorOf("sortOrder")} />
      </FormRow>

      {!creating && (
        <FormRow
          label="Active"
          htmlFor="category-active"
          hint={`Inactive categories cannot be chosen for new mappings. Used by ${category.mappingCount} mapping(s).`}
        >
          <div className="flex h-8 items-center gap-2">
            <Switch id="category-active" checked={form.active} onCheckedChange={(v) => set("active", v)} />
            <span className="text-sm">{form.active ? "Active" : "Inactive"}</span>
          </div>
          <FieldStatus message={errorOf("active")} />
        </FormRow>
      )}

      {errors.general && (
        <p role="alert" className="text-sm text-destructive">
          {errors.general}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={save.saving}>
          {save.saving ? "Saving…" : creating ? "Create category" : "Save changes"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function CategorySheet({
  open,
  category,
  onClose,
}: {
  open: boolean;
  /** null = a new category. */
  category: AdminOutcomeCategory | null;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent side="right" className="w-full gap-4 overflow-x-hidden overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{category ? `Category: ${category.name}` : "New outcome category"}</SheetTitle>
          <SheetDescription>
            Business outcomes your team tracks. VICIdial statuses are mapped to them below the list.
          </SheetDescription>
        </SheetHeader>
        {/* A new key per category: the form starts from that category's values. */}
        {open && <CategoryForm key={category?.id ?? "new"} category={category} onDone={onClose} />}
      </SheetContent>
    </Sheet>
  );
}
