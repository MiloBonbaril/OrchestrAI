import { useState } from "react";
import { Link } from "react-router";
import { Copy, Cpu, ExternalLink, Gauge, KeyRound, LogIn, LogOut, Plug, RefreshCw, RotateCcw, Sparkles, X } from "lucide-react";
import { api } from "../api.ts";
import { useConfirm } from "../components/Confirm.tsx";
import { useToast } from "../components/Toast.tsx";
import { Chip, Empty, ErrorBox, Loading, PageHeader } from "../components/ui.tsx";
import { useResource, useTick } from "../hooks.ts";
import { cn, effortLabel, formatResetIn, timeAgo, windowLabel } from "../lib.ts";
import { useOptionalOrg } from "../org.tsx";
import { HEALTH_STYLE, codexHealth, useSystem } from "../system.tsx";
import type { RateLimitWindow, SystemInfo } from "../types.ts";

export default function CodexPage() {
  const { system, error, reload, setSystem } = useSystem();
  const toast = useToast();
  useTick(30_000);

  if (!system && !error) return <Loading />;
  if (!system) return <ErrorBox message={error ?? "indisponible"} onRetry={reload} />;
  const c = system.codex;
  const health = codexHealth(system);

  const restart = async () => {
    const s = await toast.run(() => api.codexRestart(), "Codex redémarré");
    if (s) setSystem(s);
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Codex"
        subtitle="Le moteur des agents : un processus codex app-server partagé, sur votre abonnement ChatGPT."
        actions={
          <button className="btn" onClick={restart}>
            <RotateCcw size={14} /> Redémarrer
          </button>
        }
      />

      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("h-2.5 w-2.5 rounded-full", HEALTH_STYLE[health].dot)} />
          <span className="text-sm font-semibold">{HEALTH_STYLE[health].label}</span>
          {c.simulation && <Chip className="bg-violet-500/15 text-violet-300 ring-violet-500/30">Simulation</Chip>}
          <div className="flex-1" />
          <span className="text-xs text-faint">OrchestrAI {system.version}</span>
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
          <Meta label="Version de Codex" value={c.version ?? "—"} />
          <Meta label="Processus" value={c.state === "ready" ? "app-server actif" : c.state === "starting" ? "démarrage…" : c.state === "error" ? "en erreur" : "arrêté"} />
          <Meta label="Commande" value={c.command} mono />
          <Meta label="Outils OrchestrAI" value={c.toolsTransport === "dynamic" ? "dynamicTools (app-server)" : "serveur MCP OrchestrAI"} />
          <Meta label="Exécutions simultanées max." value={String(system.maxConcurrentRuns)} />
          <Meta label="Durée max. d'une exécution" value={`${system.runTimeoutMinutes} min`} />
        </dl>
        {c.error && (
          <div className="mt-3">
            <ErrorBox message={c.error} onRetry={restart} />
          </div>
        )}
      </div>

      <AccountCard system={system} />
      <LimitsCard system={system} />
      <ModelsCard ready={c.state === "ready"} />
      <McpCard url={system.mcpUrl} />
    </div>
  );
}

function Meta({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-faint">{label}</dt>
      <dd className={cn("truncate font-medium", mono && "font-mono text-[11px]")} title={value}>
        {value}
      </dd>
    </div>
  );
}

