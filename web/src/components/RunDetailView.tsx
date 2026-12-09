import { useState } from "react";
import { AlertTriangle, Brain, CheckCircle2, ChevronDown, FileDiff, Info, ListChecks, MessageSquare, Radio, Send, Square, Terminal, Wrench, XCircle } from "lucide-react";
import { api } from "../api.ts";
import { useResource, useTick } from "../hooks.ts";
import { useLiveEvent } from "../live.ts";
import { EVENT_KIND_LABEL, TRIGGER_LABEL, cn, formatDateTime, formatDuration, formatTokens, formatTime } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Run, RunDelta, RunDetail, RunEvent } from "../types.ts";
import { useConfirm } from "./Confirm.tsx";
import { Who } from "./Participant.tsx";
import { useToast } from "./Toast.tsx";
import { Chip, ErrorBox, Loading, RunStatusChip } from "./ui.tsx";

const KIND_STYLE: Record<RunEvent["kind"], { icon: typeof Info; tone: string; box: string }> = {
  agent_message: { icon: MessageSquare, tone: "text-sky-300", box: "border-sky-500/25 bg-sky-500/5" },
  reasoning: { icon: Brain, tone: "text-violet-300", box: "border-violet-500/20 bg-violet-500/5 italic text-muted" },
  command: { icon: Terminal, tone: "text-emerald-300", box: "border-line2 bg-black/40 font-mono text-[12.5px]" },
  file_change: { icon: FileDiff, tone: "text-amber-300", box: "border-amber-500/20 bg-amber-500/5 font-mono text-[12.5px]" },
  tool: { icon: Wrench, tone: "text-cyan-300", box: "border-cyan-500/20 bg-cyan-500/5 font-mono text-[12.5px]" },
  steer: { icon: Radio, tone: "text-pink-300", box: "border-pink-500/30 bg-pink-500/5" },
  plan: { icon: ListChecks, tone: "text-indigo-300", box: "border-indigo-500/25 bg-indigo-500/5 text-[12.5px]" },
  error: { icon: AlertTriangle, tone: "text-red-300", box: "border-red-500/30 bg-red-500/10 text-red-100" },
  info: { icon: Info, tone: "text-slate-400", box: "border-line bg-transparent text-muted" },
};

