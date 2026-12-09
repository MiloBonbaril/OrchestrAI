import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { api } from "./api.ts";
import { useResource } from "./hooks.ts";
import { useLiveEvent } from "./live.ts";
import { BOARD } from "./lib.ts";
import type { Agent, Org, OrgStats } from "./types.ts";

interface OrgCtx {
  orgId: string;
  org: Org;
  agents: Agent[];
  stats: OrgStats | undefined;
  agentById: (id: string | null | undefined) => Agent | undefined;
  reloadOrg: () => void;
  reloadAgents: () => void;
  reloadStats: () => void;
  /** replaces agent ids found in free text by the agent names */
  resolveText: (text: string) => string;
  /** human-readable name of any participant id */
  nameOf: (id: string) => string;
}

const Ctx = createContext<OrgCtx | null>(null);

const STATS_EVENTS = [
  "agent.updated",
  "agent.deleted",
  "task.updated",
  "task.deleted",
  "message.created",
  "run.updated",
  "approval.updated",
] as const;

export function OrgProvider({ orgId, children }: { orgId: string; children: ReactNode }) {
  const org = useResource(() => api.getOrg(orgId), [orgId], { live: ["org.updated"] });
  const agents = useResource(() => api.listAgents(orgId), [orgId], { live: [] });
  const stats = useResource(() => api.stats(orgId), [orgId], { live: STATS_EVENTS, debounceMs: 600 });

  const setAgents = agents.setData;
  useLiveEvent((e) => {
    if (e.type === "agent.updated") {
      const a = e.data as Agent;
      setAgents((list) => {
        if (!list) return list;
        const i = list.findIndex((x) => x.id === a.id);
        if (i === -1) return [...list, a];
        const copy = list.slice();
        copy[i] = a;
        return copy;
      });
    } else if (e.type === "agent.deleted") {
      const { id } = e.data as { id: string };
      // reports get re-attached server-side: refetch for fresh reportsTo values
      setAgents((list) => list?.filter((x) => x.id !== id));
      agents.reload();
    } else if (e.type === "org.updated") {
      org.setData(e.data as Org);
    }
  }, ["agent.updated", "agent.deleted", "org.updated"]);

  const list = agents.data;
  const byId = useMemo(() => new Map((list ?? []).map((a) => [a.id, a])), [list]);
  const agentById = useCallback((id: string | null | undefined) => (id ? byId.get(id) : undefined), [byId]);

  const resolveText = useMemo(() => {
    const ids = [...byId.keys()].sort((a, b) => b.length - a.length);
    if (!ids.length) return (t: string) => t;
    const re = new RegExp(ids.map((i) => i.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
    return (t: string) => t.replace(re, (m) => byId.get(m)?.name ?? m);
  }, [byId]);

  const nameOf = useCallback(
    (id: string) => (id === BOARD ? "Conseil" : id === "system" ? "Système" : (byId.get(id)?.name ?? "Agent supprimé")),
    [byId],
  );

  const value = useMemo<OrgCtx | null>(
    () =>
      org.data && list
        ? {
            orgId,
            org: org.data,
            agents: list,
            stats: stats.data,
            agentById,
            reloadOrg: org.reload,
            reloadAgents: agents.reload,
            reloadStats: stats.reload,
            resolveText,
            nameOf,
          }
        : null,
    [orgId, org.data, list, stats.data, agentById, org.reload, agents.reload, stats.reload, resolveText, nameOf],
  );

  if (org.error && !org.data) return <OrgLoadError message={org.error} />;
  if (agents.error && !list) return <OrgLoadError message={agents.error} />;
  if (!value) return <div className="flex h-full items-center justify-center text-sm text-muted">Chargement de l'organisation…</div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function OrgLoadError({ message }: { message: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="text-lg font-semibold">Organisation introuvable</div>
      <div className="max-w-md text-sm text-muted">{message}</div>
      <a href="/" className="btn btn-primary">
        Retour à l'accueil
      </a>
    </div>
  );
}

export function useOptionalOrg(): OrgCtx | null {
  return useContext(Ctx);
}

export function useOrg(): OrgCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("OrgProvider manquant");
  return c;
}
