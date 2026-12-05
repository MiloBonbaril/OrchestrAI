import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api.ts";
import { useResource } from "../hooks.ts";
import { PRIORITY_LABEL, STATUS_LABEL } from "../lib.ts";
import { useOrg } from "../org.tsx";
import { TASK_PRIORITIES, TASK_STATUSES, type TaskPriority, type TaskStatus } from "../types.ts";
import { Modal } from "./Modal.tsx";
import { useToast } from "./Toast.tsx";
import { Field } from "./ui.tsx";

export function AgentSelect({
  value,
  onChange,
  noneLabel = "Non assignée",
  className = "input",
  exclude,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  noneLabel?: string;
  className?: string;
  exclude?: Set<string>;
}) {
  const { agents } = useOrg();
  return (
    <select className={className} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{noneLabel}</option>
      {agents
        .filter((a) => !exclude?.has(a.id))
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.avatar} {a.name}
          </option>
        ))}
    </select>
  );
}

export function StatusSelect({ value, onChange, className = "input" }: { value: TaskStatus; onChange: (v: TaskStatus) => void; className?: string }) {
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value as TaskStatus)}>
      {TASK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

export function PrioritySelect({ value, onChange, className = "input" }: { value: TaskPriority; onChange: (v: TaskPriority) => void; className?: string }) {
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value as TaskPriority)}>
      {TASK_PRIORITIES.map((p) => (
        <option key={p} value={p}>
          {PRIORITY_LABEL[p]}
        </option>
      ))}
    </select>
  );
}

export function CreateTaskModal({
  open,
  onClose,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  defaults?: { assigneeId?: string | null; parentId?: string | null; status?: TaskStatus };
}) {
  if (!open) return null;
  return <CreateTaskInner onClose={onClose} defaults={defaults} />;
}

function CreateTaskInner({ onClose, defaults }: { onClose: () => void; defaults?: { assigneeId?: string | null; parentId?: string | null; status?: TaskStatus } }) {
  const { orgId, org } = useOrg();
  const toast = useToast();
  const nav = useNavigate();
  const tasks = useResource(() => api.listTasks(orgId), [orgId]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [status, setStatus] = useState<TaskStatus>(defaults?.status ?? "todo");
  const [assigneeId, setAssigneeId] = useState<string | null>(defaults?.assigneeId ?? null);
  const [parentId, setParentId] = useState<string | null>(defaults?.parentId ?? null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const t = await toast.run(
      () => api.createTask(orgId, { title: title.trim(), description, priority, status, assigneeId, parentId }),
      "Tâche créée",
    );
    setBusy(false);
    if (t) {
      onClose();
      nav(`/o/${orgId}/taches/${t.id}`);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Nouvelle tâche"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={!title.trim() || busy} onClick={submit}>
            {busy ? "Création…" : "Créer la tâche"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Titre">
          <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ce qu'il faut faire…" onKeyDown={(e) => e.key === "Enter" && title.trim() && !busy && submit()} />
        </Field>
        <Field label="Description">
          <textarea className="input min-h-28 resize-y" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Contexte, critères d'acceptation…" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Priorité">
            <PrioritySelect value={priority} onChange={setPriority} />
          </Field>
          <Field label="Statut">
            <StatusSelect value={status} onChange={setStatus} />
          </Field>
        </div>
        <Field label="Assignée à" hint={assigneeId ? "L'agent sera réveillé à la création." : undefined}>
          <AgentSelect value={assigneeId} onChange={setAssigneeId} />
        </Field>
        <Field label="Tâche parente">
          <select className="input" value={parentId ?? ""} onChange={(e) => setParentId(e.target.value || null)}>
            <option value="">Aucune</option>
            {(tasks.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.key} — {t.title}
              </option>
            ))}
          </select>
        </Field>
        <p className="text-xs text-faint">Clé générée automatiquement ({org.prefix}-N).</p>
      </div>
    </Modal>
  );
}
