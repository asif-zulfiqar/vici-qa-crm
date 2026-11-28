// Admin: statuses (R16). Teams define their own business outcome categories, and every
// VICIdial status is mapped to one. A mapping for one campaign wins over the "*" mapping
// (every campaign). Example: an appointment is saved in VICIdial as SALE -> map SALE to
// "Appointment scheduled".
import { useMemo } from "react";
import type { AdminOutcomeCategory, AdminStatus } from "@vici/shared";
import { Check, Plus } from "lucide-react";
import { FlagBadge } from "@/components/badges";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { Segmented } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { useAdminStatuses, useOutcomeCategories } from "@/hooks/use-admin";
import { useFilters } from "@/hooks/use-filters";
import type { Column } from "@/lib/columns";
import { safeHexColor } from "@/lib/status";
import { formatDateEt } from "@/lib/time";
import { choiceParam } from "@/lib/url-params";
import { CategorySheet } from "./category-sheet";
import { CampaignMappingsCell, MappingSelect, StatusNameCell } from "./status-cells";

function ColorDot({ color }: { color: string | null }) {
  const safe = safeHexColor(color);
  return (
    <span
      className="inline-block size-3 rounded-full border"
      style={safe ? { backgroundColor: safe, borderColor: safe } : undefined}
      aria-hidden
    />
  );
}

const categoryColumns: Column<AdminOutcomeCategory>[] = [
  { id: "order", header: "Order", align: "right", cell: (c) => c.sortOrder, exportValue: (c) => c.sortOrder },
  {
    id: "name",
    header: "Name",
    cell: (c) => (
      <span className="flex items-center gap-2 font-medium">
        <ColorDot color={c.color} />
        {c.name}
      </span>
    ),
    exportValue: (c) => c.name,
  },
  { id: "key", header: "Key", cell: (c) => <code className="text-xs">{c.key}</code>, exportValue: (c) => c.key },
  { id: "color", header: "Colour", exportOnly: true, cell: () => null, exportValue: (c) => c.color },
  {
    id: "success",
    header: "Success",
    cell: (c) => (c.isSuccess ? <Check className="size-4 text-emerald-600" aria-label="yes" /> : <span className="text-muted-foreground">—</span>),
    exportValue: (c) => (c.isSuccess ? "yes" : "no"),
  },
  {
    id: "active",
    header: "Active",
    cell: (c) => (c.active ? "yes" : <FlagBadge tone="other">inactive</FlagBadge>),
    exportValue: (c) => (c.active ? "yes" : "no"),
  },
  { id: "used", header: "Used by", align: "right", cell: (c) => c.mappingCount, exportValue: (c) => c.mappingCount },
];

const SHOW = ["all", "unmapped"] as const;

