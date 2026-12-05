import { useState } from "react";
import { Link } from "react-router";
import { Plus, Search, Users } from "lucide-react";
import { CreateAgentModal } from "../components/AgentForm.tsx";
import { AgentAvatar, Who } from "../components/Participant.tsx";
import { AgentStatusChip, Empty, PageHeader } from "../components/ui.tsx";
import { timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";

export default function AgentsPage() {
  const { orgId, agents } = useOrg();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const f = q.trim().toLowerCase();
  const list = agents.filter((a) => !f || `${a.name} ${a.role}`.toLowerCase().includes(f));

  return (
    <div>
      <PageHeader
        title="Agents"
        subtitle={`${agents.length} agent${agents.length > 1 ? "s" : ""}`}
        actions={
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Nouvel agent
          </button>
        }
      />
      <div className="relative mb-3 max-w-sm">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
        <input className="input pl-8" placeholder="Rechercher un agent…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card overflow-hidden">
        {list.length === 0 ? (
          <Empty icon={<Users size={28} />} title={agents.length ? "Aucun résultat" : "Aucun agent"} />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((a) => (
              <li key={a.id}>
                <Link to={`/o/${orgId}/agents/${a.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-hover/50">
                  <AgentAvatar agent={a} size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{a.name}</span>
                      {a.canHire && <span className="rounded bg-hover px-1.5 py-0.5 text-[10px] text-muted">recrute</span>}
                    </div>
                    <div className="truncate text-xs text-muted">{a.role}</div>
                  </div>
                  <div className="hidden w-44 min-w-0 text-xs text-muted md:block">
                    <div className="text-faint">Manager</div>
                    <Who id={a.reportsTo ?? "board"} link={false} className="max-w-full" size={16} />
                  </div>
                  <div className="hidden w-28 text-xs text-muted lg:block">
                    <div className="text-faint">Dernière exécution</div>
                    {a.lastRunAt ? timeAgo(a.lastRunAt) : "jamais"}
                  </div>
                  <AgentStatusChip status={a.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <CreateAgentModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
