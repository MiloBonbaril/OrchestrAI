import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { KanbanSquare, List, MessageSquare, Plus, Search, CornerDownRight } from "lucide-react";
import { api } from "../api.ts";
import { AgentAvatar } from "../components/Participant.tsx";
import { CreateTaskModal, StatusSelect } from "../components/TaskForm.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { useToast } from "../components/Toast.tsx";
import { Empty, ErrorBox, Loading, PageHeader, PriorityChip } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import { PRIORITY_LABEL, STATUS_LABEL, STATUS_STYLE, cn } from "../lib.ts";
import { useOrg } from "../org.tsx";
import { TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskStatus } from "../types.ts";

export default function TasksPage() {
  const { orgId, agents, agentById } = useOrg();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const view = sp.get("view") === "list" ? "list" : "kanban";
  const fStatus = sp.get("status") ?? "";
  const fAssignee = sp.get("assignee") ?? "";
  const fPriority = sp.get("priority") ?? "";
  const q = sp.get("q") ?? "";
  const [creating, setCreating] = useState<{ status?: TaskStatus } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);

  const tasks = useResource(() => api.listTasks(orgId), [orgId], { live: ["task.updated", "task.deleted", "comment.created"] });
  const { setData, reload } = tasks;

  const setParam = (k: string, v: string) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );

  const all = tasks.data ?? [];
  const byId = useMemo(() => new Map(all.map((t) => [t.id, t])), [all]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter((t) => {
      if (fAssignee === "none" ? t.assigneeId : fAssignee && t.assigneeId !== fAssignee) return false;
      if (fPriority && t.priority !== fPriority) return false;
      if (view === "list" && fStatus && t.status !== fStatus) return false;
      if (s && !`${t.key} ${t.title}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [all, q, fAssignee, fPriority, fStatus, view]);

  const move = async (id: string, status: TaskStatus) => {
    const cur = byId.get(id);
    if (!cur || cur.status === status) return;
    setData((l) => l?.map((t) => (t.id === id ? { ...t, status } : t)));
    const r = await toast.run(() => api.patchTask(id, { status }));
    if (!r) reload();
  };

  const hasFilter = !!(fStatus || fAssignee || fPriority || q);

  return (
    <div>
      <PageHeader
        title="Tâches"
        subtitle={`${filtered.length}${hasFilter ? ` / ${all.length}` : ""} tâche${filtered.length > 1 ? "s" : ""}`}
        actions={
          <>
            <div className="flex rounded-lg border border-line2 bg-panel p-0.5">
              <ViewBtn active={view === "kanban"} onClick={() => setParam("view", "")} icon={<KanbanSquare size={14} />} label="Kanban" />
              <ViewBtn active={view === "list"} onClick={() => setParam("view", "list")} icon={<List size={14} />} label="Liste" />
            </div>
            <button className="btn btn-primary" onClick={() => setCreating({})}>
              <Plus size={15} /> Nouvelle tâche
            </button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1 sm:max-w-60">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input py-1.5 pl-8" placeholder="Rechercher…" value={q} onChange={(e) => setParam("q", e.target.value)} />
        </div>
        <select className="input w-auto py-1.5" value={fAssignee} onChange={(e) => setParam("assignee", e.target.value)}>
          <option value="">Tous les assignés</option>
          <option value="none">Non assignées</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.avatar} {a.name}
            </option>
          ))}
        </select>
        <select className="input w-auto py-1.5" value={fPriority} onChange={(e) => setParam("priority", e.target.value)}>
          <option value="">Toutes priorités</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
        {view === "list" && (
          <select className="input w-auto py-1.5" value={fStatus} onChange={(e) => setParam("status", e.target.value)}>
            <option value="">Tous statuts</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        )}
        {hasFilter && (
          <button className="btn btn-ghost btn-sm" onClick={() => setSp(view === "list" ? { view: "list" } : {}, { replace: true })}>
            Effacer les filtres
          </button>
        )}
      </div>

      {tasks.loading && !tasks.data && <Loading />}
      {tasks.error && !tasks.data && <ErrorBox message={tasks.error} onRetry={reload} />}

      {tasks.data && view === "list" && (
        <div className="card overflow-hidden">
          {filtered.length === 0 ? (
            <Empty icon={<List size={28} />} title={all.length ? "Aucune tâche ne correspond aux filtres" : "Aucune tâche"} />
          ) : (
            <div className="divide-y divide-line">
              {[...filtered]
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map((t) => (
                  <TaskRow key={t.id} task={t} />
                ))}
            </div>
          )}
        </div>
      )}

      {tasks.data && view === "kanban" && (
        <div className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-4 md:-mx-6 md:scroll-px-6 md:px-6">
          {TASK_STATUSES.map((status) => {
            const col = filtered.filter((t) => t.status === status).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            const over = overCol === status && dragId !== null;
            return (
              <section
                key={status}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (overCol !== status) setOverCol(status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverCol((c) => (c === status ? null : c));
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain") || dragId;
                  setOverCol(null);
                  setDragId(null);
                  if (id) void move(id, status);
                }}
                className={cn(
                  "flex max-h-[calc(100dvh-14rem)] min-h-48 w-[78vw] max-w-72 shrink-0 snap-start flex-col rounded-xl border bg-panel/60 transition sm:w-72",
                  over ? "border-accent bg-accent/5" : "border-line",
                )}
              >
                <header className="flex items-center gap-2 px-3 py-2.5">
                  <span className={cn("h-2 w-2 rounded-full", STATUS_STYLE[status].bar)} />
                  <h2 className="text-sm font-semibold">{STATUS_LABEL[status]}</h2>
                  <span className="rounded-full bg-hover px-1.5 text-xs text-muted">{col.length}</span>
                  <button className="btn btn-ghost btn-sm ml-auto" onClick={() => setCreating({ status })} aria-label={`Ajouter dans ${STATUS_LABEL[status]}`}>
                    <Plus size={14} />
                  </button>
                </header>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                  {col.map((t) => (
                    <KanbanCard
                      key={t.id}
                      task={t}
                      parent={t.parentId ? byId.get(t.parentId) : undefined}
                      dragging={dragId === t.id}
                      onDragStart={() => setDragId(t.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverCol(null);
                      }}
                      onMove={(s) => move(t.id, s)}
                      assigneeColor={agentById(t.assigneeId)?.color}
                    />
                  ))}
                  {col.length === 0 && <div className="rounded-lg border border-dashed border-line py-6 text-center text-xs text-faint">Déposez une tâche ici</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <CreateTaskModal open={!!creating} onClose={() => setCreating(null)} defaults={{ status: creating?.status, assigneeId: fAssignee && fAssignee !== "none" ? fAssignee : null }} />
    </div>
  );
}

function ViewBtn({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button onClick={onClick} className={cn("flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition", active ? "bg-hover text-fg" : "text-muted hover:text-fg")}>
      {icon} {label}
    </button>
  );
}

function KanbanCard({
  task,
  parent,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
  assigneeColor,
}: {
  task: Task;
  parent?: Task;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (s: TaskStatus) => void;
  assigneeColor?: string;
}) {
  const { orgId, agentById } = useOrg();
  const assignee = agentById(task.assigneeId);
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      style={assigneeColor ? { borderLeftColor: assigneeColor, borderLeftWidth: 3 } : undefined}
      className={cn("cursor-grab rounded-lg border border-line2 bg-panel2 p-2.5 transition hover:border-accent/50 active:cursor-grabbing", dragging && "opacity-40")}
    >
      <Link to={`/o/${orgId}/taches/${task.id}`} draggable={false} className="block">
        <div className="mb-1 flex items-center gap-1.5 text-[11px] text-faint">
          <span className="font-mono">{task.key}</span>
          {parent && (
            <span className="flex min-w-0 items-center gap-0.5 truncate" title={`Sous-tâche de ${parent.key}`}>
              <CornerDownRight size={10} /> {parent.key}
            </span>
          )}
        </div>
        <div className="text-sm leading-snug">{task.title}</div>
        <div className="mt-2 flex items-center gap-2">
          <PriorityChip priority={task.priority} />
          {!!task.commentCount && (
            <span className="flex items-center gap-1 text-[11px] text-faint">
              <MessageSquare size={11} /> {task.commentCount}
            </span>
          )}
          <span className="ml-auto" title={assignee?.name ?? "Non assignée"}>
            {assignee ? <AgentAvatar agent={assignee} size={22} /> : <span className="inline-block h-[22px] w-[22px] rounded-full border border-dashed border-line2" />}
          </span>
        </div>
      </Link>
      {/* touch devices have no native drag & drop: expose a status picker instead */}
      <div className="mt-2 hidden [@media(pointer:coarse)]:block">
        <StatusSelect value={task.status} onChange={onMove} className="input py-1 text-xs" />
      </div>
    </article>
  );
}
