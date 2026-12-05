import { useState } from "react";
import { useNavigate } from "react-router";
import { api, type AgentInput } from "../api.ts";
import { AVATAR_CHOICES, COLOR_CHOICES, EFFORT_LABEL, cn } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Agent, ReasoningEffort } from "../types.ts";
import { Modal } from "./Modal.tsx";
import { AgentAvatar } from "./Participant.tsx";
import { useToast } from "./Toast.tsx";
import { Field } from "./ui.tsx";

export interface AgentDraft {
  name: string;
  role: string;
  avatar: string;
  color: string;
  personality: string;
  instructions: string;
  reportsTo: string | null;
  model: string;
  reasoningEffort: ReasoningEffort | "";
  heartbeatMinutes: number;
  canHire: boolean;
}

export function draftFromAgent(a?: Agent, reportsTo: string | null = null): AgentDraft {
  return {
    name: a?.name ?? "",
    role: a?.role ?? "",
    avatar: a?.avatar ?? AVATAR_CHOICES[Math.floor(Math.random() * AVATAR_CHOICES.length)]!,
    color: a?.color ?? COLOR_CHOICES[Math.floor(Math.random() * COLOR_CHOICES.length)]!,
    personality: a?.personality ?? "",
    instructions: a?.instructions ?? "",
    reportsTo: a ? a.reportsTo : reportsTo,
    model: a?.model ?? "",
    reasoningEffort: a?.reasoningEffort ?? "",
    heartbeatMinutes: a?.heartbeatMinutes ?? 0,
    canHire: a?.canHire ?? false,
  };
}

export function draftToPayload(d: AgentDraft): AgentInput {
  return {
    name: d.name.trim(),
    role: d.role.trim(),
    avatar: d.avatar,
    color: d.color,
    personality: d.personality,
    instructions: d.instructions,
    reportsTo: d.reportsTo,
    model: d.model.trim() || null,
    reasoningEffort: d.reasoningEffort || null,
    heartbeatMinutes: Math.max(0, Math.round(Number(d.heartbeatMinutes) || 0)),
    canHire: d.canHire,
  };
}

export function draftEqual(a: AgentDraft, b: AgentDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function ManagerSelect({ value, onChange, exclude }: { value: string | null; onChange: (v: string | null) => void; exclude?: Set<string> }) {
  const { agents } = useOrg();
  return (
    <select className="input" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">👑 Conseil (aucun manager)</option>
      {agents
        .filter((a) => !exclude?.has(a.id))
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.avatar} {a.name} — {a.role}
          </option>
        ))}
    </select>
  );
}

export function AgentFields({ draft, onChange, excludeManagers }: { draft: AgentDraft; onChange: (d: AgentDraft) => void; excludeManagers?: Set<string> }) {
  const set = <K extends keyof AgentDraft>(k: K, v: AgentDraft[K]) => onChange({ ...draft, [k]: v });
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <AgentAvatar agent={draft} size={52} />
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
          <Field label="Nom">
            <input className="input" value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="Ada" />
          </Field>
          <Field label="Rôle">
            <input className="input" value={draft.role} onChange={(e) => set("role", e.target.value)} placeholder="CTO" />
          </Field>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Avatar (emoji)">
          <input className="input mb-2" value={draft.avatar} onChange={(e) => set("avatar", e.target.value)} maxLength={8} />
          <div className="flex flex-wrap gap-1">
            {AVATAR_CHOICES.map((em) => (
              <button
                type="button"
                key={em}
                onClick={() => set("avatar", em)}
                className={cn("h-7 w-7 cursor-pointer rounded-md text-base transition hover:bg-hover", draft.avatar === em && "bg-hover ring-1 ring-accent")}
              >
                {em}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Couleur">
          <div className="mb-2 flex items-center gap-2">
            <input type="color" value={draft.color} onChange={(e) => set("color", e.target.value)} className="h-9 w-12 cursor-pointer rounded-md border border-line2 bg-base p-1" />
            <input className="input font-mono" value={draft.color} onChange={(e) => set("color", e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {COLOR_CHOICES.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => set("color", c)}
                style={{ background: c }}
                className={cn("h-6 w-6 cursor-pointer rounded-full ring-offset-2 ring-offset-panel transition", draft.color === c && "ring-2 ring-white")}
                aria-label={c}
              />
            ))}
          </div>
        </Field>
      </div>

      <Field label="Manager" hint="Un agent ne communique qu'avec son manager, ses pairs (même manager) et ses subordonnés directs.">
        <ManagerSelect value={draft.reportsTo} onChange={(v) => set("reportsTo", v)} exclude={excludeManagers} />
      </Field>

      <Field label="Personnalité" hint="Ton, valeurs, manies. Un manager peut aussi modifier ce champ pour ses subordonnés.">
        <textarea className="input min-h-24 resize-y" value={draft.personality} onChange={(e) => set("personality", e.target.value)} placeholder="Rigoureuse, directe, aime les schémas…" />
      </Field>
      <Field label="Instructions permanentes" hint="Consignes de fonctionnement envoyées à chaque exécution.">
        <textarea className="input min-h-32 resize-y font-mono text-[13px]" value={draft.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="Tu es responsable de…" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Modèle" hint="Vide = modèle par défaut de Codex">
          <input className="input" value={draft.model} onChange={(e) => set("model", e.target.value)} placeholder="par défaut" />
        </Field>
        <Field label="Effort de raisonnement">
          <select className="input" value={draft.reasoningEffort} onChange={(e) => set("reasoningEffort", e.target.value as ReasoningEffort | "")}>
            <option value="">Par défaut</option>
            {Object.entries(EFFORT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Heartbeat (minutes)" hint="0 = uniquement sur événement">
          <input className="input" type="number" min={0} value={draft.heartbeatMinutes} onChange={(e) => set("heartbeatMinutes", Number(e.target.value))} />
        </Field>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-indigo-500" checked={draft.canHire} onChange={(e) => set("canHire", e.target.checked)} />
        Peut recruter de nouveaux agents
      </label>
    </div>
  );
}

export function CreateAgentModal({
  open,
  onClose,
  defaultReportsTo = null,
  navigateOnCreate = true,
}: {
  open: boolean;
  onClose: () => void;
  defaultReportsTo?: string | null;
  navigateOnCreate?: boolean;
}) {
  if (!open) return null;
  return <CreateAgentInner onClose={onClose} defaultReportsTo={defaultReportsTo} navigateOnCreate={navigateOnCreate} />;
}

function CreateAgentInner({ onClose, defaultReportsTo, navigateOnCreate }: { onClose: () => void; defaultReportsTo: string | null; navigateOnCreate: boolean }) {
  const { orgId, reloadAgents } = useOrg();
  const toast = useToast();
  const nav = useNavigate();
  const [draft, setDraft] = useState(() => draftFromAgent(undefined, defaultReportsTo));
  const [busy, setBusy] = useState(false);
  const valid = draft.name.trim() && draft.role.trim();

  const submit = async () => {
    setBusy(true);
    const a = await toast.run(() => api.createAgent(orgId, draftToPayload(draft)), "Agent créé");
    setBusy(false);
    if (a) {
      reloadAgents();
      onClose();
      if (navigateOnCreate) nav(`/o/${orgId}/agents/${a.id}`);
    }
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Nouvel agent"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={submit}>
            {busy ? "Création…" : "Créer l'agent"}
          </button>
        </>
      }
    >
      <AgentFields draft={draft} onChange={setDraft} />
    </Modal>
  );
}
