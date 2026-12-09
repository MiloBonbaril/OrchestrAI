import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Copy, Eye, EyeOff, MessagesSquare, Pause, Play, Plug, Plus, RefreshCw, RotateCcw, Save, Trash2, Zap } from "lucide-react";
import { api } from "../api.ts";
import { AgentFields, draftEqual, draftFromAgent, draftToPayload, type AgentDraft } from "../components/AgentForm.tsx";
import { ChatThread } from "../components/ChatThread.tsx";
import { useConfirm } from "../components/Confirm.tsx";
import { Modal } from "../components/Modal.tsx";
import { AgentAvatar, Who } from "../components/Participant.tsx";
import { RunDetailView } from "../components/RunDetailView.tsx";
import { CreateTaskModal } from "../components/TaskForm.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { useToast } from "../components/Toast.tsx";
import { AgentStatusChip, Empty, ErrorBox, Field, Loading, RunStatusChip, Tabs } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import { BOARD, TRIGGER_LABEL, cn, descendantIds, formatDuration, formatTokens, timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Agent } from "../types.ts";

type Tab = "profil" | "taches" | "messages" | "runs";

export default function AgentDetail() {
  const { agentId = "" } = useParams();
  const { orgId, agentById, reloadAgents } = useOrg();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const agent = agentById(agentId);
  const [waking, setWaking] = useState(false);
  const [reason, setReason] = useState("");

  const tab = (sp.get("tab") as Tab) || "profil";
  const setTab = (t: Tab) => setSp({ tab: t }, { replace: true });

  if (!agent) {
    return (
      <div className="card">
        <Empty title="Agent introuvable">
          Il a peut-être été supprimé.{" "}
          <Link to={`/o/${orgId}/agents`} className="text-accent hover:underline">
            Retour à la liste
          </Link>
        </Empty>
      </div>
    );
  }

  const wake = async () => {
    const r = await toast.run(() => api.wakeAgent(agent.id, reason.trim() || undefined), "Agent réveillé");
    if (r) {
      setWaking(false);
      setReason("");
      reloadAgents();
      setSp({ tab: "runs", run: r.id }, { replace: true });
    }
  };
  const togglePause = async () => {
    await toast.run(() => (agent.status === "paused" ? api.resumeAgent(agent.id) : api.pauseAgent(agent.id)), agent.status === "paused" ? "Agent repris" : "Agent mis en pause");
    reloadAgents();
  };
  const remove = async () => {
    const ok = await confirm({
      title: `Supprimer ${agent.name} ?`,
      message: "Ses subordonnés seront rattachés à son manager et ses tâches ne seront plus assignées. Cette action est définitive.",
      confirmLabel: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    const r = await toast.run(() => api.deleteAgent(agent.id), "Agent supprimé");
    if (r) {
      reloadAgents();
      nav(`/o/${orgId}/agents`, { replace: true });
    }
  };

  return (
    <div>
      <Link to={`/o/${orgId}/agents`} className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
        <ArrowLeft size={13} /> Agents
      </Link>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <AgentAvatar agent={agent} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="h-page truncate">{agent.name}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span>{agent.role}</span>
            <AgentStatusChip status={agent.status} />
            <span className="text-xs text-faint">Dernière exécution : {agent.lastRunAt ? timeAgo(agent.lastRunAt) : "jamais"}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => setWaking(true)}>
            <Zap size={14} /> Réveiller
          </button>
          <button className="btn" onClick={togglePause}>
            {agent.status === "paused" ? (
              <>
                <Play size={14} /> Reprendre
              </>
            ) : (
              <>
                <Pause size={14} /> Pause
              </>
            )}
          </button>
          <button className="btn btn-danger" onClick={remove}>
            <Trash2 size={14} /> Supprimer
          </button>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: "profil", label: "Profil" },
          { id: "taches", label: "Tâches" },
          { id: "messages", label: "Messages" },
          { id: "runs", label: "Exécutions" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "profil" && <ProfileTab agent={agent} />}
      {tab === "taches" && <TasksTab agent={agent} />}
      {tab === "messages" && <MessagesTab agent={agent} />}
      {tab === "runs" && <RunsTab agent={agent} runId={sp.get("run")} setRun={(id) => setSp(id ? { tab: "runs", run: id } : { tab: "runs" })} />}

      <Modal
        open={waking}
        onClose={() => setWaking(false)}
        title={`Réveiller ${agent.name}`}
        footer={
          <>
            <button className="btn" onClick={() => setWaking(false)}>
              Annuler
            </button>
            <button className="btn btn-primary" onClick={wake}>
              <Zap size={14} /> Lancer une exécution
            </button>
          </>
        }
      >
        <Field label="Raison (optionnel)" hint="Elle sera transmise à l'agent dans son prompt.">
          <textarea className="input min-h-24" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Fais le point sur tes tâches en cours…" />
        </Field>
      </Modal>
    </div>
  );
}

