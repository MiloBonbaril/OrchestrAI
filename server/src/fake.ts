// Scripted stand-in for Codex (ORCHESTRAI_FAKE_CODEX=1): exercises the whole
// heartbeat → actions → triggers loop in tests and demos without spending quota.

import type { Agent, RunEvent } from "../../shared/types.ts";
import type { AgentResult, RawAction } from "./actions.ts";
import * as store from "./store.ts";
import { BOARD } from "./store.ts";

const blank: Omit<RawAction, "type"> = {
  to: null, task: null, title: null, body: null, status: null, priority: null, assignee: null,
  agent: null, name: null, role: null, personality: null, instructions: null, parent_task: null,
};

export async function fakeCodex(agent: Agent, _prompt: string, ev: (k: RunEvent["kind"], t: string) => void): Promise<AgentResult> {
  await new Promise((r) => setTimeout(r, Number(process.env.ORCHESTRAI_FAKE_DELAY_MS ?? 50)));
  ev("agent_message", `(simulation) ${agent.name} examine sa situation.`);
  const actions: RawAction[] = [];

  // Reply up the chain only (board or manager), so fake agents never ping-pong forever.
  const recent = store.conversation(agent.orgId, agent.id, agent.reportsTo ?? BOARD, 1);
  const last = recent[recent.length - 1];
  if (last && last.fromId !== agent.id && last.readAt && Date.now() - Date.parse(last.readAt) < 5000) {
    actions.push({ ...blank, type: "send_message", to: agent.reportsTo ? store.getAgent(agent.reportsTo).name : "board", body: `Bien reçu : « ${last.body.slice(0, 60)} »` });
  }

  const open = store.listTasks(agent.orgId, { assigneeId: agent.id }).filter((t) => !["done", "cancelled", "in_review"].includes(t.status));
  const task = open[0];
  if (task) {
    const reports = store.contactsOf(agent).reports;
    const subs = store.listTasks(agent.orgId, { parentId: task.id });
    if (reports.length && !subs.length) {
      actions.push({ ...blank, type: "create_task", title: `Sous-partie de ${task.key}`, body: task.title, assignee: store.getAgent(reports[0]).name, parent_task: task.key, priority: "medium" });
      actions.push({ ...blank, type: "update_task", task: task.key, status: "in_progress", body: "Je délègue une partie à mon équipe." });
    } else if (subs.length && subs.some((s) => s.status !== "done")) {
      // waiting on subtasks
    } else {
      actions.push({ ...blank, type: "update_task", task: task.key, status: "done", body: "Travail terminé (simulation)." });
    }
  }
  ev("command", "$ cat NOTES.md\n↳ code 0");
  return { summary: `${agent.name} : ${actions.length} action(s) en simulation`, actions };
}
