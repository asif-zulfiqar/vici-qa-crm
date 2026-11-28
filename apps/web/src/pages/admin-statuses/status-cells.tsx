// Cells of the VICIdial status table (R16): the status name, the mapping for every campaign
// ("*"), and campaign-specific mappings. Each control saves on its own and shows the API's
// answer right under it.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminOutcomeCategory, AdminStatus, AdminStatusMapping } from "@vici/shared";
import { Plus, X } from "lucide-react";
import { FieldStatus, InlineTextField, PlainSelect } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminKeys } from "@/hooks/use-admin";
import { useSave } from "@/hooks/use-save";
import { api } from "@/lib/api";
import { formErrors } from "@/lib/form-errors";

const NOT_MAPPED = "__none__";

/** After a mapping change: the table, the categories' "used by" counts, and every call's outcome. */
function useRefreshAfterMapping() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: adminKeys.statuses });
    void queryClient.invalidateQueries({ queryKey: adminKeys.categories });
    void queryClient.invalidateQueries({ queryKey: ["calls"] });
    void queryClient.invalidateQueries({ queryKey: ["call"] });
  };
}

/** Active categories, plus the current one if it was deactivated (so the select can show it). */
function categoryOptions(categories: readonly AdminOutcomeCategory[], currentId: number | null) {
  return categories
    .filter((c) => c.active || c.id === currentId)
    .map((c) => ({ value: String(c.id), label: c.active ? c.name : `${c.name} (inactive)` }));
}

export function StatusNameCell({ status }: { status: AdminStatus }) {
  const queryClient = useQueryClient();
  return (
    <InlineTextField
      id={`status-name-${status.status}`}
      label={`Name of ${status.status}`}
      hideLabel
      field="name"
      value={status.name}
      maxLength={80}
      placeholder="No name"
      className="h-7 min-w-40"
      onSave={async (name) => {
        const updated = await api.patch<AdminStatus>(`/admin/statuses/${encodeURIComponent(status.status)}`, { name });
        queryClient.setQueryData<{ items: AdminStatus[] }>(adminKeys.statuses, (old) =>
          old ? { items: old.items.map((s) => (s.status === updated.status ? updated : s)) } : old,
        );
        void queryClient.invalidateQueries({ queryKey: ["calls"] });
        void queryClient.invalidateQueries({ queryKey: ["call"] });
      }}
    />
  );
}

/** The category for one (status, campaign); "Not mapped" deletes the mapping. */
export function MappingSelect({
  status,
  campaignId,
  mapping,
  categories,
}: {
  status: string;
  campaignId: string;
  mapping: AdminStatusMapping | undefined;
  categories: readonly AdminOutcomeCategory[];
}) {
  const save = useSave();
  const refresh = useRefreshAfterMapping();
  const options = [
    { value: NOT_MAPPED, label: campaignId === "*" ? "Not mapped" : "Remove this rule" },
    ...categoryOptions(categories, mapping?.category.id ?? null),
  ];

  function change(value: string) {
    void save.run(async () => {
      if (value === NOT_MAPPED) {
        if (mapping) await api.delete(`/admin/status-mappings/${mapping.id}`);
      } else {
        await api.put<AdminStatusMapping>("/admin/status-mappings", { status, campaignId, outcomeCategoryId: Number(value) });
      }
      refresh();
    });
  }

  return (
    <div className="grid gap-1">
      <PlainSelect
        ariaLabel={campaignId === "*" ? `Category of ${status} for every campaign` : `Category of ${status} in ${campaignId}`}
        value={mapping ? String(mapping.category.id) : NOT_MAPPED}
        options={options}
        disabled={save.saving}
        className="h-7 min-w-44"
        onChange={change}
      />
      <FieldStatus saving={save.saving} saved={save.saved} error={save.error} field="outcomeCategoryId" />
    </div>
  );
}

/** Mappings for single campaigns (they win over "*"), and a small form to add one. */
export function CampaignMappingsCell({
  status,
  categories,
}: {
  status: AdminStatus;
  categories: readonly AdminOutcomeCategory[];
}) {
  const own = status.mappings.filter((m) => m.campaignId !== "*");
  const [adding, setAdding] = useState(false);
  return (
    <div className="grid gap-2">
      {own.map((m) => (
        <div key={m.id} className="flex items-start gap-2">
          <span className="mt-1.5 min-w-16 text-xs font-medium">{m.campaignId}</span>
          <MappingSelect status={status.status} campaignId={m.campaignId} mapping={m} categories={categories} />
        </div>
      ))}
      {adding ? (
        <AddCampaignMapping status={status.status} categories={categories} onDone={() => setAdding(false)} />
      ) : (
        <Button variant="ghost" size="xs" className="w-fit" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          Campaign rule
        </Button>
      )}
    </div>
  );
}

function AddCampaignMapping({
  status,
  categories,
  onDone,
}: {
  status: string;
  categories: readonly AdminOutcomeCategory[];
  onDone: () => void;
}) {
  const save = useSave();
  const refresh = useRefreshAfterMapping();
  const [campaignId, setCampaignId] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const errors = formErrors(save.error, ["campaignId", "outcomeCategoryId", "status"]);

  async function add() {
    const campaign = campaignId.trim();
    if (!campaign || campaign === "*") {
      setLocalError("Enter a campaign id (the rule for every campaign is the first column).");
      return;
    }
    if (!categoryId) {
      setLocalError("Choose a category.");
      return;
    }
    setLocalError(null);
    const ok = await save.run(async () => {
      await api.put<AdminStatusMapping>("/admin/status-mappings", {
        status,
        campaignId: campaign,
        outcomeCategoryId: Number(categoryId),
      });
      refresh();
    });
    if (ok) onDone();
  }

  return (
    <div className="grid gap-1 rounded-md border p-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="grid gap-1">
          <Input
            aria-label={`Campaign for a rule of ${status}`}
            placeholder="Campaign, e.g. MAIN"
            className="h-7 w-36"
            maxLength={40}
            value={campaignId}
            aria-invalid={errors.byField.campaignId ? true : undefined}
            onChange={(e) => setCampaignId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
            }}
          />
          <FieldStatus message={errors.byField.campaignId ?? null} />
        </div>
        <div className="grid gap-1">
          <PlainSelect
            ariaLabel={`Category for the campaign rule of ${status}`}
            value={categoryId}
            placeholder="Category"
            options={categoryOptions(categories, null)}
            className="h-7 min-w-40"
            onChange={setCategoryId}
          />
          <FieldStatus message={errors.byField.outcomeCategoryId ?? null} />
        </div>
        <Button size="xs" disabled={save.saving} onClick={() => void add()}>
          {save.saving ? "Adding…" : "Add"}
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Cancel" onClick={onDone}>
          <X />
        </Button>
      </div>
      <FieldStatus message={localError ?? errors.byField.status ?? errors.general} />
    </div>
  );
}
