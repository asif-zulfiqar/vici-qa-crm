// Admin: settings (R22). One card per key of the settings registry in @vici/shared (key,
// description, value). hr.shifts has its own per-team table; other keys get an input that
// follows their type. Only registry keys exist; the API checks every value.
import type { AdminSetting } from "@vici/shared";
import { PageHeader } from "@/components/page-header";
import { ErrorState, Spinner } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { useAdminSettings, useAdminUsers } from "@/hooks/use-admin";
import { useCan } from "@/hooks/use-can";
import { formatStamp } from "@/lib/time";
import { GenericSetting } from "./generic-setting";
import { ShiftsEditor } from "./shifts-editor";

function SettingCard({ setting, changedBy }: { setting: AdminSetting; changedBy: string | null }) {
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-1">
          <h2 className="font-mono text-sm font-semibold">{setting.key}</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">{setting.description}</p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          {setting.isDefault ? (
            <Badge variant="secondary">Default value</Badge>
          ) : (
            setting.updatedAt && (
              <span>
                Changed {formatStamp(setting.updatedAt)}
                {changedBy && ` by ${changedBy}`}
              </span>
            )
          )}
        </div>
      </div>
      {setting.key === "hr.shifts" ? <ShiftsEditor setting={setting} /> : <GenericSetting setting={setting} />}
    </section>
  );
}

export function AdminSettingsPage() {
  const settings = useAdminSettings();
  // Who changed a setting: only users.manage may read the user list.
  const canSeeUsers = useCan("users.manage");
  const users = useAdminUsers(canSeeUsers);
  const emailOf = (id: string | null) => (id ? (users.data?.items.find((u) => u.id === id)?.email ?? null) : null);

  return (
    <div>
      <PageHeader title="Settings" description="App settings. A change is used by the next sync, report or QA run." />
      {settings.isError && (
        <ErrorState error={settings.error} title="Could not load the settings" onRetry={() => void settings.refetch()} />
      )}
      {settings.isPending && <Spinner />}
      <div className="grid gap-4">
        {settings.data?.items.map((s) => (
          // Keyed by the setting only: a refetch never throws away unsaved edits.
          <SettingCard key={s.key} setting={s} changedBy={emailOf(s.updatedBy)} />
        ))}
      </div>
    </div>
  );
}