export function RunDetailView({ runId, onBack }: { runId: string; onBack?: () => void }) {
  const { reloadAgents } = useOrg();
  const toast = useToast();
  const confirm = useConfirm();
  const res = useResource(() => api.getRun(runId), [runId], { live: [] });
  const { setData, reload } = res;
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [streaming, setStreaming] = useState<Record<string, { kind: RunDelta["kind"]; text: string }>>({});
  useTick(1000);

  useLiveEvent(
    (e) => {
      if (e.type !== "run.delta") return;
      const d = e.data as RunDelta;
      if (d.runId !== runId) return;
      setStreaming((cur) => ({ ...cur, [d.itemId]: { kind: d.kind, text: (cur[d.itemId]?.text ?? "") + d.delta } }));
    },
    ["run.delta"],
  );

  useLiveEvent(
    (e) => {
      if (e.type === "run.event") {
        const ev = e.data as RunEvent;
        if (ev.runId !== runId) return;
        if (ev.kind === "agent_message" || ev.kind === "reasoning")
          setStreaming((cur) => Object.fromEntries(Object.entries(cur).filter(([, v]) => v.kind !== ev.kind)));
        setData((d) => {
          if (!d || d.events.some((x) => x.id === ev.id || x.seq === ev.seq)) return d;
          return { ...d, events: [...d.events, ev].sort((p, q) => p.seq - q.seq) };
        });
      } else if (e.type === "run.updated") {
        const r = e.data as Run;
        if (r.id !== runId) return;
        setData((d) => (d ? { ...d, ...r } : d));
        if (r.status !== "running" && r.status !== "queued") {
          setStreaming({});
          reload();
        }
      }
    },
    ["run.event", "run.updated"],
  );

  const run = res.data;
  if (res.loading && !run) return <Loading />;
  if (res.error && !run) return <ErrorBox message={res.error} onRetry={reload} />;
  if (!run) return null;

  const live = run.status === "running" || run.status === "queued";
  const kinds = [...new Set(run.events.map((e) => e.kind))];
  const shown = run.events.filter((e) => !hidden.has(e.kind));

  const cancel = async () => {
    if (!(await confirm({ title: "Annuler l'exécution ?", message: "Le processus Codex de l'agent sera interrompu.", confirmLabel: "Annuler l'exécution", danger: true }))) return;
    await toast.run(() => api.cancelRun(run.id), "Exécution annulée");
    reload();
    reloadAgents();
  };

  return (
    <div className="space-y-4">
      {onBack && (
        <button className="btn btn-ghost btn-sm -ml-2" onClick={onBack}>
          ← Toutes les exécutions
        </button>
      )}

      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <RunStatusChip status={run.status} />
          <Chip className="bg-hover text-muted ring-line2">{TRIGGER_LABEL[run.trigger]}</Chip>
          <Who id={run.agentId} />
          {run.steers > 0 && <Chip className="bg-pink-500/15 text-pink-300 ring-pink-500/30">{run.steers} reçu(s) en direct</Chip>}
          <div className="flex-1" />
          {live && (
            <button className="btn btn-danger btn-sm" onClick={cancel}>
              <Square size={12} /> Annuler
            </button>
          )}
        </div>
        {run.reason && <p className="mt-2 text-sm text-muted">« {run.reason} »</p>}
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
          <Meta label="Créée" value={formatDateTime(run.createdAt)} />
          <Meta label="Démarrée" value={formatDateTime(run.startedAt)} />
          <Meta label="Terminée" value={formatDateTime(run.finishedAt)} />
          <Meta label="Durée" value={run.startedAt ? formatDuration(run.startedAt, run.finishedAt) : "—"} />
        </dl>
        {run.usage && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3 text-xs">
            <Chip className="bg-hover text-muted ring-line2">Entrée {formatTokens(run.usage.inputTokens)}</Chip>
            <Chip className="bg-hover text-muted ring-line2">dont cache {formatTokens(run.usage.cachedInputTokens)}</Chip>
            <Chip className="bg-hover text-muted ring-line2">Sortie {formatTokens(run.usage.outputTokens)}</Chip>
          </div>
        )}
      </div>

      {run.error && <ErrorBox message={run.error} />}
      {run.summary && (
        <div className="card p-4">
          <div className="label">Résumé</div>
          <p className="whitespace-pre-wrap text-sm">{run.summary}</p>
        </div>
      )}

      {run.status === "running" && <SteerBox agentId={run.agentId} />}

      <details className="card group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
          Message de réveil
          <ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
        </summary>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words border-t border-line p-4 font-mono text-xs text-muted">{run.prompt || "(vide)"}</pre>
      </details>
      {run.instructions && (
        <details className="card group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
            Instructions permanentes de la conversation
            <ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
          </summary>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words border-t border-line p-4 font-mono text-xs text-muted">{run.instructions}</pre>
        </details>
      )}

      <ActionsList run={run} />

      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Journal d'exécution</h3>
          <span className="text-xs text-faint">{run.events.length} évènement(s)</span>
          <div className="flex-1" />
          {kinds.map((k) => {
            const off = hidden.has(k);
            const KI = KIND_STYLE[k].icon;
            return (
              <button
                key={k}
                onClick={() =>
                  setHidden((h) => {
                    const n = new Set(h);
                    if (n.has(k)) n.delete(k);
                    else n.add(k);
                    return n;
                  })
                }
                className={cn("flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition", off ? "border-line text-faint line-through" : "border-line2 text-muted hover:text-fg")}
              >
                <KI size={11} /> {EVENT_KIND_LABEL[k]}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {shown.map((ev) => (
            <EventItem key={ev.id} ev={ev} />
          ))}
          {shown.length === 0 && !live && <div className="card p-6 text-center text-sm text-muted">Aucun évènement.</div>}
          {live &&
            Object.entries(streaming)
              .filter(([, v]) => v.text.trim() && !hidden.has(v.kind))
              .map(([id, v]) => {
                const st = KIND_STYLE[v.kind];
                return (
                  <div key={id} className={cn("rounded-lg border border-dashed px-3 py-2", st.box)}>
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] not-italic">
                      <st.icon size={12} className={st.tone} />
                      <span className={cn("font-semibold uppercase tracking-wide", st.tone)}>{EVENT_KIND_LABEL[v.kind]}</span>
                      <span className="text-faint">· en cours d'écriture…</span>
                    </div>
                    <div className="whitespace-pre-wrap break-words text-sm">{v.text}</div>
                  </div>
                );
              })}
          {live && (
            <div className="flex items-center gap-2 px-1 py-2 text-xs text-emerald-300">
              <span className="dot-running inline-block h-2 w-2 rounded-full bg-emerald-400" />
              {run.status === "queued" ? "En attente de démarrage…" : "L'agent travaille…"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SteerBox({ agentId }: { agentId: string }) {
  const { agentById } = useOrg();
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const agent = agentById(agentId);
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    const r = await toast.run(() => api.sendMessage(agentId, body), "Message transmis");
    setBusy(false);
    if (r) setText("");
  };
  return (
    <div className="card p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted">
        <Radio size={12} className="text-pink-300" /> Écrire à {agent?.name ?? "l'agent"} pendant qu'il travaille : le message lui parvient en direct, sans attendre la fin de l'exécution.
      </div>
      <div className="flex gap-2">
        <input
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && void send()}
          placeholder="Change de priorité : d'abord…"
        />
        <button className="btn btn-primary" onClick={send} disabled={busy || !text.trim()}>
          <Send size={14} />
        </button>
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-faint">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

function ActionsList({ run }: { run: RunDetail }) {
  const { resolveText } = useOrg();
  if (!run.actions?.length) return null;
  return (
    <div className="card">
      <div className="border-b border-line px-4 py-2.5 text-sm font-semibold">Actions sur l'organisation ({run.actions.length})</div>
      <ul className="divide-y divide-line">
        {run.actions.map((a, i) => (
          <li key={i} className="flex items-start gap-2.5 px-4 py-2.5 text-sm">
            {a.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-red-400" />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded bg-hover px-1.5 py-0.5 font-mono text-xs">{a.type}</code>
                <Chip className={a.ok ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" : "bg-red-500/15 text-red-300 ring-red-500/30"}>{a.ok ? "OK" : "Rejetée"}</Chip>
              </div>
              {a.detail && <p className="mt-1 break-words text-xs text-muted">{resolveText(a.detail)}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EventItem({ ev }: { ev: RunEvent }) {
  const { resolveText } = useOrg();
  const [expanded, setExpanded] = useState(false);
  const st = KIND_STYLE[ev.kind] ?? KIND_STYLE.info;
  const text = resolveText(ev.text ?? "");
  const long = text.length > 700 || text.split("\n").length > 14;
  return (
    <div className={cn("rounded-lg border px-3 py-2", st.box)}>
      <div className="mb-1 flex items-center gap-1.5 text-[11px] not-italic">
        <st.icon size={12} className={st.tone} />
        <span className={cn("font-semibold uppercase tracking-wide", st.tone)}>{EVENT_KIND_LABEL[ev.kind] ?? ev.kind}</span>
        <span className="text-faint">· {formatTime(ev.createdAt)}</span>
        <span className="ml-auto text-faint">#{ev.seq}</span>
      </div>
      <div className={cn("whitespace-pre-wrap break-words text-sm", !expanded && long && "max-h-48 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]", ev.kind !== "agent_message" && ev.kind !== "reasoning" && "text-[12.5px]")}>
        {text}
      </div>
      {long && (
        <button className="mt-1 cursor-pointer text-xs not-italic text-accent hover:underline" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Réduire" : "Voir tout"}
        </button>
      )}
    </div>
  );
}
