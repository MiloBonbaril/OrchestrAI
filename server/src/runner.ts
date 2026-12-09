// Executes one heartbeat as one Codex turn on the agent's thread (persistent
// conversation, or a fresh one each time). OrchestrAI tools are served live,
// events are streamed to the run log, and messages arriving meanwhile are
// steered into the running turn.

import type { Agent, RunEventKind, TokenUsage } from "../../shared/types.ts";
import { config } from "./config.ts";
import * as store from "./store.ts";
import { publish } from "./bus.ts";
import { buildHeartbeat, buildInstructions, instructionsHash, type LiveNote } from "./prompt.ts";
import { callTool, describeCall, forgetRun, toolSpecs } from "./tools.ts";
import { ensureWorkspace, type Workspace } from "./workspace.ts";
import { codex, type ThreadListener } from "./codex/service.ts";
import { askBoard, expireRunApprovals } from "./approvals.ts";

/**
 * Does Codex keep a thread's dynamicTools across thread/resume (after an app-server restart)?
 * Verified against codex 0.156.1: yes. The tool specs are part of the thread hash below, so a
 * change of tools starts a new conversation instead of resuming one with stale definitions.
 */
const RESUME_KEEPS_DYNAMIC_TOOLS = true;

interface ActiveRun {
  runId: string;
  agentId: string;
  threadId: string;
  turnId: string | null;
  steers: number;
  cancelled: boolean;
  interrupt: () => void;
}

const active = new Map<string, ActiveRun>(); // agentId -> run

export function activeRunOf(agentId: string): { runId: string } | null {
  const a = active.get(agentId);
  return a ? { runId: a.runId } : null;
}

/** Deliver text into the agent's running turn. False when it is not working (or the cap is reached). */
export async function steerAgent(agentId: string, note: LiveNote): Promise<boolean> {
  const a = active.get(agentId);
  if (!a || !a.turnId || a.cancelled || a.steers >= config.maxSteersPerRun) return false;
  a.steers++;
  const ok = await codex.steer(a.threadId, a.turnId, note.text);
  if (!ok) {
    a.steers--;
    return false;
  }
  const run = store.getRun(a.runId);
  store.incrementRunSteers(a.runId);
  store.addRunEvent(a.runId, run.orgId, "steer", note.display);
  return true;
}

export function killRun(runId: string): void {
  for (const a of active.values()) {
    if (a.runId !== runId) continue;
    a.cancelled = true;
    a.interrupt();
  }
}

/**
 * Codex config overrides for an agent's thread.
 * - ChatGPT apps (connectors: GitHub, mail…) are switched off unless ORCHESTRAI_CODEX_APPS=1:
 *   an autonomous agent should not act on the operator's accounts.
 * - In MCP mode, OrchestrAI's own MCP server is added and its tools are pre-approved
 *   (with approvalPolicy "never", Codex would otherwise refuse them).
 */
function threadConfig(agent: Agent): Record<string, unknown> {
  const out: Record<string, unknown> = { features: { apps: config.codexApps } };
  if (config.toolsTransport === "mcp") {
    out.mcp_servers = {
      orchestrai: {
        url: `${config.internalUrl}/mcp`,
        http_headers: { Authorization: `Bearer ${store.mcpTokenOf(agent.id)}` },
        default_tools_approval_mode: "approve",
        startup_timeout_sec: 20,
        tool_timeout_sec: 120,
      },
    };
  }
  return out;
}

type Ev = (kind: RunEventKind, text: string) => void;