function AccountCard({ system }: { system: SystemInfo }) {
  const { setSystem } = useSystem();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const c = system.codex;

  const login = async () => {
    setBusy(true);
    await toast.run(() => api.codexLogin());
    setBusy(false);
  };
  const cancel = async () => {
    const s = await toast.run(() => api.codexCancelLogin());
    if (s) setSystem(s);
  };
  const logout = async () => {
    const ok = await confirm({
      title: "Déconnecter Codex ?",
      message: "Les agents ne pourront plus travailler : leurs réveils resteront en file jusqu'à la prochaine connexion.",
      confirmLabel: "Se déconnecter",
      danger: true,
    });
    if (!ok) return;
    const s = await toast.run(() => api.codexLogout(), "Codex déconnecté");
    if (s) setSystem(s);
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Code copié");
    } catch {
      toast.error("Copie impossible : sélectionnez le code à la main");
    }
  };

  return (
    <section className="card">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
        <KeyRound size={15} /> Compte
      </div>
      <div className="p-4">
        {c.account ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{c.account.email ?? (c.account.type === "apiKey" ? "Clé API OpenAI" : "Compte connecté")}</div>
              <div className="text-xs text-muted">
                {c.account.type === "chatgpt" ? `ChatGPT ${c.account.planType ? `· offre ${c.account.planType}` : ""}` : c.account.type === "apiKey" ? "Facturation à l'usage (clé API)" : "Autre fournisseur"}
              </div>
            </div>
            <button className="btn btn-danger btn-sm" onClick={logout}>
              <LogOut size={13} /> Déconnecter
            </button>
          </div>
        ) : c.login ? (
          <div className="space-y-4">
            <p className="text-sm text-muted">Connexion par code d'appareil : elle marche depuis n'importe quel appareil, y compris votre téléphone, sans navigateur sur le serveur.</p>
            <ol className="space-y-3 text-sm">
              <li className="flex gap-3">
                <Step n={1} />
                <div className="min-w-0 flex-1">
                  Ouvrez cette page et connectez-vous à votre compte ChatGPT :
                  <a href={c.login.verificationUrl} target="_blank" rel="noreferrer" className="mt-1.5 flex items-center gap-1.5 break-all font-medium text-accent hover:underline">
                    {c.login.verificationUrl} <ExternalLink size={13} className="shrink-0" />
                  </a>
                </div>
              </li>
              <li className="flex gap-3">
                <Step n={2} />
                <div className="min-w-0 flex-1">
                  Saisissez ce code :
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="select-all rounded-lg border border-line2 bg-base px-4 py-2 font-mono text-2xl font-bold tracking-[0.2em]">{c.login.userCode}</code>
                    <button className="btn btn-sm" onClick={() => copy(c.login!.userCode)}>
                      <Copy size={13} /> Copier
                    </button>
                  </div>
                </div>
              </li>
              <li className="flex gap-3">
                <Step n={3} />
                <div className="min-w-0 flex-1 text-muted">Cette page se met à jour toute seule une fois la connexion validée.</div>
              </li>
            </ol>
            {c.login.error ? (
              <ErrorBox message={`Connexion refusée : ${c.login.error}`} onRetry={login} />
            ) : (
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="dot-running inline-block h-2 w-2 rounded-full bg-emerald-400" /> En attente de validation (code demandé {timeAgo(c.login.startedAt)}).
              </div>
            )}
            <p className="text-xs text-faint">
              Si la page OpenAI refuse le code, vérifiez dans ChatGPT (Paramètres › Sécurité) que la connexion par code d'appareil pour Codex est autorisée, puis demandez un nouveau code.
            </p>
            <div className="flex gap-2">
              <button className="btn btn-sm" onClick={login} disabled={busy}>
                <RefreshCw size={13} /> Nouveau code
              </button>
              <button className="btn btn-ghost btn-sm" onClick={cancel}>
                <X size={13} /> Annuler
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm text-muted">
              Codex n'est connecté à aucun compte. Les agents attendent en file : connectez votre compte ChatGPT pour qu'ils se mettent au travail.
            </div>
            <button className="btn btn-primary" onClick={login} disabled={busy || system.codex.state !== "ready"}>
              <LogIn size={14} /> {busy ? "Demande du code…" : "Se connecter avec ChatGPT"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function Step({ n }: { n: number }) {
  return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/20 text-xs font-bold text-accent ring-1 ring-inset ring-accent/40">{n}</span>;
}

function LimitsCard({ system }: { system: SystemInfo }) {
  const { setSystem } = useSystem();
  const toast = useToast();
  const c = system.codex;
  const refresh = async () => {
    const s = await toast.run(() => api.codexRefresh());
    if (s) setSystem(s);
  };
  if (!c.account) return null;
  const rl = c.rateLimits;
  const blocked = c.blockedUntil && new Date(c.blockedUntil).getTime() > Date.now();
  return (
    <section className="card">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
        <Gauge size={15} /> Limites d'utilisation
        <div className="flex-1" />
        {rl && <span className="text-xs font-normal text-faint">mis à jour {timeAgo(rl.updatedAt)}</span>}
        <button className="btn btn-ghost btn-sm" onClick={refresh} aria-label="Actualiser">
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="space-y-4 p-4">
        {blocked && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-sm text-amber-100">
            Limite atteinte : les réveils restent en file et reprendront automatiquement {formatResetIn(c.blockedUntil).replace("réinitialisé", "")}.
          </div>
        )}
        {!rl || (!rl.primary && !rl.secondary) ? (
          <p className="text-sm text-muted">Aucune limite communiquée par Codex pour ce compte.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {rl.primary && <LimitBar w={rl.primary} />}
            {rl.secondary && <LimitBar w={rl.secondary} />}
          </div>
        )}
      </div>
    </section>
  );
}

function LimitBar({ w }: { w: RateLimitWindow }) {
  const pct = Math.min(100, Math.max(0, w.usedPercent));
  const tone = pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="font-medium">{windowLabel(w.windowMinutes)}</span>
        <span className="tabular-nums text-muted">{Math.round(pct)} % utilisé</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-hover">
        <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-faint">{formatResetIn(w.resetsAt)}</div>
    </div>
  );
}

function ModelsCard({ ready }: { ready: boolean }) {
  const models = useResource(() => api.codexModels(), [ready], { enabled: ready });
  return (
    <section className="card">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
        <Cpu size={15} /> Modèles disponibles
      </div>
      {!ready ? (
        <Empty title="Codex n'est pas démarré" />
      ) : models.loading && !models.data ? (
        <Loading />
      ) : models.error ? (
        <div className="p-4">
          <ErrorBox message={models.error} onRetry={models.reload} />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {models.data?.map((m) => (
            <li key={m.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{m.displayName}</span>
                <code className="text-[11px] text-faint">{m.id}</code>
                {m.isDefault && <Chip className="bg-accent/15 text-indigo-300 ring-accent/30">Par défaut</Chip>}
              </div>
              {m.description && <p className="mt-0.5 text-xs text-muted">{m.description}</p>}
              {m.efforts.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {m.efforts.map((e) => (
                    <span key={e} className={cn("rounded px-1.5 py-0.5 text-[10px]", e === m.defaultEffort ? "bg-accent/20 text-indigo-200" : "bg-hover text-muted")}>
                      {effortLabel(e)}
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function McpCard({ url }: { url: string }) {
  const org = useOptionalOrg();
  return (
    <section className="card p-4">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Plug size={15} /> Outils OrchestrAI via MCP
      </div>
      <p className="mt-1.5 text-sm text-muted">
        Les outils des agents (messages, tâches, recrutement…) sont aussi servis en MCP sur <code className="rounded bg-hover px-1 text-xs">{url}</code>. Chaque agent a son jeton :
        n'importe quel client MCP (Claude Code, un agent ACP…) peut ainsi travailler dans l'organisation à sa place, avec exactement les mêmes règles. Le jeton se trouve sur la
        fiche de l'agent, onglet{" "}
        {org ? (
          <Link to={`/o/${org.orgId}/agents`} className="text-accent hover:underline">
            Profil
          </Link>
        ) : (
          "Profil"
        )}
        .
      </p>
    </section>
  );
}
