import { useState } from "react";
import { useNavigate } from "react-router";
import { Save, Trash2 } from "lucide-react";
import { api } from "../api.ts";
import { useConfirm } from "../components/Confirm.tsx";
import { useToast } from "../components/Toast.tsx";
import { Field, PageHeader, Toggle } from "../components/ui.tsx";
import { useDraft } from "../hooks.ts";
import { useOrg } from "../org.tsx";

export default function SettingsPage() {
  const { orgId, org, reloadOrg } = useOrg();
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const name = useDraft(org.name);
  const mission = useDraft(org.mission);
  const maxRuns = useDraft(String(org.maxRunsPerAgentPerHour));
  const [saving, setSaving] = useState(false);

  const dirty = name.dirty || mission.dirty || maxRuns.dirty;
  const maxRunsNum = Math.max(1, Math.round(Number(maxRuns.value) || 0));
  const valid = name.value.trim() && Number(maxRuns.value) >= 1;

  const save = async () => {
    setSaving(true);
    const r = await toast.run(
      () => api.patchOrg(orgId, { name: name.value.trim(), mission: mission.value, maxRunsPerAgentPerHour: maxRunsNum }),
      "Paramètres enregistrés",
    );
    setSaving(false);
    if (r) reloadOrg();
  };

  const toggle = async (patch: Parameters<typeof api.patchOrg>[1], msg: string) => {
    const r = await toast.run(() => api.patchOrg(orgId, patch), msg);
    if (r) reloadOrg();
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Supprimer l'organisation « ${org.name} » ?`,
      message: "Tous les agents, tâches, messages et exécutions seront définitivement supprimés. Cette action est irréversible.",
      confirmLabel: "Supprimer définitivement",
      danger: true,
    });
    if (!ok) return;
    const r = await toast.run(() => api.deleteOrg(orgId), "Organisation supprimée");
    if (r) nav("/", { replace: true });
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title="Paramètres" subtitle="Réglages de l'organisation." />

      <div className="card space-y-4 p-4 sm:p-5">
        <Field label="Nom">
          <input className="input" value={name.value} onChange={(e) => name.set(e.target.value)} />
        </Field>
        <Field label="Mission" hint="Transmise à chaque agent à chaque exécution.">
          <textarea className="input min-h-28 resize-y" value={mission.value} onChange={(e) => mission.set(e.target.value)} />
        </Field>
        <Field label="Préfixe des tâches" hint="Fixé à la création.">
          <input className="input w-40 font-mono" value={org.prefix} disabled />
        </Field>
        <Field label="Exécutions max. par agent et par heure" hint="Garde-fou contre les boucles : au-delà, l'agent n'est plus réveillé jusqu'à l'heure suivante.">
          <input className="input w-40" type="number" min={1} value={maxRuns.value} onChange={(e) => maxRuns.set(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <button
            className="btn"
            disabled={!dirty || saving}
            onClick={() => {
              name.reset();
              mission.reset();
              maxRuns.reset();
            }}
          >
            Annuler
          </button>
          <button className="btn btn-primary" disabled={!dirty || !valid || saving} onClick={save}>
            <Save size={14} /> {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>

      <div className="card mt-5 divide-y divide-line">
        <div className="flex items-start justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold">Pause globale</div>
            <p className="mt-0.5 text-xs text-muted">Aucun agent de l'organisation n'est réveillé tant que la pause est active. Les exécutions en cours se terminent.</p>
          </div>
          <Toggle checked={org.paused} onChange={(paused) => toggle({ paused }, paused ? "Organisation en pause" : "Organisation reprise")} />
        </div>
        <div className="flex items-start justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold">Approbation des recrutements</div>
            <p className="mt-0.5 text-xs text-muted">Quand activée, les agents autorisés à recruter doivent obtenir l'accord du Conseil.</p>
          </div>
          <Toggle
            checked={org.requireHireApproval}
            onChange={(requireHireApproval) => toggle({ requireHireApproval }, requireHireApproval ? "Approbation requise" : "Approbation désactivée")}
          />
        </div>
      </div>

      <div className="card mt-5 border-red-500/30 p-4">
        <div className="text-sm font-semibold text-red-300">Zone dangereuse</div>
        <p className="mt-0.5 text-xs text-muted">Supprimer l'organisation efface définitivement tous ses agents, tâches, messages et exécutions.</p>
        <button className="btn btn-danger mt-3" onClick={remove}>
          <Trash2 size={14} /> Supprimer l'organisation
        </button>
      </div>
    </div>
  );
}
