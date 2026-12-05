import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, CornerDownRight, Save, Send, Trash2 } from "lucide-react";
import { api } from "../api.ts";
import { useConfirm } from "../components/Confirm.tsx";
import { Avatar } from "../components/Participant.tsx";
import { AgentSelect, PrioritySelect, StatusSelect } from "../components/TaskForm.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { useToast } from "../components/Toast.tsx";
import { Empty, ErrorBox, Field, Loading } from "../components/ui.tsx";
import { useDraft, useResource } from "../hooks.ts";
import { BOARD, SYSTEM, cn, formatDateTime, timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { TaskDetail } from "../types.ts";

export default function TaskDetailPage() {
  const { taskId = "" } = useParams();
  const { orgId } = useOrg();
  const res = useResource(() => api.getTask(taskId), [taskId], { live: ["task.updated", "task.deleted", "comment.created"] });

  if (res.loading && !res.data) return <Loading />;
  if (res.error && !res.data)
    return (
      <div className="space-y-3">
        <Link to={`/o/${orgId}/taches`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
          <ArrowLeft size={13} /> Tâches
        </Link>
        <ErrorBox message={res.error} onRetry={res.reload} />
      </div>
    );
  if (!res.data) return null;
  return <TaskView task={res.data} reload={res.reload} />;
}

function TaskView({ task, reload }: { task: TaskDetail; reload: () => void }) {
  const { orgId, nameOf, resolveText } = useOrg();
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const title = useDraft(task.title);
  const desc = useDraft(task.description);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [sub, setSub] = useState("");

  const patch = async (p: Parameters<typeof api.patchTask>[1], ok?: string) => {
    const r = await toast.run(() => api.patchTask(task.id, p), ok);
    if (r) reload();
    return r;
  };

  const saveTitle = async () => {
    if (!title.dirty) return;
    if (!title.value.trim()) return title.reset();
    await patch({ title: title.value.trim() });
  };

  const send = async () => {
    const body = comment.trim();
    if (!body || sending) return;
    setSending(true);
    const r = await toast.run(() => api.addComment(task.id, body));
    setSending(false);
    if (r) {
      setComment("");
      reload();
    }
  };

  const addSub = async () => {
    const t = sub.trim();
    if (!t) return;
    const r = await toast.run(() => api.createTask(orgId, { title: t, parentId: task.id, status: "todo" }), "Sous-tâche créée");
    if (r) {
      setSub("");
      reload();
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Supprimer ${task.key} ?`,
      message: task.subtasks.length ? `Cette tâche a ${task.subtasks.length} sous-tâche(s). Cette action est définitive.` : "Cette action est définitive.",
      confirmLabel: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    const r = await toast.run(() => api.deleteTask(task.id), "Tâche supprimée");
    if (r) nav(`/o/${orgId}/taches`, { replace: true });
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Link to={`/o/${orgId}/taches`} className="inline-flex items-center gap-1 hover:text-fg">
          <ArrowLeft size={13} /> Tâches
        </Link>
        {task.parent && (
          <>
            <span className="text-faint">/</span>
            <Link to={`/o/${orgId}/taches/${task.parent.id}`} className="inline-flex items-center gap-1 hover:text-fg">
              <CornerDownRight size={12} /> {task.parent.key} — <span className="max-w-48 truncate">{task.parent.title}</span>
            </Link>
          </>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <div className="card p-4 sm:p-5">
            <div className="mb-2 font-mono text-xs text-faint">{task.key}</div>
            <input
              className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 -mx-2 text-xl font-semibold tracking-tight outline-none transition hover:border-line2 focus:border-accent focus:bg-base"
              value={title.value}
              onChange={(e) => title.set(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <div className="mt-4">
              <label className="label">Description</label>
              <textarea
                className="input min-h-32 resize-y"
                value={desc.value}
                onChange={(e) => desc.set(e.target.value)}
                placeholder="Ajoutez une description…"
              />
              {desc.dirty && (
                <div className="mt-2 flex justify-end gap-2">
                  <button className="btn btn-sm" onClick={desc.reset}>
                    Annuler
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={() => patch({ description: desc.value }, "Description enregistrée")}>
                    <Save size={13} /> Enregistrer
                  </button>
                </div>
              )}
            </div>
          </div>

          <section className="card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3 text-sm font-semibold">
              Sous-tâches <span className="text-xs font-normal text-faint">{task.subtasks.length}</span>
            </div>
            {task.subtasks.length > 0 && (
              <div className="divide-y divide-line">
                {task.subtasks.map((s) => (
                  <TaskRow key={s.id} task={s} />
                ))}
              </div>
            )}
            <div className="flex gap-2 p-3">
              <input className="input" value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Nouvelle sous-tâche…" onKeyDown={(e) => e.key === "Enter" && addSub()} />
              <button className="btn" disabled={!sub.trim()} onClick={addSub}>
                Ajouter
              </button>
            </div>
          </section>

          <section className="card">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold">
              Commentaires <span className="text-xs font-normal text-faint">{task.comments.length}</span>
            </div>
            {task.comments.length === 0 && <Empty title="Aucun commentaire" />}
            <ul className="divide-y divide-line">
              {task.comments.map((c) => (
                <li key={c.id} className={cn("flex gap-3 px-4 py-3", c.authorId === SYSTEM && "bg-panel2/40")}>
                  <Avatar id={c.authorId} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 text-sm">
                      <span className={cn("font-semibold", c.authorId === BOARD && "text-amber-300", c.authorId === SYSTEM && "text-muted")}>{nameOf(c.authorId)}</span>
                      <span className="text-xs text-faint" title={formatDateTime(c.createdAt)}>
                        {timeAgo(c.createdAt)}
                      </span>
                    </div>
                    <p className={cn("mt-0.5 whitespace-pre-wrap break-words text-sm", c.authorId === SYSTEM && "italic text-muted")}>{resolveText(c.body)}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-line p-3">
              <textarea
                className="input min-h-20 resize-y"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Écrire un commentaire…"
                onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && send()}
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-faint">{task.assigneeId ? "L'agent assigné sera réveillé. " : ""}Ctrl+Entrée pour envoyer.</span>
                <button className="btn btn-primary" disabled={!comment.trim() || sending} onClick={send}>
                  <Send size={14} /> Commenter
                </button>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-4 p-4">
            <Field label="Statut">
              <StatusSelect value={task.status} onChange={(status) => patch({ status })} />
            </Field>
            <Field label="Priorité">
              <PrioritySelect value={task.priority} onChange={(priority) => patch({ priority })} />
            </Field>
            <Field label="Assignée à" hint="Réassigner réveille le nouvel assigné.">
              <AgentSelect value={task.assigneeId} onChange={(assigneeId) => patch({ assigneeId })} />
            </Field>
          </div>
          <div className="card space-y-1.5 p-4 text-xs text-muted">
            <div className="flex justify-between gap-2">
              <span>Créée par</span> <span className="font-medium text-fg">{nameOf(task.createdBy)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Créée</span> <span>{formatDateTime(task.createdAt)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Modifiée</span> <span>{formatDateTime(task.updatedAt)}</span>
            </div>
            {task.parent && (
              <div className="flex justify-between gap-2">
                <span>Parent</span>
                <Link to={`/o/${orgId}/taches/${task.parent.id}`} className="text-accent hover:underline">
                  {task.parent.key}
                </Link>
              </div>
            )}
          </div>
          <button className="btn btn-danger w-full" onClick={remove}>
            <Trash2 size={14} /> Supprimer la tâche
          </button>
        </aside>
      </div>
    </div>
  );
}
