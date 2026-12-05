// Event → heartbeat rules. Both the board (HTTP routes) and agents (actions)
// go through these, so an agent is woken the same way whoever acted.

import type { Message, Task, TaskComment } from "../../shared/types.ts";
import { BOARD, findAgent } from "./store.ts";
import { wake } from "./scheduler.ts";

const REVIEW_STATUSES = new Set(["in_review", "done", "blocked", "cancelled"]);

export function onMessage(m: Message): void {
  if (m.toId === BOARD) return;
  const from = m.fromId === BOARD ? "le board" : findAgent(m.fromId)?.name ?? "?";
  wake(m.toId, "message", `nouveau message de ${from}`);
}

export function onComment(task: Task, c: TaskComment): void {
  if (task.assigneeId && task.assigneeId !== c.authorId) {
    const from = c.authorId === BOARD ? "le board" : findAgent(c.authorId)?.name ?? "?";
    wake(task.assigneeId, "comment", `${from} a commenté ${task.key}`);
  }
}

export function onTaskChanged(before: Task | null, after: Task, actorId: string): void {
  // New assignee: wake them (agents assigning to themselves also get a follow-up heartbeat).
  if (after.assigneeId && after.assigneeId !== before?.assigneeId && !["done", "cancelled"].includes(after.status)) {
    wake(after.assigneeId, "assignment", `${after.key} vous a été assignée`);
  }
  // Delegated work reaching review/done/blocked: wake the agent who created it so it can follow up.
  if (
    before &&
    before.status !== after.status &&
    REVIEW_STATUSES.has(after.status) &&
    after.createdBy !== BOARD &&
    after.createdBy !== actorId &&
    findAgent(after.createdBy)
  ) {
    wake(after.createdBy, "comment", `${after.key} (que vous avez créée) est passée en « ${after.status} »`);
  }
}