export function AdminStatusesPage() {
  const categories = useOutcomeCategories();
  const statuses = useAdminStatuses();
  const { params, setPageParams } = useFilters();
  const show = choiceParam(params, "show", SHOW) || "all";
  const categoryParam = params.get("category");

  const categoryItems = useMemo(() => categories.data?.items ?? [], [categories.data]);
  const statusItems = useMemo(() => statuses.data?.items ?? [], [statuses.data]);
  const unmapped = statusItems.filter((s) => !s.mappings.some((m) => m.campaignId === "*"));
  const statusRows = show === "unmapped" ? unmapped : statusItems;

  const sheetOpen = categoryParam === "new" || categoryItems.some((c) => String(c.id) === categoryParam);
  const editing = categoryItems.find((c) => String(c.id) === categoryParam) ?? null;

  const statusColumns: Column<AdminStatus>[] = [
    {
      id: "status",
      header: "Status",
      cell: (s) => <code className="text-sm font-medium">{s.status}</code>,
      exportValue: (s) => s.status,
    },
    { id: "name", header: "Name", cell: (s) => <StatusNameCell status={s} />, exportValue: (s) => s.name },
    {
      id: "calls",
      header: "Calls",
      align: "right",
      cell: (s) => s.callCount.toLocaleString("en-US"),
      exportValue: (s) => s.callCount,
    },
    {
      id: "every",
      header: "Every campaign (*)",
      cell: (s) => (
        <MappingSelect
          status={s.status}
          campaignId="*"
          mapping={s.mappings.find((m) => m.campaignId === "*")}
          categories={categoryItems}
        />
      ),
      exportValue: (s) => s.mappings.find((m) => m.campaignId === "*")?.category.name ?? "",
    },
    {
      id: "campaigns",
      header: "Campaign rules",
      cell: (s) => <CampaignMappingsCell status={s} categories={categoryItems} />,
      exportValue: (s) =>
        s.mappings
          .filter((m) => m.campaignId !== "*")
          .map((m) => `${m.campaignId}: ${m.category.name}`)
          .join("; "),
    },
    {
      id: "seen",
      header: "First seen",
      cell: (s) => <span className="whitespace-nowrap">{formatDateEt(s.firstSeenAt, true)}</span>,
      exportValue: (s) => formatDateEt(s.firstSeenAt, true),
    },
  ];

  return (
    <div className="grid gap-8">
      <section>
        <PageHeader
          title="Statuses"
          description="Your business outcomes, and which VICIdial status means which outcome."
          actions={
            <>
              <ExportButtons
                title="Outcome categories"
                fileBase="outcome-categories"
                columns={categoryColumns}
                rows={categories.data?.items}
                subtitle="All categories"
              />
              <Button size="sm" onClick={() => setPageParams({ category: "new" }, { keepPage: true })}>
                <Plus aria-hidden />
                New category
              </Button>
            </>
          }
        />
        <h2 className="mb-2 text-base font-semibold">Outcome categories</h2>
        {categories.isError ? (
          <ErrorState error={categories.error} title="Could not load the categories" onRetry={() => void categories.refetch()} />
        ) : (
          <DataTable
            columns={categoryColumns}
            rows={categories.data?.items}
            rowKey={(c) => String(c.id)}
            isLoading={categories.isPending}
            empty='No categories yet. Add your first one with "New category".'
            onRowClick={(c) => setPageParams({ category: String(c.id) }, { keepPage: true })}
            rowClassName={(c) => (c.active ? undefined : "text-muted-foreground")}
            caption="Outcome categories"
          />
        )}
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1">
            <h2 className="text-base font-semibold">VICIdial statuses</h2>
            <p className="text-sm text-muted-foreground">
              A status appears here when the sync first sees it. A campaign rule wins over "every campaign".
              {statuses.data && ` ${unmapped.length} of ${statusItems.length} not mapped.`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Segmented
              ariaLabel="Which statuses"
              value={show}
              onChange={(v) => setPageParams({ show: v === "all" ? null : v }, { keepPage: true })}
              options={[
                { value: "all", label: "All" },
                { value: "unmapped", label: "Not mapped" },
              ]}
            />
            <ExportButtons
              title="Status mapping"
              fileBase="status-mapping"
              columns={statusColumns}
              rows={statuses.data ? statusRows : undefined}
              subtitle={show === "unmapped" ? "Statuses not mapped for every campaign" : "All statuses"}
            />
          </div>
        </div>
        {statuses.isError ? (
          <ErrorState error={statuses.error} title="Could not load the statuses" onRetry={() => void statuses.refetch()} />
        ) : (
          <DataTable
            columns={statusColumns}
            rows={statuses.data ? statusRows : undefined}
            rowKey={(s) => s.status}
            isLoading={statuses.isPending || categories.isPending}
            empty={show === "unmapped" ? "Every status is mapped." : "No statuses seen yet."}
            caption="VICIdial statuses and their outcome category"
          />
        )}
      </section>

      <CategorySheet
        open={sheetOpen}
        category={editing}
        onClose={() => setPageParams({ category: null }, { keepPage: true })}
      />
    </div>
  );
}
