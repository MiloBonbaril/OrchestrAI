// Event → agent rules. Both the board (HTTP routes) and agents (tools) go
// through these, so an agent is reached the same way whoever acted. If the
// target is working right now, the event is steered into its running turn;
// otherwise it wakes the target up for a new heartbeat.

import type { Message, RunTrigger, Task, TaskComment } from "../../shared/types.ts";
import { BOARD, findAgent, markRead } from "./store.ts";
import { wake } from "./scheduler.ts";
import { steerAgent } from "./runner.ts";
import { liveNote, type LiveNote } from "./prompt.ts";

const REVIEW_STATUSES = new Set(["in_review", "done", "blocked", "cancelled"]);

function deliver(agentId: string, trigger: RunTrigger, reason: string, live: LiveNote | null, onLive?: () => void): void {
  if (!live) {
    wake(agentId, trigger, reason);
    return;
  }
  void steerAgent(agentId, live)
    .catch(() => false)
    .then((ok) => {
      if (ok) onLive?.();
      else wake(agentId, trigger, reason);
    });
}

const who = (id: string) => (id === BOARD ? "le board" : findAgent(id)?.name ?? "?");

export function onMessage(m: Message): void {
  if (m.toId === BOARD) return;
  deliver(m.toId, "message", `nouveau message de ${who(m.fromId)}`, liveNote.message(m), () => markRead([m.id]));
}

export function onComment(task: Task, c: TaskComment): void {
  if (task.assigneeId && task.assigneeId !== c.authorId) {
    deliver(task.assigneeId, "comment", `${who(c.authorId)} a commenté ${task.key}`, liveNote.comment(task, c.authorId, c.body));
  }
}

export function onTaskChanged(before: Task | null, after: Task, actorId: string): void {
  // New assignee: reach them (agents assigning to themselves get a follow-up heartbeat).
  if (after.assigneeId && after.assigneeId !== before?.assigneeId && !["done", "cancelled"].includes(after.status)) {
    const self = after.assigneeId === actorId;
    deliver(after.assigneeId, "assignment", `${after.key} vous a été assignée`, self ? null : liveNote.assigned(after, actorId));
  }
  // Delegated work reaching review/done/blocked: reach the agent who created it so it can follow up.
  if (
    before &&
    before.status !== after.status &&
    REVIEW_STATUSES.has(after.status) &&
    after.createdBy !== BOARD &&
    after.createdBy !== actorId &&
    findAgent(after.createdBy)
  ) {
    deliver(after.createdBy, "comment", `${after.key} (que vous avez créée) est passée en « ${after.status} »`, liveNote.reviewed(after));
  }
}
