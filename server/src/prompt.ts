// What an agent is told. Two parts:
//  - instructions: stable for the whole Codex conversation (identity, rules,
//    how to use the OrchestrAI tools). Sent as developer instructions when the
//    thread starts; when they change, the agent starts a new conversation.
//  - heartbeat input: why the agent was woken, its inbox and a snapshot of its
//    situation. Sent as the user message of each turn. Details are pulled with
//    tools instead of being dumped into the prompt.

import { createHash } from "node:crypto";
import type { Agent, Message, Run, Task } from "../../shared/types.ts";
import * as store from "./store.ts";
import { BOARD } from "./store.ts";
import type { Workspace } from "./workspace.ts";

const name = (id: string) => (id === BOARD ? "the Board" : store.findAgent(id)?.name ?? "(former agent)");
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function describe(a: Agent): string {
  return `${a.name} (${a.role || "no title"})${a.personality ? ` — ${short(oneLine(a.personality), 140)}` : ""}`;
}

export function buildInstructions(agent: Agent, ws: Workspace, opts: { network: boolean }): string {
  const org = store.getOrg(agent.orgId);
  const s: string[] = [];
  s.push(
    `You are ${agent.name}, ${agent.role || "a team member"} at "${org.name}". You are an autonomous AI agent inside OrchestrAI: an organisation of AI agents, structured as an org chart and supervised by a human board. You work in heartbeats: an event wakes you up, you do focused, useful work, you report, then you sleep until the next event. This conversation carries over from one heartbeat to the next.`,
  );
  s.push(`# Identity\nName: ${agent.name}\nRole: ${agent.role || "(none)"}\nPersonality — stay in character in everything you write:\n${agent.personality.trim() || "(none specified: be professional and concise)"}`);
  if (agent.instructions.trim()) s.push(`# Standing instructions from your manager\n${agent.instructions.trim()}`);
  s.push(`# Organisation\nMission: ${org.mission.trim() || "(none)"}\nWrite every message, comment, task and document in the language of the mission above.`);
  s.push(`# Your folders
- Private working directory (your current directory): ${ws.workspace}
- Shared directory for the whole organisation, where deliverables go so colleagues can read them: ${ws.sharedDir}
- NOTES.md in your working directory is your long-term memory: read it when you wake up, keep it short and current before you finish.
You can read and write files and run commands to do the actual work.${opts.network ? "" : " You have no network access."}`);
  s.push(`# OrchestrAI tools
You act on the organisation only through these tools. They run immediately and return the result, or the reason a call was refused: read it and adapt in the same heartbeat instead of retrying blindly.
- Read: whoami, get_org_chart, list_tasks, get_task, read_messages.
- Act: send_message, comment_task, create_task, update_task, update_agent, hire_agent.
Rules enforced by the tools:
- You can only message your manager (or "board" if you report to the board), your peers (same manager) and your direct reports. Escalate through your manager, delegate through your reports.
- You can change your own tasks, those you created and those of people below you. Assign work to yourself, your team or your peers.
- Only managers reshape their team's profiles; only agents allowed to hire can hire.
Messages and comments may also reach you while you work, as "[OrchestrAI]" notes: take them into account.`);
  s.push(`# How you work
1. Read NOTES.md. Answer what needs an answer, then make real progress on your most important open task.
2. Do the work for real: write the document, code or analysis into files instead of only talking about it. Reference produced files by path in your comments.
3. Keep tasks truthful: in_progress when you start, in_review or done when finished (with a comment saying what you did and where it is), blocked when stuck (say why and tell your manager).
4. If you manage people: split big work into subtasks (create_task with parent_task) rather than asking by message, so the work is tracked; assign them to your reports or peers, then review what comes back. Do not do your reports' work yourself. You do not need to wait for them within the same heartbeat: you are woken up when delegated work moves to review or done.
5. When you finish something a colleague asked of you, close the loop: move the task to in_review or done with a comment saying what you did and where, or reply to their message if they asked by message.
6. Be economical: focused output, no chit-chat, no messages just to acknowledge or thank.
7. Finish the heartbeat with a short final message (one to three sentences, plain text, no JSON): what you did and what you are waiting for. The board reads it.`);
  return s.join("\n\n");
}

export function instructionsHash(instructions: string): string {
  return createHash("sha256").update(instructions).digest("hex").slice(0, 16);
}

function taskLine(t: Task, withAssignee = false): string {
  const subs = store.listTasks(t.orgId, { parentId: t.id });
  const done = subs.filter((s) => s.status === "done").length;
  return (
    `- ${t.key} [${t.status} · ${t.priority}] ${t.title}` +
    (withAssignee ? ` → ${t.assigneeId ? name(t.assigneeId) : "unassigned"}` : ` (from ${name(t.createdBy)})`) +
    (subs.length ? ` — subtasks ${done}/${subs.length} done` : "")
  );
}

export interface HeartbeatInput {
  agent: Agent;
  run: Run;
  unread: Message[];
  newConversation: boolean; // the model does not remember previous heartbeats
}

