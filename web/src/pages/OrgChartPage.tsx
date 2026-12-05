import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Crown, Plus, Users } from "lucide-react";
import { CreateAgentModal } from "../components/AgentForm.tsx";
import { AgentAvatar, BoardAvatar } from "../components/Participant.tsx";
import { Empty, PageHeader, StatusDot } from "../components/ui.tsx";
import { AGENT_STATUS_LABEL, cn } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Agent } from "../types.ts";

export default function OrgChartPage() {
  const { orgId, org, agents } = useOrg();
  const [creating, setCreating] = useState<{ reportsTo: string | null } | null>(null);

  const { roots, children } = useMemo(() => {
    const ids = new Set(agents.map((a) => a.id));
    const children = new Map<string | null, Agent[]>();
    for (const a of agents) {
      const key = a.reportsTo && ids.has(a.reportsTo) ? a.reportsTo : null;
      const l = children.get(key) ?? [];
      l.push(a);
      children.set(key, l);
    }
    return { roots: children.get(null) ?? [], children };
  }, [agents]);

  const renderAgent = (a: Agent, seen: Set<string>) => {
    if (seen.has(a.id)) return null;
    const next = new Set(seen).add(a.id);
    const kids = children.get(a.id) ?? [];
    return (
      <li key={a.id}>
        <AgentNode agent={a} orgId={orgId} reports={kids.length} onAdd={() => setCreating({ reportsTo: a.id })} />
        {kids.length > 0 && <ul>{kids.map((k) => renderAgent(k, next))}</ul>}
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        title="Organigramme"
        subtitle="Le Conseil au sommet, puis les agents selon leur manager. Cliquez sur un agent pour l'ouvrir."
        actions={
          <button className="btn btn-primary" onClick={() => setCreating({ reportsTo: null })}>
            <Plus size={15} /> Nouvel agent
          </button>
        }
      />

      {agents.length === 0 ? (
        <div className="card">
          <Empty icon={<Users size={30} />} title="Aucun agent dans cette organisation">
            Ajoutez un premier agent rattaché au Conseil, puis construisez la hiérarchie en dessous.
            <div className="mt-3">
              <button className="btn btn-primary" onClick={() => setCreating({ reportsTo: null })}>
                <Plus size={15} /> Créer un agent
              </button>
            </div>
          </Empty>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <div className="tree flex min-w-max justify-center px-6 py-8">
            <ul className="pt-0!">
              <li>
                <div className="flex w-56 flex-col items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-center">
                  <BoardAvatar size={40} />
                  <div className="flex items-center gap-1 text-sm font-semibold text-amber-200">
                    <Crown size={13} /> Conseil
                  </div>
                  <div className="line-clamp-2 text-xs text-amber-200/70">{org.name}</div>
                  <button className="btn btn-sm mt-1" onClick={() => setCreating({ reportsTo: null })}>
                    <Plus size={12} /> Agent
                  </button>
                </div>
                {roots.length > 0 && <ul>{roots.map((r) => renderAgent(r, new Set()))}</ul>}
              </li>
            </ul>
          </div>
        </div>
      )}

      <CreateAgentModal open={!!creating} onClose={() => setCreating(null)} defaultReportsTo={creating?.reportsTo ?? null} />
    </div>
  );
}

function AgentNode({ agent, orgId, reports, onAdd }: { agent: Agent; orgId: string; reports: number; onAdd: () => void }) {
  return (
    <div
      className={cn("group relative w-52 rounded-xl border bg-panel2 transition hover:bg-hover", agent.status === "running" ? "border-emerald-500/50" : "border-line2")}
      style={{ borderTopColor: agent.color, borderTopWidth: 2 }}
    >
      <Link to={`/o/${orgId}/agents/${agent.id}`} className="flex flex-col items-center gap-1 px-3 pb-3 pt-3 text-center">
        <span className="absolute right-2.5 top-2.5" title={AGENT_STATUS_LABEL[agent.status]}>
          <StatusDot status={agent.status} size={9} />
        </span>
        <AgentAvatar agent={agent} size={42} />
        <div className="mt-0.5 w-full truncate text-sm font-semibold">{agent.name}</div>
        <div className="w-full truncate text-xs text-muted">{agent.role}</div>
        <div className="mt-0.5 text-[10px] text-faint">
          {AGENT_STATUS_LABEL[agent.status]}
          {reports > 0 && ` · ${reports} rapport${reports > 1 ? "s" : ""}`}
        </div>
      </Link>
      <button
        onClick={onAdd}
        title={`Ajouter un subordonné à ${agent.name}`}
        className="absolute -bottom-2.5 left-1/2 z-10 flex h-5 w-5 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-line2 bg-panel text-muted opacity-100 transition hover:bg-accent hover:text-white md:opacity-0 md:group-hover:opacity-100"
      >
        <Plus size={12} />
      </button>
    </div>
  );
}