async function acquireThread(agent: Agent, ws: Workspace, instructions: string, ev: Ev): Promise<{ threadId: string; isNew: boolean }> {
  const org = store.getOrg(agent.orgId);
  const persistent = agent.sessionMode === "persistent";
  const hash = instructionsHash(instructions + "\n" + config.toolsTransport + config.codexApps + JSON.stringify(toolSpecs()));
  const opts = {
    cwd: ws.workspace,
    writableRoots: [ws.workspace, ws.sharedDir],
    instructions,
    model: agent.model,
    ephemeral: !persistent,
    approvalPolicy: org.approvalMode === "board" ? ("on-request" as const) : ("never" as const),
    config: threadConfig(agent),
    ...(config.toolsTransport === "dynamic" ? { dynamicTools: toolSpecs() } : {}),
  };

  const existing = persistent ? store.agentThread(agent.id) : null;
  if (existing) {
    if (existing.hash !== hash) {
      ev("info", "Profil ou consignes modifiés : nouvelle conversation Codex.");
    } else if (codex.isLoaded(existing.threadId)) {
      return { threadId: existing.threadId, isNew: false };
    } else if (config.toolsTransport === "mcp" || RESUME_KEEPS_DYNAMIC_TOOLS) {
      try {
        await codex.resumeThread(existing.threadId, opts);
        ev("info", "Conversation Codex reprise.");
        return { threadId: existing.threadId, isNew: false };
      } catch (e) {
        ev("info", `Reprise de la conversation impossible (${(e as Error).message}) : nouvelle conversation.`);
      }
    } else {
      ev("info", "Codex a redémarré depuis le dernier réveil : nouvelle conversation (NOTES.md fait le lien).");
    }
  }
  const { threadId } = await codex.startThread(opts);
  if (persistent) store.setAgentThread(agent.id, threadId, hash);
  return { threadId, isNew: true };
}

type Outcome =
  | { kind: "completed"; summary: string }
  | { kind: "interrupted" }
  | { kind: "failed"; error: string; info: unknown }
  | { kind: "exit"; error: string };