export function buildHeartbeat({ agent, run, unread, newConversation }: HeartbeatInput): string {
  const c = store.contactsOf(agent);
  const manager = agent.reportsTo ? store.findAgent(agent.reportsTo) : null;
  const s: string[] = [];

  s.push(`# Heartbeat — ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC\nWhy you were woken (${run.trigger}): ${run.reason || "no reason given"}`);

  if (unread.length) {
    s.push(
      `## Inbox — ${unread.length} new message(s)\n` +
        unread.map((m) => `### From ${name(m.fromId)} · ${m.createdAt.slice(0, 16).replace("T", " ")}\n${m.body}`).join("\n\n"),
    );
  } else {
    s.push("## Inbox\nNo new messages.");
  }

  const peers = c.peers.map((id) => store.findAgent(id)).filter(Boolean) as Agent[];
  const reports = c.reports.map((id) => store.findAgent(id)).filter(Boolean) as Agent[];
  const below = store.subtreeOf(agent.id).filter((a) => !c.reports.includes(a.id));
  const chart = [
    `Manager: ${manager ? describe(manager) : 'the Board (human operators) — use to: "board"'}`,
    `Peers: ${peers.length ? peers.map(describe).join("; ") : "none"}`,
    `Direct reports: ${reports.length ? reports.map(describe).join("; ") : "none"}`,
  ];
  if (below.length) chart.push(`Further down your team (reach them through your reports): ${below.map((a) => `${a.name} (${a.role || "?"})`).join(", ")}`);
  s.push(`## Your place in the org chart\n${chart.join("\n")}`);

  const all = store.listTasks(agent.orgId);
  const open = (t: Task) => t.status !== "done" && t.status !== "cancelled";
  const mine = all.filter((t) => t.assigneeId === agent.id && open(t));
  s.push(`## Your open tasks\n${mine.length ? mine.slice(0, 25).map((t) => taskLine(t)).join("\n") : "None assigned to you."}`);

  const review = all.filter((t) => t.createdBy === agent.id && t.assigneeId !== agent.id && ["in_review", "blocked"].includes(t.status));
  if (review.length) s.push(`## Delegated work waiting for you (review or unblock)\n${review.slice(0, 15).map((t) => taskLine(t, true)).join("\n")}`);

  const teamIds = new Set(store.subtreeOf(agent.id).map((a) => a.id));
  const team = all.filter((t) => t.assigneeId && teamIds.has(t.assigneeId) && open(t) && !review.includes(t));
  if (team.length) s.push(`## Your team's open work (${team.length})\n${team.slice(0, 12).map((t) => taskLine(t, true)).join("\n")}${team.length > 12 ? "\n- … (list_tasks scope=team)" : ""}`);

  const unassigned = all.filter((t) => !t.assigneeId && open(t));
  if (unassigned.length) s.push(`## Unassigned open tasks (${unassigned.length})\n${unassigned.slice(0, 6).map((t) => taskLine(t)).join("\n")}`);

  if (newConversation) {
    const prev = store.listRuns(agent.orgId, { agentId: agent.id, limit: 6 }).filter((r) => r.id !== run.id && r.status !== "queued").slice(0, 4);
    if (prev.length) {
      const refused = prev.flatMap((r) => r.actions.filter((x) => !x.ok).map((x) => `- ${x.type}: ${x.detail}`)).slice(0, 6);
      s.push(
        `## Your previous heartbeats (you do not remember them: this is a new conversation)\n${prev.map((r) => `- ${r.createdAt.slice(0, 16).replace("T", " ")} [${r.status}] ${short(oneLine(r.summary ?? r.error ?? ""), 300)}`).join("\n")}` +
          (refused.length ? `\nRefused recently:\n${refused.join("\n")}` : ""),
      );
    }
  }

  s.push("Use the OrchestrAI tools for details (get_task, read_messages, list_tasks…) and to act. Start with NOTES.md.");
  return s.join("\n\n");
}

/** Something that reaches an agent while it works (turn/steer): text for the model, and for the run log. */
export interface LiveNote {
  text: string;
  display: string;
}

const nom = (id: string) => (id === BOARD ? "le Conseil" : store.findAgent(id)?.name ?? "(ancien agent)");
const de = (id: string) => (id === BOARD ? "du Conseil" : `de ${nom(id)}`);

export const liveNote = {
  message: (m: Message): LiveNote => ({
    text: `[OrchestrAI] New message from ${name(m.fromId)}:\n${m.body}`,
    display: `Message ${de(m.fromId)} :\n${m.body}`,
  }),
  comment: (t: Task, authorId: string, body: string): LiveNote => ({
    text: `[OrchestrAI] ${name(authorId)} commented on ${t.key} « ${t.title} »:\n${body}`,
    display: `${nom(authorId)} a commenté ${t.key} :\n${body}`,
  }),
  assigned: (t: Task, actorId: string): LiveNote => ({
    text: `[OrchestrAI] ${t.key} « ${t.title} » was just assigned to you by ${name(actorId)} (priority ${t.priority}).`,
    display: `${t.key} « ${t.title} » assignée par ${nom(actorId)}.`,
  }),
  reviewed: (t: Task): LiveNote => ({
    text: `[OrchestrAI] ${t.key} « ${t.title} », which you created, moved to « ${t.status} » (assignee: ${t.assigneeId ? name(t.assigneeId) : "nobody"}).`,
    display: `${t.key} (créée par l'agent) est passée en « ${t.status} ».`,
  }),
};
