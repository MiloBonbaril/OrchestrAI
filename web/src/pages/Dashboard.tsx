import { Link } from "react-router";
import { AlertTriangle, Bot, CheckSquare, Coins, MessageSquare, Pause, Play, ShieldCheck, TerminalSquare, XCircle } from "lucide-react";
import { api } from "../api.ts";
import { ActivityRow } from "../components/ActivityRow.tsx";
import { AgentAvatar, Who } from "../components/Participant.tsx";
import { useToast } from "../components/Toast.tsx";
import { AgentStatusChip, Empty, Loading, PageHeader, RunStatusChip } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import { STATUS_LABEL, STATUS_STYLE, TRIGGER_LABEL, cn, formatResetIn, formatTokens, timeAgo } from "../lib.ts";
import { codexHealth, useSystem } from "../system.tsx";
import { useOrg } from "../org.tsx";
import { TASK_STATUSES } from "../types.ts";

export default function Dashboard() {
  const { orgId, org, agents, stats, reloadOrg } = useOrg();
  const toast = useToast();
  const { system: sys } = useSystem();
  const health = codexHealth(sys);
  const activity = useResource(() => api.listActivity(orgId, 14), [orgId], { live: ["activity.created"] });
  const runs = useResource(() => api.listRuns(orgId, { limit: 6 }), [orgId], { live: ["run.updated"] });

  const open = stats ? stats.tasksByStatus.todo + stats.tasksByStatus.in_progress + stats.tasksByStatus.in_review + stats.tasksByStatus.blocked : 0;
  const total = stats ? TASK_STATUSES.reduce((n, s) => n + (stats.tasksByStatus[s] ?? 0), 0) : 0;

  const resume = async () => {
    await toast.run(() => api.patchOrg(orgId, { paused: false }), "Organisation reprise");
    reloadOrg();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Tableau de bord" subtitle={org.mission || "Aucune mission définie — ajoutez-la dans les paramètres."} />

      {sys && (health === "error" || health === "login" || health === "blocked") && (
        <Banner
          tone={health === "error" ? "red" : "amber"}
          icon={<TerminalSquare size={18} />}
          title={health === "error" ? "Codex est indisponible" : health === "login" ? "Codex n'est connecté à aucun compte" : "Limite d'utilisation Codex atteinte"}
          action={
            <Link to={`/o/${orgId}/codex`} className="btn btn-sm">
              {health === "login" ? "Se connecter" : "Voir"}
            </Link>
          }
        >
          {health === "error"
            ? sys.codex.error ?? "Le processus codex app-server ne répond pas."
            : health === "login"
              ? "Connectez votre compte ChatGPT (un code à saisir, possible depuis un téléphone) pour que les agents se mettent au travail."
              : `Les réveils reprendront automatiquement (${formatResetIn(sys.codex.blockedUntil)}).`}
          {!!stats?.queued && <div className="mt-1 text-xs opacity-80">{stats.queued} réveil(s) en attente.</div>}
        </Banner>
      )}

      {org.paused && (
        <Banner
          tone="amber"
          icon={<Pause size={18} />}
          title="Pause globale active"
          action={
            <button className="btn btn-sm" onClick={resume}>
              <Play size={13} /> Reprendre
            </button>
          }
        >
          Aucun agent n'est réveillé tant que l'organisation est en pause.
        </Banner>
      )}

      {!!stats?.pendingApprovals && (
        <Banner
          tone="amber"
          icon={<ShieldCheck size={18} />}
          title={`${stats.pendingApprovals} demande${stats.pendingApprovals > 1 ? "s" : ""} d'approbation en attente`}
          action={
            <Link to={`/o/${orgId}/approbations`} className="btn btn-sm">
              Examiner
            </Link>
          }
        >
          Des agents attendent une décision du Conseil (recrutement ou autorisation hors sandbox).
        </Banner>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat to={`/o/${orgId}/agents`} icon={<Bot size={16} />} label="Agents" value={stats?.agents} sub={stats ? `${stats.running} en exécution${stats.queued ? ` · ${stats.queued} en file` : ""}` : undefined} />
        <Stat to={`/o/${orgId}/taches`} icon={<CheckSquare size={16} />} label="Tâches ouvertes" value={stats ? open : undefined} sub={stats ? `${stats.tasksByStatus.done} terminées` : undefined} />
        <Stat
          icon={<TerminalSquare size={16} />}
          label="Exécutions (24 h)"
          value={stats?.runsLast24h}
          sub={stats ? (stats.failedRunsLast24h ? `${stats.failedRunsLast24h} échouée(s)` : "aucun échec") : undefined}
          subTone={stats?.failedRunsLast24h ? "text-red-400" : undefined}
        />
        <Stat to={`/o/${orgId}/messages`} icon={<MessageSquare size={16} />} label="Messages non lus" value={stats?.unreadForBoard} tone={stats?.unreadForBoard ? "text-accent" : undefined} />
        <Stat icon={<Coins size={16} />} label="Tokens (24 h)" value={stats ? formatTokens(stats.tokensLast24h) : undefined} />
      </div>

      {stats && total > 0 && (
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold">Répartition des tâches</span>
            <span className="text-xs text-faint">{total} au total</span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-hover">
            {TASK_STATUSES.map((s) => {
              const n = stats.tasksByStatus[s] ?? 0;
              return n ? <div key={s} title={`${STATUS_LABEL[s]} : ${n}`} className={STATUS_STYLE[s].bar} style={{ width: `${(n / total) * 100}%` }} /> : null;
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
            {TASK_STATUSES.map((s) => (
              <Link key={s} to={`/o/${orgId}/taches?view=list&status=${s}`} className="flex items-center gap-1.5 text-muted hover:text-fg">
                <span className={cn("h-2 w-2 rounded-full", STATUS_STYLE[s].bar)} />
                {STATUS_LABEL[s]} <span className="font-semibold text-fg">{stats.tasksByStatus[s] ?? 0}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Agents</h2>
            <Link to={`/o/${orgId}/organigramme`} className="text-xs text-muted hover:text-fg">
              Organigramme →
            </Link>
          </div>
          {agents.length === 0 ? (
            <Empty icon={<Bot size={28} />} title="Aucun agent">
              <Link to={`/o/${orgId}/organigramme`} className="text-accent hover:underline">
                Créez votre premier agent
              </Link>{" "}
              depuis l'organigramme.
            </Empty>
          ) : (
            <ul className="divide-y divide-line">
              {agents.map((a) => (
                <li key={a.id}>
                  <Link to={`/o/${orgId}/agents/${a.id}`} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-hover/50">
                    <AgentAvatar agent={a} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{a.name}</div>
                      <div className="truncate text-xs text-muted">{a.role}</div>
                    </div>
                    <div className="hidden text-xs text-faint sm:block">{a.lastRunAt ? timeAgo(a.lastRunAt) : "jamais exécuté"}</div>
                    <AgentStatusChip status={a.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          <section className="card">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold">Exécutions récentes</div>
            {runs.loading && !runs.data ? (
              <Loading />
            ) : !runs.data?.length ? (
              <Empty title="Aucune exécution pour l'instant" />
            ) : (
              <ul className="divide-y divide-line">
                {runs.data.map((r) => (
                  <li key={r.id}>
                    <Link to={`/o/${orgId}/runs/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-hover/50">
                      <Who id={r.agentId} link={false} className="min-w-0 flex-1 text-sm" />
                      <span className="text-xs text-faint">{TRIGGER_LABEL[r.trigger]}</span>
                      <RunStatusChip status={r.status} />
                      <span className="hidden w-24 text-right text-xs text-faint sm:block">{timeAgo(r.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold">Activité récente</h2>
              <Link to={`/o/${orgId}/activite`} className="text-xs text-muted hover:text-fg">
                Tout voir →
              </Link>
            </div>
            {activity.loading && !activity.data ? (
              <Loading />
            ) : !activity.data?.length ? (
              <Empty title="Rien à signaler" />
            ) : (
              <div className="divide-y divide-line">
                {activity.data.map((a) => (
                  <ActivityRow key={a.id} a={a} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  sub,
  subTone,
  tone,
  to,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string | undefined;
  sub?: string;
  subTone?: string;
  tone?: string;
  to?: string;
}) {
  const inner = (
    <div className={cn("card h-full p-3.5 transition", to && "hover:border-line2 hover:bg-panel2")}>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        {icon} {label}
      </div>
      <div className={cn("mt-1.5 text-2xl font-semibold tabular-nums tracking-tight", tone)}>{value ?? "…"}</div>
      <div className={cn("mt-0.5 min-h-4 text-xs text-faint", subTone)}>{sub}</div>
    </div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

function Banner({ tone, icon, title, children, action }: { tone: "red" | "amber"; icon: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start gap-3 rounded-xl border p-3.5",
        tone === "red" ? "border-red-500/35 bg-red-500/10 text-red-100" : "border-amber-500/35 bg-amber-500/10 text-amber-100",
      )}
    >
      <span className="mt-0.5">{tone === "red" ? <XCircle size={18} className="text-red-400" /> : <AlertTriangle size={18} className="text-amber-400" />}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-semibold">
          {icon} {title}
        </div>
        {children && <div className="mt-0.5 text-sm opacity-90">{children}</div>}
      </div>
      {action}
    </div>
  );
}