/* ------------------------------ Profil ------------------------------ */

function ProfileTab({ agent }: { agent: Agent }) {
  const { agents, reloadAgents } = useOrg();
  const toast = useToast();
  const base = useMemo(() => draftFromAgent(agent), [agent]);
  const [draft, setDraft] = useState<AgentDraft>(base);
  const prevBase = useRef(base);
  const [saving, setSaving] = useState(false);
  const contacts = useResource(() => api.contacts(agent.id), [agent.id, agent.reportsTo], { live: ["agent.updated", "agent.deleted"] });

  // pick up server-side changes (e.g. a manager edited this agent) unless there are local edits
  useEffect(() => {
    if (draftEqual(draft, prevBase.current)) setDraft(base);
    prevBase.current = base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  const dirty = !draftEqual(draft, base);
  const exclude = useMemo(() => new Set([agent.id, ...descendantIds(agents, agent.id)]), [agents, agent.id]);
  const valid = draft.name.trim() && draft.role.trim();

  const save = async () => {
    setSaving(true);
    const r = await toast.run(() => api.patchAgent(agent.id, draftToPayload(draft)), "Profil enregistré");
    setSaving(false);
    if (r) reloadAgents();
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="card p-4 sm:p-5">
        <AgentFields draft={draft} onChange={setDraft} excludeManagers={exclude} />
        <div className="sticky bottom-0 -mx-4 mt-5 flex items-center justify-end gap-2 border-t border-line bg-panel/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5">
          {dirty && <span className="mr-auto text-xs text-amber-300">Modifications non enregistrées</span>}
          <button className="btn" disabled={!dirty || saving} onClick={() => setDraft(base)}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={!dirty || !valid || saving} onClick={save}>
            <Save size={14} /> {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-semibold">Contacts autorisés</h3>
          {contacts.loading && !contacts.data && <Loading label="" />}
          {contacts.error && <ErrorBox message={contacts.error} onRetry={contacts.reload} />}
          {contacts.data && (
            <div className="space-y-3 text-sm">
              <ContactGroup label="Manager" ids={contacts.data.manager ? [contacts.data.manager] : [BOARD]} />
              <ContactGroup label="Pairs" ids={contacts.data.peers} />
              <ContactGroup label="Subordonnés directs" ids={contacts.data.reports} />
            </div>
          )}
        </div>
        <SessionCard agent={agent} />
        <McpAccessCard agent={agent} />
        <div className="card p-4 text-xs text-muted">
          <div className="mb-1 text-sm font-semibold text-fg">Informations</div>
          <div>Créé {timeAgo(agent.createdAt)}</div>
          <div>Mis à jour {timeAgo(agent.updatedAt)}</div>
          <div className="mt-1 font-mono text-[10px] text-faint">{agent.id}</div>
        </div>
      </div>
    </div>
  );
}

function SessionCard({ agent }: { agent: Agent }) {
  const { reloadAgents } = useOrg();
  const toast = useToast();
  const confirm = useConfirm();
  const s = agent.session;
  const pct = s?.contextTokens && s.contextWindow ? Math.min(100, (s.contextTokens / s.contextWindow) * 100) : null;
  const reset = async () => {
    const ok = await confirm({
      title: "Nouvelle conversation ?",
      message: `${agent.name} oubliera le fil de ses réveils précédents (ses notes, tâches et messages restent). Utile si le contexte est encombré ou si l'agent tourne en rond.`,
      confirmLabel: "Repartir de zéro",
    });
    if (!ok) return;
    if (await toast.run(() => api.resetSession(agent.id), "Conversation réinitialisée")) reloadAgents();
  };
  return (
    <div className="card p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
        <MessagesSquare size={14} /> Conversation Codex
      </h3>
      {agent.sessionMode === "fresh" ? (
        <p className="text-xs text-muted">Nouvelle conversation à chaque réveil : rien n'est conservé hormis NOTES.md.</p>
      ) : !s ? (
        <p className="text-xs text-muted">Aucune conversation en cours : elle démarrera au prochain réveil.</p>
      ) : (
        <div className="space-y-2.5 text-xs">
          <div className="flex justify-between text-muted">
            <span>{s.turns} réveil(s) dans ce fil</span>
            <span>depuis {timeAgo(s.startedAt)}</span>
          </div>
          {pct !== null && (
            <div>
              <div className="mb-1 flex justify-between text-muted">
                <span>Contexte utilisé</span>
                <span className="tabular-nums">
                  {formatTokens(s.contextTokens!)} / {formatTokens(s.contextWindow!)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-hover">
                <div className={cn("h-full rounded-full", pct > 80 ? "bg-amber-500" : "bg-accent")} style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}
          <div className="truncate font-mono text-[10px] text-faint" title={s.threadId}>
            thread {s.threadId}
          </div>
          <button className="btn btn-sm w-full" onClick={reset} disabled={agent.status === "running"}>
            <RotateCcw size={12} /> Nouvelle conversation
          </button>
        </div>
      )}
    </div>
  );
}

function McpAccessCard({ agent }: { agent: Agent }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [shown, setShown] = useState(false);
  const access = useResource(() => api.agentMcp(agent.id), [agent.id], { enabled: shown });
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copié`);
    } catch {
      toast.error("Copie impossible");
    }
  };
  const rotate = async () => {
    const ok = await confirm({ title: "Régénérer le jeton ?", message: "Les clients MCP qui utilisent l'ancien jeton seront déconnectés.", confirmLabel: "Régénérer" });
    if (!ok) return;
    const r = await toast.run(() => api.rotateAgentMcp(agent.id), "Nouveau jeton généré");
    if (r) access.setData(r);
  };
  const a = access.data;
  const snippet = a ? `claude mcp add --transport http orchestrai-${agent.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")} ${a.url} --header "Authorization: Bearer ${a.token}"` : "";
  return (
    <div className="card p-4">
      <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
        <Plug size={14} /> Accès MCP
      </h3>
      <p className="text-xs text-muted">Un client MCP externe peut agir comme {agent.name}, avec les mêmes droits que ses outils.</p>
      {!shown ? (
        <button className="btn btn-sm mt-2 w-full" onClick={() => setShown(true)}>
          <Eye size={12} /> Afficher le jeton
        </button>
      ) : !a ? (
        <Loading label="" />
      ) : (
        <div className="mt-2 space-y-2 text-xs">
          <div className="truncate font-mono text-[11px] text-muted" title={a.url}>
            {a.url}
          </div>
          <div className="flex items-center gap-1">
            <code className="min-w-0 flex-1 truncate rounded bg-base px-2 py-1 font-mono text-[11px]">{a.token}</code>
            <button className="btn btn-ghost btn-sm" onClick={() => copy(a.token, "Jeton")} aria-label="Copier le jeton">
              <Copy size={12} />
            </button>
          </div>
          <button className="btn btn-sm w-full" onClick={() => copy(snippet, "Commande Claude Code")}>
            <Copy size={12} /> Commande « claude mcp add »
          </button>
          <div className="flex gap-1">
            <button className="btn btn-ghost btn-sm flex-1" onClick={() => setShown(false)}>
              <EyeOff size={12} /> Masquer
            </button>
            <button className="btn btn-ghost btn-sm flex-1" onClick={rotate}>
              <RefreshCw size={12} /> Régénérer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ContactGroup({ label, ids }: { label: string; ids: string[] }) {
  return (
    <div>
      <div className="mb-1 text-xs text-faint">{label}</div>
      {ids.length === 0 ? (
        <div className="text-xs text-faint">Aucun</div>
      ) : (
        <div className="flex flex-wrap gap-x-3 gap-y-1.5">
          {ids.map((id) => (
            <Who key={id} id={id} size={20} className="text-sm" />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Tâches ------------------------------ */

function TasksTab({ agent }: { agent: Agent }) {
  const { orgId } = useOrg();
  const [creating, setCreating] = useState(false);
  const tasks = useResource(() => api.listTasks(orgId, { assigneeId: agent.id }), [orgId, agent.id], { live: ["task.updated", "task.deleted", "comment.created"] });
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={15} /> Assigner une tâche
        </button>
      </div>
      <div className="card overflow-hidden">
        {tasks.loading && !tasks.data && <Loading />}
        {tasks.error && <div className="p-3"><ErrorBox message={tasks.error} onRetry={tasks.reload} /></div>}
        {tasks.data && tasks.data.length === 0 && <Empty title="Aucune tâche assignée" />}
        {tasks.data && tasks.data.length > 0 && (
          <div className="divide-y divide-line">
            {tasks.data.map((t) => (
              <TaskRow key={t.id} task={t} showAssignee={false} />
            ))}
          </div>
        )}
      </div>
      <CreateTaskModal open={creating} onClose={() => setCreating(false)} defaults={{ assigneeId: agent.id }} />
    </div>
  );
}

/* ------------------------------ Messages ------------------------------ */

function MessagesTab({ agent }: { agent: Agent }) {
  const { orgId } = useOrg();
  const convs = useResource(() => api.listConversations(orgId), [orgId], { live: ["message.created"] });
  const others = (convs.data ?? []).filter((c) => c.a !== BOARD && c.b !== BOARD && (c.a === agent.id || c.b === agent.id));
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="card flex h-[65dvh] min-h-96 flex-col overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm font-semibold">
          <Who id={BOARD} link={false} /> <span className="text-faint">↔</span> <Who id={agent.id} link={false} />
        </div>
        <ChatThread a={BOARD} b={agent.id} className="flex-1" />
      </div>
      <div className="card h-fit">
        <div className="border-b border-line px-4 py-2.5 text-sm font-semibold">Conversations avec ses collègues</div>
        <div className="px-4 pt-2 text-[11px] text-faint">Lecture seule (observation)</div>
        {convs.loading && !convs.data && <Loading />}
        {convs.data && others.length === 0 && <Empty title="Aucune conversation" />}
        <ul className="divide-y divide-line">
          {others.map((c) => {
            const other = c.a === agent.id ? c.b : c.a;
            return (
              <li key={`${c.a}:${c.b}`}>
                <Link to={`/o/${orgId}/messages/${c.a}/${c.b}`} className="block px-4 py-2.5 transition hover:bg-hover/50">
                  <div className="flex items-center justify-between gap-2">
                    <Who id={other} link={false} className="text-sm" />
                    <span className="shrink-0 text-[11px] text-faint">{timeAgo(c.lastMessage.createdAt)}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">{c.lastMessage.body}</p>
                  <div className="mt-0.5 text-[10px] text-faint">{c.count} message(s)</div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* ------------------------------ Exécutions ------------------------------ */

function RunsTab({ agent, runId, setRun }: { agent: Agent; runId: string | null; setRun: (id: string | null) => void }) {
  const { orgId } = useOrg();
  const runs = useResource(() => api.listRuns(orgId, { agentId: agent.id, limit: 50 }), [orgId, agent.id], { live: ["run.updated"] });
  if (runId) return <RunDetailView runId={runId} onBack={() => setRun(null)} />;
  return (
    <div className="card overflow-hidden">
      {runs.loading && !runs.data && <Loading />}
      {runs.error && <div className="p-3"><ErrorBox message={runs.error} onRetry={runs.reload} /></div>}
      {runs.data && runs.data.length === 0 && <Empty title="Aucune exécution">Réveillez l'agent ou assignez-lui une tâche pour lancer un heartbeat.</Empty>}
      <ul className="divide-y divide-line">
        {runs.data?.map((r) => (
          <li key={r.id}>
            <button onClick={() => setRun(r.id)} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition hover:bg-hover/50">
              <RunStatusChip status={r.status} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{r.summary || r.error || r.reason || TRIGGER_LABEL[r.trigger]}</div>
                <div className="text-xs text-faint">
                  {TRIGGER_LABEL[r.trigger]} · {r.actions.length} action(s){r.steers ? ` · ${r.steers} reçu(s) en direct` : ""}
                  {r.usage ? ` · ${r.usage.inputTokens + r.usage.outputTokens} tokens` : ""}
                </div>
              </div>
              <div className="hidden text-right text-xs text-faint sm:block">
                <div>{timeAgo(r.createdAt)}</div>
                <div>{r.startedAt ? formatDuration(r.startedAt, r.finishedAt) : ""}</div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
