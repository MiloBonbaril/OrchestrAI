// Heartbeat queue. An agent has at most one queued run at a time (later wake
// reasons are merged into it) and at most one running run. A global cap
// bounds concurrent Codex turns; a per-agent hourly cap stops loops of agents
// waking each other forever. Nothing starts while Codex is unavailable (not
// logged in, usage limit reached): runs stay queued until it is back.

import type { Run } from "../../shared/types.ts";
import { config } from "./config.ts";
import * as store from "./store.ts";
import { executeRun, killRun } from "./runner.ts";
import { codex } from "./codex/service.ts";

const running = new Map<string, string>(); // runId -> agentId

export function wake(agentId: string, trigger: Run["trigger"], reason: string): Run | null {
  const agent = store.findAgent(agentId);
  if (!agent) return null;
  const org = store.getOrg(agent.orgId);
  if (org.paused || agent.status === "paused") return null;

  const pending = store.hasPendingRun(agentId);
  if (pending) {
    if (!pending.reason.includes(reason)) {
      const merged = `${pending.reason}\n${reason}`.slice(-2000);
      store.updateRunReason(pending.id, merged);
    }
    return store.getRun(pending.id);
  }

  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  if (trigger !== "manual" && store.runsSince(agentId, hourAgo) >= org.maxRunsPerAgentPerHour) {
    store.logActivity(agent.orgId, "system", "agent.rate_limited", "agent", agentId,
      `${agent.name} a atteint ${org.maxRunsPerAgentPerHour} réveils/heure ; réveil ignoré (${reason})`);
    return null;
  }

  const r = store.createRun(agent, trigger, reason);
  if (agent.status === "idle" || agent.status === "error") store.setAgentStatus(agentId, "queued");
  queueMicrotask(pump);
  return r;
}

export function pump(): void {
  if (!codex.canRun()) {
    // Start Codex lazily when work is waiting; pump() is called again once it is ready.
    if (codex.state === "stopped" && store.queuedRuns().length) codex.ensure().catch(() => {});
    return;
  }
  const busyAgents = new Set(running.values());
  for (const r of store.queuedRuns()) {
    if (running.size >= config.maxConcurrentRuns) return;
    if (busyAgents.has(r.agentId)) continue;
    const agent = store.findAgent(r.agentId);
    if (!agent) continue;
    if (store.getOrg(agent.orgId).paused || agent.status === "paused") continue;
    running.set(r.id, r.agentId);
    busyAgents.add(r.agentId);
    executeRun(r.id)
      .catch((e) => console.error("[scheduler] run crashed", r.id, e))
      .finally(() => {
        running.delete(r.id);
        pump();
      });
  }
}

export function cancelRun(runId: string): Run {
  const r = store.getRun(runId);
  if (r.status === "queued") {
    const out = store.updateRun(runId, { status: "cancelled", finishedAt: store.now() });
    const agent = store.findAgent(r.agentId);
    if (agent?.status === "queued") store.setAgentStatus(r.agentId, "idle");
    return out;
  }
  if (r.status === "running") killRun(runId);
  return store.getRun(runId);
}

export function isRunning(runId: string): boolean {
  return running.has(runId);
}

codex.onReady(() => queueMicrotask(pump));

/** Periodic heartbeats for agents with heartbeatMinutes > 0, plus a safety pump. */
export function startTicker(): NodeJS.Timeout {
  const tick = () => {
    for (const org of store.listOrgs()) {
      if (org.paused) continue;
      for (const a of store.listAgents(org.id)) {
        if (a.heartbeatMinutes <= 0 || a.status !== "idle") continue;
        const last = a.lastRunAt ? Date.parse(a.lastRunAt) : 0;
        if (Date.now() - last >= a.heartbeatMinutes * 60_000) wake(a.id, "schedule", "réveil périodique");
      }
    }
    pump();
  };
  return setInterval(tick, 30_000);
}
