// Builds the heartbeat prompt: everything an agent needs to know about itself,
// its neighbourhood in the org chart, its inbox and its work, plus the action
// protocol it must answer with.

import type { Agent, Message, Run, Task } from "../../shared/types.ts";
import * as store from "./store.ts";
import { BOARD } from "./store.ts";
import { config } from "./config.ts";

const name = (id: string) => (id === BOARD ? "Board (the human operators)" : store.findAgent(id)?.name ?? "(former agent)");
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function describe(a: Agent): string {
  const p = a.personality ? ` — ${short(a.personality.replace(/\s+/g, " "), 160)}` : "";
  return `- ${a.name} (${a.role || "no title"})${p}`;
}

function taskBlock(t: Task, withComments: number): string {
  const lines = [
    `### ${t.key} · ${t.title}`,
    `status: ${t.status} · priority: ${t.priority} · assignee: ${t.assigneeId ? name(t.assigneeId) : "nobody"} · created by: ${name(t.createdBy)}` +
      (t.parentId ? ` · parent: ${store.getTask(t.parentId).key}` : ""),
  ];
  if (t.description.trim()) lines.push(short(t.description.trim(), 3000));
  const subs = store.listTasks(t.orgId, { parentId: t.id });
  if (subs.length) lines.push("Subtasks: " + subs.map((s) => `${s.key} [${s.status}] ${s.title} (${s.assigneeId ? name(s.assigneeId) : "unassigned"})`).join("; "));
  if (withComments > 0) {
    const comments = store.listComments(t.id).slice(-withComments);
    if (comments.length) {
      lines.push("Recent comments:");
      for (const c of comments) lines.push(`  > ${c.authorId === "system" ? "system" : name(c.authorId)}: ${short(c.body, 1200)}`);
    }
  }
  return lines.join("\n");
}

export interface PromptInput {
  agent: Agent;
  run: Run;
  unread: Message[];
  workspace: string;
  sharedDir: string;
}

