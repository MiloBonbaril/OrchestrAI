import { useState } from "react";
import { Activity as ActivityIcon } from "lucide-react";
import { api } from "../api.ts";
import { ActivityRow } from "../components/ActivityRow.tsx";
import { Empty, ErrorBox, Loading, PageHeader } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import { cn } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Activity } from "../types.ts";

const FILTERS: { id: Activity["entityType"] | ""; label: string }[] = [
  { id: "", label: "Tout" },
  { id: "task", label: "Tâches" },
  { id: "agent", label: "Agents" },
  { id: "message", label: "Messages" },
  { id: "run", label: "Exécutions" },
  { id: "approval", label: "Approbations" },
  { id: "org", label: "Organisation" },
];

export default function ActivityPage() {
  const { orgId } = useOrg();
  const [filter, setFilter] = useState<Activity["entityType"] | "">("");
  const [limit, setLimit] = useState(100);
  const res = useResource(() => api.listActivity(orgId, limit), [orgId, limit], { live: ["activity.created"], debounceMs: 500 });
  const list = (res.data ?? []).filter((a) => !filter || a.entityType === filter);

  return (
    <div>
      <PageHeader title="Activité" subtitle="Journal complet de tout ce qui se passe dans l'organisation." />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={cn("cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition", filter === f.id ? "border-accent bg-accent/15 text-fg" : "border-line2 text-muted hover:text-fg")}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="card overflow-hidden">
        {res.loading && !res.data && <Loading />}
        {res.error && !res.data && (
          <div className="p-3">
            <ErrorBox message={res.error} onRetry={res.reload} />
          </div>
        )}
        {res.data && list.length === 0 && <Empty icon={<ActivityIcon size={28} />} title="Aucune activité" />}
        <div className="divide-y divide-line">
          {list.map((a) => (
            <ActivityRow key={a.id} a={a} />
          ))}
        </div>
      </div>
      {res.data && res.data.length >= limit && (
        <div className="mt-3 text-center">
          <button className="btn" onClick={() => setLimit((l) => l + 200)}>
            Charger plus
          </button>
        </div>
      )}
    </div>
  );
}