export async function executeRun(runId: string): Promise<void> {
  const run = store.getRun(runId);
  if (run.status !== "queued") return;
  const agent = store.getAgent(run.agentId);
  const org = store.getOrg(agent.orgId);
  const ws = ensureWorkspace(agent);
  const ev: Ev = (kind, text) => store.addRunEvent(runId, agent.orgId, kind, text);

  const startedAt = store.now();
  store.updateRun(runId, { status: "running", startedAt });
  store.setAgentStatus(agent.id, "running", { lastRunAt: startedAt });

  let outcome: Outcome;
  let usage: TokenUsage | null = null;
  let context: { tokens: number | null; window: number | null } = { tokens: null, window: null };
  let threadId: string | null = null;
  let unsubscribe = () => {};
  const timers: NodeJS.Timeout[] = [];
  const handle: ActiveRun = { runId, agentId: agent.id, threadId: "", turnId: null, steers: 0, cancelled: false, interrupt: () => {} };
  active.set(agent.id, handle);

  try {
    await codex.ensure();
    if (!codex.account) throw new Error("Codex n'est pas connecté à un compte : connectez-vous depuis la page Codex.");
    const instructions = buildInstructions(agent, ws, { network: org.networkAccess });
    const thread = await acquireThread(agent, ws, instructions, ev);
    threadId = thread.threadId;
    handle.threadId = threadId;

    const unread = store.unreadFor(agent.id);
    const input = buildHeartbeat({ agent, run: store.getRun(runId), unread, newConversation: thread.isNew || agent.sessionMode === "fresh" });
    store.markRead(unread.map((m) => m.id));
    store.updateRun(runId, { prompt: input, instructions, threadId });

    outcome = await new Promise<Outcome>((resolve, reject) => {
      let turnId: string | null = null;
      let lastMessage = "";
      let baseline: TokenUsage | null = null;
      let settled = false;
      const finish = (o: Outcome) => {
        if (settled) return;
        settled = true;
        resolve(o);
      };
      // Notifications can arrive before the turn/start response gives us the turn id.
      const early: { method: string; params: any }[] = [];

      const listener: ThreadListener = {
        onNotification(method, params) {
          if (!turnId && params.turnId) {
            early.push({ method, params });
            return;
          }
          if (params.turnId && params.turnId !== turnId) return;
          handleNotification(method, params);
        },
        async onToolCall(call) {
          const res = callTool({ agentId: agent.id, runId }, call.tool, call.arguments);
          ev("tool", describeCall(call.tool, call.arguments, res));
          return res;
        },
        async onApproval(kind, p) {
          const what = kind === "command" ? (p.command ? `$ ${p.command}` : "élévation de droits") : `écriture de fichiers${p.grantRoot ? ` dans ${p.grantRoot}` : ""}`;
          if (store.getOrg(agent.orgId).approvalMode !== "board") {
            ev("error", `Demande refusée (mode autonome) : ${what}${p.reason ? ` — ${p.reason}` : ""}`);
            return "decline";
          }
          const { approval, decision } = askBoard(
            agent.id,
            runId,
            kind,
            { command: p.command ?? null, cwd: p.cwd ?? null, reason: p.reason ?? null, paths: p.grantRoot ? [p.grantRoot] : [] },
            p.reason ?? "",
          );
          ev("info", `En attente du board : ${what}${p.reason ? ` — ${p.reason}` : ""} (demande ${approval.id.slice(0, 8)})`);
          const ok = await decision;
          ev(ok ? "info" : "error", `${ok ? "Accordé" : "Refusé"} par le board : ${what}`);
          return ok ? "accept" : "decline";
        },
        onExit(reason) {
          finish({ kind: "exit", error: reason });
        },
      };

      function handleNotification(method: string, p: any) {
        switch (method) {
          case "item/agentMessage/delta":
            publish("run.delta", agent.orgId, { runId, itemId: p.itemId, kind: "agent_message", delta: p.delta });
            return;
          case "item/reasoning/summaryTextDelta":
            publish("run.delta", agent.orgId, { runId, itemId: p.itemId, kind: "reasoning", delta: p.delta });
            return;
          case "item/started":
            if (p.item?.type === "commandExecution") ev("command", `$ ${stripShell(p.item.command)}`);
            return;
          case "item/completed":
            return onItem(p.item ?? {});
          case "turn/plan/updated": {
            const steps = (p.plan ?? []).map((s: any) => `${s.status === "completed" ? "☑" : s.status === "inProgress" ? "▶" : "☐"} ${s.step}`);
            if (steps.length) ev("plan", [p.explanation, ...steps].filter(Boolean).join("\n"));
            return;
          }
          case "thread/tokenUsage/updated": {
            const t = p.tokenUsage?.total;
            const l = p.tokenUsage?.last;
            if (!t || !l) return;
            if (!baseline) baseline = { inputTokens: t.inputTokens - l.inputTokens, cachedInputTokens: t.cachedInputTokens - l.cachedInputTokens, outputTokens: t.outputTokens - l.outputTokens };
            usage = { inputTokens: t.inputTokens - baseline.inputTokens, cachedInputTokens: t.cachedInputTokens - baseline.cachedInputTokens, outputTokens: t.outputTokens - baseline.outputTokens };
            context = { tokens: l.totalTokens ?? l.inputTokens + l.outputTokens, window: p.tokenUsage.modelContextWindow ?? null };
            return;
          }
          case "thread/compacted":
            ev("info", "Contexte compacté par Codex.");
            return;
          case "error":
            ev(p.willRetry ? "info" : "error", `${p.willRetry ? "Nouvelle tentative : " : ""}${p.error?.message ?? "erreur Codex"}`);
            return;
          case "turn/completed": {
            const turn = p.turn ?? {};
            if (turn.status === "completed") finish({ kind: "completed", summary: lastMessage });
            else if (turn.status === "interrupted") finish({ kind: "interrupted" });
            else finish({ kind: "failed", error: turn.error?.message ?? "tour échoué", info: turn.error?.codexErrorInfo ?? null });
            return;
          }
        }
      }

      function onItem(it: any) {
        switch (it.type) {
          case "agentMessage":
            if (it.text) {
              lastMessage = it.text;
              ev("agent_message", it.text);
            }
            return;
          case "reasoning": {
            const text = (it.summary?.length ? it.summary : it.content ?? []).join("\n\n").trim();
            if (text) ev("reasoning", text);
            return;
          }
          case "commandExecution": {
            const out = String(it.aggregatedOutput ?? "").trim();
            ev("command", `↳ code ${it.exitCode ?? "?"}${out ? `\n${out.length > 4000 ? out.slice(0, 1500) + "\n…\n" + out.slice(-2000) : out}` : ""}`);
            return;
          }
          case "fileChange":
            ev("file_change", (it.changes ?? []).map((c: any) => `${typeof c.kind === "string" ? c.kind : c.kind?.type ?? "edit"} ${c.path}`).join("\n") || "fichiers modifiés");
            return;
          case "mcpToolCall":
            if (it.server === "orchestrai") return; // logged by the MCP endpoint
            ev("tool", `${it.server}.${it.tool} ${it.status ?? ""}${it.error?.message ? ` — ${it.error.message}` : ""}`);
            return;
          case "webSearch":
            ev("tool", `recherche web : ${it.query ?? it.action?.query ?? ""}`);
            return;
          case "contextCompaction":
            ev("info", "Contexte compacté.");
            return;
        }
      }

      unsubscribe = codex.subscribe(threadId!, listener);
      handle.interrupt = () => {
        if (turnId) void codex.interrupt(threadId!, turnId);
        // Codex normally confirms with turn/completed(interrupted); do not hang if it does not.
        timers.push(setTimeout(() => finish({ kind: "interrupted" }), turnId ? 15_000 : 0));
      };
      if (handle.cancelled) handle.interrupt();

      timers.push(
        setTimeout(() => {
          ev("error", `Délai dépassé (${config.runTimeoutMs / 60_000} min) : interruption du tour.`);
          handle.interrupt();
        }, config.runTimeoutMs),
      );

      codex
        .startTurn({
          threadId: threadId!,
          text: input,
          cwd: ws.workspace,
          model: agent.model,
          effort: agent.reasoningEffort,
          writableRoots: [ws.sharedDir],
          networkAccess: org.networkAccess,
          approvalPolicy: org.approvalMode === "board" ? "on-request" : "never",
        })
        .then((id) => {
          turnId = id;
          handle.turnId = id;
          store.updateRun(runId, { turnId: id });
          if (handle.cancelled) handle.interrupt();
          for (const e of early.splice(0)) if (e.params.turnId === id) handleNotification(e.method, e.params);
        })
        .catch(reject);
    });
  } catch (e) {
    outcome = { kind: "failed", error: (e as Error).message, info: null };
  } finally {
    for (const t of timers) clearTimeout(t);
    unsubscribe();
    if (active.get(agent.id) === handle) active.delete(agent.id);
    forgetRun(runId);
    expireRunApprovals(runId);
  }

  // ----- record the outcome -----
  const finishedAt = store.now();
  if (threadId && agent.sessionMode === "persistent" && outcome.kind !== "exit" && store.agentThread(agent.id)?.threadId === threadId)
    store.recordAgentTurn(agent.id, context);

  if (outcome.kind === "completed") {
    const summary = outcome.summary.trim().slice(0, 2000) || "(aucun résumé)";
    store.updateRun(runId, { status: "succeeded", summary, usage: usage ?? undefined, finishedAt });
    store.logActivity(agent.orgId, agent.id, "run.finished", "run", runId, summary.slice(0, 300));
  } else if (handle.cancelled) {
    ev("info", "Exécution annulée par le board.");
    store.updateRun(runId, { status: "cancelled", error: "annulée par le board", usage: usage ?? undefined, finishedAt });
  } else {
    const error = outcome.kind === "interrupted" ? "délai dépassé" : outcome.error;
    ev("error", error);
    store.updateRun(runId, { status: "failed", error, usage: usage ?? undefined, finishedAt });
    store.logActivity(agent.orgId, "system", "run.failed", "run", runId, `${agent.name} : ${error.slice(0, 300)}`);
    if (outcome.kind === "failed") {
      const info = outcome.info;
      if (info === "usageLimitExceeded" || info === "rateLimitExceeded") void codex.noteUsageLimit();
      if (info === "unauthorized") void codex.refreshAccount().catch(() => {});
      if (info === "contextWindowExceeded" || info === "threadRollbackFailed") store.clearAgentThread(agent.id);
    }
    if (outcome.kind === "exit" && threadId) codex.forget(threadId);
  }

  const fresh = store.findAgent(agent.id);
  if (fresh && fresh.status !== "paused") {
    const ok = outcome.kind === "completed" || handle.cancelled;
    store.setAgentStatus(agent.id, store.hasPendingRun(agent.id) ? "queued" : ok ? "idle" : "error");
  }
}

function stripShell(cmd: unknown): string {
  const s = String(cmd ?? "");
  const m = s.match(/^\S+\s+-l?c\s+(['"])([\s\S]*)\1$/);
  return m ? m[2] : s;
}