export function buildPrompt({ agent, run, unread, workspace, sharedDir }: PromptInput): string {
  const org = store.getOrg(agent.orgId);
  const contacts = store.contactsOf(agent);
  const manager = agent.reportsTo ? store.findAgent(agent.reportsTo) : null;
  const peers = contacts.peers.map((id) => store.findAgent(id)).filter(Boolean) as Agent[];
  const reports = contacts.reports.map((id) => store.findAgent(id)).filter(Boolean) as Agent[];
  const subtree = store.subtreeOf(agent.id);
  const indirect = subtree.filter((a) => !contacts.reports.includes(a.id));

  const all = store.listTasks(agent.orgId);
  const mine = all.filter((t) => t.assigneeId === agent.id && !["done", "cancelled"].includes(t.status));
  const delegated = all.filter((t) => t.createdBy === agent.id && t.assigneeId !== agent.id && !["cancelled"].includes(t.status)).slice(0, 20);
  const teamIds = new Set(subtree.map((a) => a.id));
  const team = all.filter((t) => t.assigneeId && teamIds.has(t.assigneeId) && t.createdBy !== agent.id && !["done", "cancelled"].includes(t.status)).slice(0, 20);
  const unassigned = all.filter((t) => !t.assigneeId && !["done", "cancelled"].includes(t.status)).slice(0, 10);

  const s: string[] = [];
  s.push(`You are ${agent.name}, ${agent.role || "a team member"} at "${org.name}". You are an autonomous AI agent working inside OrchestrAI, an organisation made of AI agents supervised by a human board. This is one heartbeat: you were woken up, you do focused useful work, you report back, then you sleep until the next event.`);

  s.push(`# Your identity\nName: ${agent.name}\nRole: ${agent.role || "(none)"}\nPersonality (stay in character in everything you write):\n${agent.personality || "(none specified: be professional and concise)"}`);
  if (agent.instructions.trim()) s.push(`# Standing instructions from your manager\n${agent.instructions.trim()}`);

  s.push(`# Organisation\nMission: ${org.mission || "(none)"}\nWrite every message, comment and task in the language of the mission above.`);

  const chart = [
    `Your manager: ${manager ? describe(manager).slice(2) : "the Board (human operators). You are a top-level agent."}`,
    `Your peers (same manager):\n${peers.length ? peers.map(describe).join("\n") : "- none"}`,
    `Your direct reports:\n${reports.length ? reports.map(describe).join("\n") : "- none"}`,
  ];
  if (indirect.length) chart.push(`Further down your team (reach them through your direct reports):\n${indirect.map(describe).join("\n")}`);
  s.push(`# Your place in the org chart\n${chart.join("\n")}\n\nYou can ONLY message your manager${manager ? "" : " (the Board, use to: \"board\")"}, your peers and your direct reports. Messages to anyone else are rejected: escalate through your manager or delegate through your reports.`);

  s.push(`# Why you were woken\nTrigger: ${run.trigger}\n${run.reason || "(no reason given)"}`);

  if (unread.length) {
    s.push(`# Inbox — new messages (answer what needs an answer)\n${unread.map((m) => `[${m.createdAt}] ${name(m.fromId)}: ${m.body}`).join("\n\n")}`);
  } else {
    s.push("# Inbox\nNo new messages.");
  }

  const history: string[] = [];
  for (const id of [contacts.manager, ...contacts.peers, ...contacts.reports]) {
    if (!id) continue;
    const conv = store.conversation(agent.orgId, agent.id, id, 6).filter((m) => !unread.some((u) => u.id === m.id));
    if (conv.length) history.push(`With ${name(id)}:\n${conv.map((m) => `  ${m.fromId === agent.id ? "you" : name(m.fromId)}: ${short(m.body, 600)}`).join("\n")}`);
  }
  if (history.length) s.push(`# Recent conversations (context, already read)\n${history.join("\n")}`);

  s.push(`# Your open tasks\n${mine.length ? mine.map((t) => taskBlock(t, 6)).join("\n\n") : "None assigned to you."}`);
  if (delegated.length) s.push(`# Tasks you created for others (follow up / review)\n${delegated.map((t) => taskBlock(t, 3)).join("\n\n")}`);
  if (team.length) s.push(`# Other open work in your team\n${team.map((t) => `- ${t.key} [${t.status}] ${t.title} → ${name(t.assigneeId!)}`).join("\n")}`);
  if (unassigned.length) s.push(`# Unassigned open tasks in the org\n${unassigned.map((t) => `- ${t.key} [${t.status}/${t.priority}] ${t.title}`).join("\n")}`);

  const prev = store.listRuns(agent.orgId, { agentId: agent.id, limit: 4 }).filter((r) => r.id !== run.id && r.status !== "queued");
  const rejected = prev.flatMap((r) => r.actions.filter((x) => !x.ok).map((x) => `- ${x.type}: ${x.detail}`)).slice(0, 8);
  if (prev.length) {
    s.push(`# Your previous heartbeats\n${prev.map((r) => `- ${r.createdAt} [${r.status}] ${r.summary ?? r.error ?? ""}`).join("\n")}` +
      (rejected.length ? `\nActions of yours that were REJECTED recently (do not repeat them as-is):\n${rejected.join("\n")}` : ""));
  }

  s.push(`# Your workspace
Your private working directory (current directory): ${workspace}
Shared directory for the whole organisation (put deliverables here so colleagues can read them): ${sharedDir}
NOTES.md in your working directory is your long-term memory between heartbeats: read it first, keep it short and up to date before you finish.
You may read/write files and run commands to do the actual work.${config.network ? "" : " You have no network access."}`);

  s.push(`# How you work
1. Read NOTES.md. Decide what matters most now: answer your inbox, then make real progress on your highest-priority open task.
2. Do the work for real (write the document/code/analysis into files) instead of only talking about it. Reference produced files by path in comments.
3. Keep tasks truthful: move a task to in_progress when you start it, in_review or done when finished (with a comment explaining the result and where it is), blocked when stuck (explain why, and tell your manager).
4. If you are a manager: break big work into subtasks with create_task (set parent_task), assign them to your reports or peers, and review what comes back. Do not do your reports' work yourself.
5. Be economical: one heartbeat, focused output, no chit-chat messages. Do not message someone just to say thanks or acknowledge.

# Final answer format (mandatory)
Your final answer must be ONLY a JSON object: {"summary": "...", "actions": [...]}. Every action object has ALL these keys; set unused ones to null:
type, to, task, title, body, status, priority, assignee, agent, name, role, personality, instructions, parent_task.

Action types:
- send_message: to (agent name, or "board" if your manager is the Board), body.
- comment_task: task (key like ${org.prefix}-3), body.
- update_task: task, and any of status (${["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"].join("|")}), priority (low|medium|high|urgent), assignee (agent name), title; optional body = comment explaining the change.
- create_task: title, body (description with acceptance criteria), assignee (yourself, a report, someone in your team, or a peer; null = unassigned), priority, parent_task (key or null).
- update_agent: agent (someone in your team below you), and any of name, role, personality, instructions. Only managers can reshape their team's profile.
- hire_agent: name, role, personality, instructions, body (why). ${agent.canHire ? "You are allowed to hire; the new agent will report to you" + (org.requireHireApproval ? " after the board approves." : ".") : "You are NOT allowed to hire."}
An empty actions array is fine when there is nothing to do.`);

  return s.join("\n\n");
}
