import type { AgentStatus, Agent, RunStatus, RunTrigger, RunEvent, TaskPriority, TaskStatus } from "./types.ts";

export const BOARD = "board";
export const SYSTEM = "system";

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------ labels ------------------------------ */

export const STATUS_LABEL: Record<TaskStatus, string> = {
  backlog: "Backlog",
  todo: "À faire",
  in_progress: "En cours",
  in_review: "En revue",
  blocked: "Bloquée",
  done: "Terminée",
  cancelled: "Annulée",
};

/** [chip classes, dot/bar color class] */
export const STATUS_STYLE: Record<TaskStatus, { chip: string; bar: string; text: string }> = {
  backlog: { chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30", bar: "bg-slate-500", text: "text-slate-300" },
  todo: { chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30", bar: "bg-sky-500", text: "text-sky-300" },
  in_progress: { chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30", bar: "bg-amber-500", text: "text-amber-300" },
  in_review: { chip: "bg-violet-500/15 text-violet-300 ring-violet-500/30", bar: "bg-violet-500", text: "text-violet-300" },
  blocked: { chip: "bg-red-500/15 text-red-300 ring-red-500/30", bar: "bg-red-500", text: "text-red-300" },
  done: { chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30", bar: "bg-emerald-500", text: "text-emerald-300" },
  cancelled: { chip: "bg-zinc-500/15 text-zinc-400 ring-zinc-500/30", bar: "bg-zinc-600", text: "text-zinc-400" },
};

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: "Basse",
  medium: "Moyenne",
  high: "Haute",
  urgent: "Urgente",
};
export const PRIORITY_STYLE: Record<TaskPriority, { chip: string; text: string }> = {
  low: { chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30", text: "text-slate-400" },
  medium: { chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30", text: "text-sky-400" },
  high: { chip: "bg-orange-500/15 text-orange-300 ring-orange-500/30", text: "text-orange-400" },
  urgent: { chip: "bg-red-500/15 text-red-300 ring-red-500/30", text: "text-red-400" },
};

export const AGENT_STATUS_LABEL: Record<AgentStatus, string> = {
  idle: "Au repos",
  queued: "En file",
  running: "En exécution",
  paused: "En pause",
  error: "Erreur",
};
export const AGENT_STATUS_STYLE: Record<AgentStatus, { dot: string; chip: string }> = {
  idle: { dot: "bg-slate-500", chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30" },
  queued: { dot: "bg-sky-400", chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30" },
  running: { dot: "bg-emerald-400", chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  paused: { dot: "bg-amber-400", chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30" },
  error: { dot: "bg-red-500", chip: "bg-red-500/15 text-red-300 ring-red-500/30" },
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  queued: "En file",
  running: "En cours",
  succeeded: "Réussie",
  failed: "Échouée",
  cancelled: "Annulée",
};
export const RUN_STATUS_STYLE: Record<RunStatus, string> = {
  queued: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
  running: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  succeeded: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  failed: "bg-red-500/15 text-red-300 ring-red-500/30",
  cancelled: "bg-zinc-500/15 text-zinc-400 ring-zinc-500/30",
};
export const TRIGGER_LABEL: Record<RunTrigger, string> = {
  manual: "Manuel",
  assignment: "Assignation",
  message: "Message",
  comment: "Commentaire",
  schedule: "Planifié",
  approval: "Approbation",
};
export const EVENT_KIND_LABEL: Record<RunEvent["kind"], string> = {
  agent_message: "Message",
  reasoning: "Raisonnement",
  command: "Commande",
  file_change: "Fichiers",
  tool: "Outil",
  steer: "Reçu en direct",
  plan: "Plan",
  error: "Erreur",
  info: "Info",
};

export const EFFORT_LABEL: Record<string, string> = {
  minimal: "Minimal",
  low: "Faible",
  medium: "Moyen",
  high: "Élevé",
  xhigh: "Très élevé",
  max: "Maximal",
  ultra: "Ultra",
};
export const effortLabel = (e: string) => EFFORT_LABEL[e] ?? e;

const ACTION_LABEL: Record<string, string> = {
  "task.created": "a créé la tâche",
  "task.updated": "a modifié la tâche",
  "task.status_changed": "a changé le statut de la tâche",
  "task.assigned": "a assigné la tâche",
  "task.deleted": "a supprimé la tâche",
  "task.commented": "a commenté la tâche",
  "comment.created": "a commenté",
  "agent.created": "a créé l'agent",
  "agent.updated": "a modifié l'agent",
  "agent.profile_updated": "a mis à jour le profil de l'agent",
  "agent.deleted": "a supprimé l'agent",
  "agent.paused": "a mis en pause l'agent",
  "agent.resumed": "a repris l'agent",
  "agent.woken": "a réveillé l'agent",
  "agent.hired": "a recruté l'agent",
  "agent.hire_requested": "a demandé un recrutement",
  "message.sent": "a envoyé un message",
  "message.created": "a envoyé un message",
  "org.created": "a créé l'organisation",
  "org.updated": "a modifié l'organisation",
  "approval.requested": "a demandé une approbation",
  "approval.approved": "a approuvé une demande",
  "approval.rejected": "a rejeté une demande",
  "approval.expired": "demande expirée",
  "agent.session_reset": "a réinitialisé la conversation Codex de l'agent",
  "agent.rate_limited": "a bloqué un réveil (limite horaire atteinte)",
  "run.finished": "a terminé une exécution",
  "run.started": "a démarré une exécution",
  "run.succeeded": "a terminé une exécution",
  "run.failed": "exécution échouée",
  "run.cancelled": "exécution annulée",
};
export function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action.replace(/[._]/g, " ");
}

/* ------------------------------ time ------------------------------ */

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 0 || diff < 10) return "à l'instant";
  if (diff < 60) return `il y a ${Math.floor(diff)} s`;
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 30) return `il y a ${Math.floor(diff / 86400)} j`;
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
export function formatDay(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === yest.toDateString()) return "Hier";
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

export function formatDuration(start: string | null, end: string | null): string {
  if (!start) return "—";
  const ms = (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function formatResetIn(iso: string | null | undefined): string {
  if (!iso) return "";
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (min <= 0) return "réinitialisation imminente";
  if (min < 60) return `réinitialisé dans ${min} min`;
  if (min < 48 * 60) return `réinitialisé dans ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
  return `réinitialisé le ${new Date(iso).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}`;
}

export function windowLabel(minutes: number | null): string {
  if (!minutes) return "Fenêtre";
  if (minutes % 10080 === 0) return minutes === 10080 ? "Hebdomadaire" : `${minutes / 10080} semaines`;
  if (minutes % 1440 === 0) return minutes === 1440 ? "Journalier" : `${minutes / 1440} jours`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${minutes} min`;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)} k`;
  return String(n);
}

/* ------------------------------ org helpers ------------------------------ */

/** ids of every agent below `id` in the hierarchy (not including id). */
export function descendantIds(agents: Agent[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const a of agents) {
      if (a.reportsTo === cur && !out.has(a.id)) {
        out.add(a.id);
        stack.push(a.id);
      }
    }
  }
  return out;
}

/** The server says conversation pairs are "sorted"; sort the same way (plain string order). */
export function sortPair(x: string, y: string): [string, string] {
  return x <= y ? [x, y] : [y, x];
}

export function derivePrefix(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  let p = "";
  if (words.length >= 2) p = words.map((w) => w[0]).join("");
  else p = (words[0] ?? "").slice(0, 4);
  return p
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 5);
}

export const AVATAR_CHOICES = ["🤖", "🧠", "👩‍💼", "👨‍💻", "🧑‍🎨", "🦊", "🐙", "🦉", "🐝", "🚀", "🛠️", "📈", "🔬", "🧪", "🎯", "📝", "🛡️", "🎧", "🧭", "⚡"];
export const COLOR_CHOICES = ["#6366f1", "#8b5cf6", "#ec4899", "#ef4444", "#f97316", "#f59e0b", "#84cc16", "#10b981", "#14b8a6", "#06b6d4", "#3b82f6", "#64748b"];
