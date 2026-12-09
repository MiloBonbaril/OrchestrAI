import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Building2, Rocket, Palette, Ban, Cpu } from "lucide-react";
import { api } from "../api.ts";
import { useResource } from "../hooks.ts";
import { Field } from "../components/ui.tsx";
import { useToast } from "../components/Toast.tsx";
import { cn, derivePrefix } from "../lib.ts";

type Template = "none" | "startup" | "studio";

const TEMPLATES: { id: Template; title: string; desc: string; icon: typeof Rocket }[] = [
  { id: "none", title: "Organisation vide", desc: "Vous créez les agents un par un.", icon: Ban },
  { id: "startup", title: "Startup", desc: "Une petite équipe produit/tech avec direction, ingénierie et opérations.", icon: Rocket },
  { id: "studio", title: "Studio créatif", desc: "Une direction créative, des producteurs et des créateurs.", icon: Palette },
];

export default function Onboarding({ hasOrgs }: { hasOrgs: boolean }) {
  const toast = useToast();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [mission, setMission] = useState("");
  const [prefix, setPrefix] = useState("");
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [template, setTemplate] = useState<Template>("startup");
  const [busy, setBusy] = useState(false);

  const effectivePrefix = prefixTouched ? prefix : derivePrefix(name);
  const system = useResource(() => api.system(), []);
  const needsLogin = system.data && !system.data.codex.account;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const org = await toast.run(() => api.createOrg({ name: name.trim(), mission: mission.trim(), prefix: effectivePrefix || undefined }));
    if (org) {
      if (template !== "none") await toast.run(() => api.seedTemplate(org.id, template));
      setBusy(false);
      nav(`/o/${org.id}`);
    } else setBusy(false);
  };

  return (
    <div className="flex min-h-full items-start justify-center px-4 py-8 sm:items-center">
      <form onSubmit={submit} className="card anim-in w-full max-w-xl space-y-5 p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <img src="/logo.svg" alt="OrchestrAI" className="h-11 w-11" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{hasOrgs ? "Nouvelle organisation" : "Bienvenue sur OrchestrAI"}</h1>
            <p className="text-sm text-muted">Une organisation d'agents IA dont vous êtes le Conseil.</p>
          </div>
        </div>

        {needsLogin && (
          <Link to="/codex" className="flex items-center gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-sm text-amber-100 transition hover:bg-amber-500/15">
            <Cpu size={18} className="shrink-0 text-amber-400" />
            <span className="min-w-0 flex-1">Codex n'est pas encore connecté à votre compte ChatGPT : vos agents ne pourront pas travailler.</span>
            <span className="shrink-0 font-medium">Connecter →</span>
          </Link>
        )}

        <Field label="Nom de l'organisation">
          <div className="relative">
            <Building2 size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
            <input className="input pl-9" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Corp" />
          </div>
        </Field>
        <Field label="Mission" hint="Transmise à tous les agents : c'est la boussole de l'organisation.">
          <textarea className="input min-h-24 resize-y" value={mission} onChange={(e) => setMission(e.target.value)} placeholder="Construire le meilleur…" />
        </Field>
        <Field label="Préfixe des tâches" hint={`Les tâches seront numérotées ${effectivePrefix || "ACME"}-1, ${effectivePrefix || "ACME"}-2…`}>
          <input
            className="input w-40 font-mono uppercase"
            value={effectivePrefix}
            maxLength={6}
            onChange={(e) => {
              setPrefixTouched(true);
              setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
            }}
            placeholder="ACME"
          />
        </Field>

        <div>
          <label className="label">Organigramme de départ</label>
          <div className="grid gap-2 sm:grid-cols-3">
            {TEMPLATES.map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setTemplate(t.id)}
                className={cn(
                  "cursor-pointer rounded-xl border p-3 text-left transition",
                  template === t.id ? "border-accent bg-accent/10 ring-1 ring-accent/40" : "border-line2 bg-base hover:bg-hover",
                )}
              >
                <t.icon size={18} className={template === t.id ? "text-accent" : "text-muted"} />
                <div className="mt-2 text-sm font-semibold">{t.title}</div>
                <div className="mt-0.5 text-xs text-muted">{t.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          {hasOrgs ? (
            <Link to="/" className="btn btn-ghost">
              Annuler
            </Link>
          ) : (
            <span />
          )}
          <button className="btn btn-primary px-5 py-2" disabled={!name.trim() || busy}>
            {busy ? "Création…" : "Créer l'organisation"}
          </button>
        </div>
      </form>
    </div>
  );
}
