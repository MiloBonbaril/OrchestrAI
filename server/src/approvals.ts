// Sandbox escalations (Codex asking to run a command outside the sandbox, reach
// the network or write elsewhere) wait for the board while the turn is paused.

import type { Approval, SandboxPayload } from "../../shared/types.ts";
import { config } from "./config.ts";
import * as store from "./store.ts";

const waiters = new Map<string, { resolve: (ok: boolean) => void; timer: NodeJS.Timeout; runId: string }>();

export function askBoard(
  agentId: string,
  runId: string,
  type: "command" | "file_change",
  payload: SandboxPayload,
  reason: string,
): { approval: Approval; decision: Promise<boolean> } {
  const agent = store.getAgent(agentId);
  const approval = store.createApproval(agent.orgId, agentId, { type, payload, reason, runId });
  const decision = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      waiters.delete(approval.id);
      try {
        store.setApprovalStatus(approval.id, "expired");
      } catch {}
      resolve(false);
    }, config.approvalTimeoutMs);
    waiters.set(approval.id, { resolve, timer, runId });
  });
  return { approval, decision };
}

/** Board decision on a sandbox escalation. Returns false if nobody waits for it anymore. */
export function decide(approvalId: string, ok: boolean): boolean {
  const w = waiters.get(approvalId);
  if (!w) return false;
  clearTimeout(w.timer);
  waiters.delete(approvalId);
  w.resolve(ok);
  return true;
}

/** The run is over: its pending escalations can no longer be granted. */
export function expireRunApprovals(runId: string): void {
  for (const [id, w] of waiters) {
    if (w.runId !== runId) continue;
    clearTimeout(w.timer);
    waiters.delete(id);
    try {
      store.setApprovalStatus(id, "expired");
    } catch {}
    w.resolve(false);
  }
}
