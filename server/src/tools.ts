// OrchestrAI tools: the single registry of what an agent can read and do in
// its organisation. The same definitions are exposed to Codex as app-server
// `dynamicTools` and to any MCP client on /mcp. Every call runs live during the
// heartbeat: the agent sees the result (or the reason of a refusal) at once
// and can adapt within the same turn.

import type { Agent, AppliedAction, Task, TaskStatus } from "../../shared/types.ts";
import { TASK_PRIORITIES, TASK_STATUSES } from "../../shared/types.ts";
import * as store from "./store.ts";
import { BOARD } from "./store.ts";
import { onComment, onMessage, onTaskChanged } from "./triggers.ts";
import { workspaceOf } from "./workspace.ts";

export interface ToolContext {
  agentId: string;
  runId: string | null; // null when called from outside a heartbeat (external MCP client)
}

export interface ToolResult {
  ok: boolean;
  text: string; // what the model receives
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Write tools change the organisation; they are recorded as the run's actions. */
  write: boolean;
  handler: (agent: Agent, args: Record<string, any>) => unknown | { detail: string; data: unknown };
}

class ToolError extends Error {}

const MAX_WRITES_PER_RUN = 40;
const OPEN = (t: Task) => t.status !== "done" && t.status !== "cancelled";

// ---------- helpers ----------

const label = (id: string | null) => (!id ? null : id === BOARD ? "board" : store.findAgent(id)?.name ?? "(former agent)");

function str(v: unknown, field: string, { required = false, max = 20000 } = {}): string | undefined {
  if (v === undefined || v === null || (typeof v === "string" && !v.trim())) {
    if (required) throw new ToolError(`missing field "${field}"`);
    return undefined;
  }
  if (typeof v !== "string") throw new ToolError(`field "${field}" must be a string`);
  return v.trim().slice(0, max);
}

function oneOf<T extends string>(v: unknown, field: string, values: readonly T[]): T | undefined {
  const s = str(v, field);
  if (s === undefined) return undefined;
  if (!values.includes(s as T)) throw new ToolError(`"${field}" must be one of: ${values.join(", ")}`);
  return s as T;
}

function scopeIds(agent: Agent): Set<string> {
  return new Set([agent.id, ...store.subtreeOf(agent.id).map((a) => a.id)]);
}

/** Agents this agent may hand work to: itself, anyone below it, and its peers. */
function assignableIds(agent: Agent): Set<string> {
  const ids = scopeIds(agent);
  for (const p of store.contactsOf(agent).peers) ids.add(p);
  return ids;
}

function canEditTask(agent: Agent, task: Task): boolean {
  if (task.createdBy === agent.id) return true;
  return task.assigneeId !== null && scopeIds(agent).has(task.assigneeId);
}

function canSeeTask(agent: Agent, task: Task): boolean {
  if (canEditTask(agent, task)) return true;
  if (task.assigneeId === null) return true;
  const c = store.contactsOf(agent);
  return task.assigneeId === c.manager || c.peers.includes(task.assigneeId);
}

function resolveAgent(agent: Agent, ref: string, field: string): Agent {
  const a = store.resolveAgentRef(agent.orgId, ref);
  if (!a) {
    const names = store.listAgents(agent.orgId).map((x) => x.name).join(", ");
    throw new ToolError(`${field} "${ref}" not found (agents: ${names})`);
  }
  return a;
}

function resolveTask(agent: Agent, ref: string): Task {
  const t = store.resolveTaskRef(agent.orgId, ref);
  if (!t) throw new ToolError(`task "${ref}" not found`);
  return t;
}

function brief(a: Agent) {
  return { name: a.name, role: a.role || null, status: a.status };
}

function taskSummary(t: Task) {
  const subs = store.listTasks(t.orgId, { parentId: t.id });
  return {
    key: t.key,
    title: t.title,
    status: t.status,
    priority: t.priority,
    assignee: label(t.assigneeId),
    created_by: label(t.createdBy),
    parent: t.parentId ? store.getTask(t.parentId).key : null,
    updated_at: t.updatedAt,
    ...(subs.length ? { subtasks: subs.map((s) => ({ key: s.key, status: s.status, assignee: label(s.assigneeId) })) } : {}),
  };
}

// ---------- registry ----------

const S = { type: "string" } as const;
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const TOOLS: ToolDef[] = [
  {
    name: "whoami",
    description: "Your identity, your neighbourhood in the org chart (who you can message), your team and your folders.",
    inputSchema: obj({}),
    write: false,
    handler: (agent) => {
      const org = store.getOrg(agent.orgId);
      const c = store.contactsOf(agent);
      const manager = agent.reportsTo ? store.findAgent(agent.reportsTo) : null;
      const reports = c.reports.map((id) => store.getAgent(id));
      const ws = workspaceOf(agent.orgId, agent.id);
      return {
        you: { name: agent.name, role: agent.role || null, can_hire: agent.canHire },
        organisation: { name: org.name, mission: org.mission || null, task_prefix: org.prefix },
        manager: manager ? brief(manager) : "board",
        peers: c.peers.map((id) => brief(store.getAgent(id))),
        direct_reports: reports.map(brief),
        team_below: store.subtreeOf(agent.id).filter((a) => !c.reports.includes(a.id)).map((a) => ({ ...brief(a), reports_to: label(a.reportsTo) })),
        can_message: [manager ? manager.name : "board", ...c.peers.map(label), ...reports.map((r) => r.name)],
        folders: { private: ws.workspace, shared: ws.sharedDir },
      };
    },
  },
  {
    name: "get_org_chart",
    description: "The whole organisation: every agent with its role, manager and current status. Use it to know who does what; you can still only message your manager, peers and direct reports.",
    inputSchema: obj({}),
    write: false,
    handler: (agent) => ({
      agents: store.listAgents(agent.orgId).map((a) => ({ ...brief(a), reports_to: label(a.reportsTo) ?? "board" })),
    }),
  },
  {
    name: "list_tasks",
    description:
      "List tasks. scope: mine (assigned to you, default), delegated (created by you for others), team (assigned to people below you), unassigned, visible (everything you may see). Closed tasks (done/cancelled) are hidden unless include_closed or an explicit status filter.",
    inputSchema: obj({
      scope: { type: "string", enum: ["mine", "delegated", "team", "unassigned", "visible"] },
      status: { type: "array", items: { type: "string", enum: [...TASK_STATUSES] } },
      include_closed: { type: "boolean" },
      query: { ...S, description: "Case-insensitive text to find in key, title or description." },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    }),
    write: false,
    handler: (agent, a) => {
      const scope = oneOf(a.scope, "scope", ["mine", "delegated", "team", "unassigned", "visible"] as const) ?? "mine";
      const statuses = Array.isArray(a.status) ? (a.status as string[]).filter((s) => TASK_STATUSES.includes(s as TaskStatus)) : [];
      const q = str(a.query, "query")?.toLowerCase();
      const team = scopeIds(agent);
      team.delete(agent.id);
      let tasks = store.listTasks(agent.orgId).filter((t) => {
        switch (scope) {
          case "mine": return t.assigneeId === agent.id;
          case "delegated": return t.createdBy === agent.id && t.assigneeId !== agent.id;
          case "team": return t.assigneeId !== null && team.has(t.assigneeId);
          case "unassigned": return t.assigneeId === null;
          case "visible": return canSeeTask(agent, t);
        }
      });
      if (statuses.length) tasks = tasks.filter((t) => statuses.includes(t.status));
      else if (!a.include_closed) tasks = tasks.filter(OPEN);
      if (q) tasks = tasks.filter((t) => `${t.key} ${t.title} ${t.description}`.toLowerCase().includes(q));
      const limit = Math.min(100, Math.max(1, Number(a.limit) || 30));
      return { scope, total: tasks.length, tasks: tasks.slice(0, limit).map(taskSummary) };
    },
  },
  {
    name: "get_task",
    description: "Everything about one task: description, all comments, subtasks and parent.",
    inputSchema: obj({ task: { ...S, description: "Task key, e.g. ACME-12" } }, ["task"]),
    write: false,
    handler: (agent, a) => {
      const t = resolveTask(agent, str(a.task, "task", { required: true })!);
      if (!canSeeTask(agent, t)) throw new ToolError(`${t.key} is outside your scope`);
      return {
        ...taskSummary(t),
        description: t.description,
        can_edit: canEditTask(agent, t),
        comments: store.listComments(t.id).slice(-50).map((c) => ({ author: c.authorId === "system" ? "system" : label(c.authorId), at: c.createdAt, body: c.body })),
      };
    },
  },
  {
    name: "read_messages",
    description: "Your conversation with one of your contacts (manager, peer, direct report, or \"board\" if you report to the board), oldest first.",
    inputSchema: obj({ with: { ...S, description: "Agent name, or \"board\"" }, limit: { type: "integer", minimum: 1, maximum: 100 } }, ["with"]),
    write: false,
    handler: (agent, a) => {
      const ref = str(a.with, "with", { required: true })!;
      const other = /^(board|le board|conseil)$/i.test(ref) ? BOARD : resolveAgent(agent, ref, "with").id;
      if (!store.canTalk(agent, other)) throw new ToolError(`${label(other)} is not one of your contacts`);
      const limit = Math.min(100, Math.max(1, Number(a.limit) || 20));
      return {
        with: label(other),
        messages: store.conversation(agent.orgId, agent.id, other, limit).map((m) => ({ from: m.fromId === agent.id ? "you" : label(m.fromId), at: m.createdAt, body: m.body })),
      };
    },
  },
  {
    name: "send_message",
    description:
      "Send a message to your manager (\"board\" if you report to the board), a peer or a direct report. It is delivered at once: if they are working it reaches them live, otherwise it wakes them up. Do not send acknowledgements or thanks.",
    inputSchema: obj({ to: { ...S, description: "Agent name, or \"board\"" }, body: S }, ["to", "body"]),
    write: true,
    handler: (agent, a) => {
      const raw = str(a.to, "to", { required: true })!;
      const target = /^(board|le board|conseil)$/i.test(raw) ? BOARD : resolveAgent(agent, raw, "to").id;
      if (target === agent.id) throw new ToolError("you cannot message yourself");
      if (!store.canTalk(agent, target))
        throw new ToolError(`${label(target)} is not one of your contacts (manager, peers, direct reports): escalate through your manager or delegate through your reports`);
      const m = store.sendMessage(agent.orgId, agent.id, target, str(a.body, "body", { required: true, max: 8000 })!);
      onMessage(m);
      return { detail: `message envoyé ${target === BOARD ? "au board" : `à ${label(target)}`}`, data: { sent: true, to: label(target) } };
    },
  },
  {
    name: "comment_task",
    description: "Add a comment to a task you can see. Wakes (or reaches live) the assignee.",
    inputSchema: obj({ task: S, body: S }, ["task", "body"]),
    write: true,
    handler: (agent, a) => {
      const t = resolveTask(agent, str(a.task, "task", { required: true })!);
      if (!canSeeTask(agent, t)) throw new ToolError(`${t.key} is outside your scope`);
      const c = store.addComment(t.id, agent.id, str(a.body, "body", { required: true })!);
      onComment(t, c);
      return { detail: `commentaire sur ${t.key}`, data: { commented: t.key } };
    },
  },
  {
    name: "create_task",
    description:
      "Create a task (or a subtask with parent_task). assignee: yourself, someone below you, or a peer; omit for unassigned. Put acceptance criteria in the description. Returns the new task key.",
    inputSchema: obj(
      {
        title: S,
        description: S,
        assignee: { ...S, description: "Agent name" },
        priority: { type: "string", enum: [...TASK_PRIORITIES] },
        parent_task: { ...S, description: "Parent task key" },
        status: { type: "string", enum: ["backlog", "todo", "in_progress"] },
      },
      ["title"],
    ),
    write: true,
    handler: (agent, a) => {
      let assigneeId: string | null = null;
      const who = str(a.assignee, "assignee");
      if (who) {
        const target = resolveAgent(agent, who, "assignee");
        if (!assignableIds(agent).has(target.id)) throw new ToolError(`you cannot assign work to ${target.name} (only yourself, your team or your peers)`);
        assigneeId = target.id;
      }
      let parentId: string | null = null;
      const parentRef = str(a.parent_task, "parent_task");
      if (parentRef) {
        const p = resolveTask(agent, parentRef);
        if (!canSeeTask(agent, p)) throw new ToolError(`${p.key} is outside your scope`);
        parentId = p.id;
      }
      const t = store.createTask(
        agent.orgId,
        {
          title: str(a.title, "title", { required: true, max: 200 })!,
          description: str(a.description, "description") ?? "",
          priority: oneOf(a.priority, "priority", TASK_PRIORITIES) ?? "medium",
          status: oneOf(a.status, "status", ["backlog", "todo", "in_progress"] as const),
          assigneeId,
          parentId,
        },
        agent.id,
      );
      onTaskChanged(null, t, agent.id);
      return { detail: `${t.key} créée${assigneeId ? ` et assignée à ${label(assigneeId)}` : ""}`, data: { created: taskSummary(t) } };
    },
  },
  {
    name: "update_task",
    description:
      "Change a task you own, created, or that belongs to your team: status, priority, assignee, title, description. Optional comment explains the change. Moving delegated work to in_review/done/blocked notifies its creator.",
    inputSchema: obj(
      {
        task: S,
        status: { type: "string", enum: [...TASK_STATUSES] },
        priority: { type: "string", enum: [...TASK_PRIORITIES] },
        assignee: { ...S, description: "Agent name" },
        title: S,
        description: S,
        comment: S,
      },
      ["task"],
    ),
    write: true,
    handler: (agent, a) => {
      const t = resolveTask(agent, str(a.task, "task", { required: true })!);
      if (!canEditTask(agent, t)) throw new ToolError(`you can only change your tasks, your team's or those you created (${t.key}); comment instead`);
      const patch: Record<string, unknown> = {};
      const status = oneOf(a.status, "status", TASK_STATUSES);
      const priority = oneOf(a.priority, "priority", TASK_PRIORITIES);
      if (status) patch.status = status;
      if (priority) patch.priority = priority;
      const title = str(a.title, "title", { max: 200 });
      if (title) patch.title = title;
      const description = str(a.description, "description");
      if (description !== undefined) patch.description = description;
      const who = str(a.assignee, "assignee");
      if (who) {
        const target = resolveAgent(agent, who, "assignee");
        if (!assignableIds(agent).has(target.id)) throw new ToolError(`you cannot assign work to ${target.name}`);
        patch.assigneeId = target.id;
      }
      const comment = str(a.comment, "comment");
      if (!Object.keys(patch).length && !comment) throw new ToolError("nothing to change");
      const after = Object.keys(patch).length ? store.updateTask(t.id, patch, agent.id) : t;
      if (comment) store.addComment(t.id, agent.id, comment);
      onTaskChanged(t, after, agent.id);
      return { detail: `${t.key} mise à jour${status && status !== t.status ? ` (${t.status} → ${status})` : ""}`, data: { updated: taskSummary(after) } };
    },
  },
  {
    name: "update_agent",
    description: "Reshape the profile of someone below you in the org chart: name, role, personality, standing instructions.",
    inputSchema: obj({ agent: S, name: S, role: S, personality: S, instructions: S }, ["agent"]),
    write: true,
    handler: (agent, a) => {
      const target = resolveAgent(agent, str(a.agent, "agent", { required: true })!, "agent");
      if (!store.subtreeOf(agent.id).some((s) => s.id === target.id))
        throw new ToolError(`${target.name} is not in your team: only their managers can change their profile`);
      const patch: Record<string, string> = {};
      for (const k of ["name", "role", "personality", "instructions"] as const) {
        const v = str(a[k], k);
        if (v) patch[k] = v;
      }
      if (!Object.keys(patch).length) throw new ToolError("no profile field given (name, role, personality, instructions)");
      try {
        store.updateAgent(target.id, patch, agent.id);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      return { detail: `profil de ${target.name} mis à jour (${Object.keys(patch).join(", ")})`, data: { updated: target.name, fields: Object.keys(patch) } };
    },
  },
  {
    name: "hire_agent",
    description: "Hire a new agent who will report to you (if you are allowed to hire). Depending on the organisation, the board may have to approve first.",
    inputSchema: obj({ name: S, role: S, personality: S, instructions: S, reason: S }, ["name", "role", "reason"]),
    write: true,
    handler: (agent, a) => {
      if (!agent.canHire) throw new ToolError("you are not allowed to hire");
      const payload = {
        name: str(a.name, "name", { required: true, max: 60 })!,
        role: str(a.role, "role", { required: true, max: 120 })!,
        personality: str(a.personality, "personality") ?? "",
        instructions: str(a.instructions, "instructions") ?? "",
        reportsTo: agent.id,
      };
      if (store.resolveAgentRef(agent.orgId, payload.name)) throw new ToolError(`an agent is already called "${payload.name}"`);
      const org = store.getOrg(agent.orgId);
      if (org.requireHireApproval) {
        store.createApproval(agent.orgId, agent.id, { type: "hire", payload, reason: str(a.reason, "reason") ?? "" });
        return { detail: `demande de recrutement de ${payload.name} envoyée au board`, data: { status: "pending_board_approval", name: payload.name } };
      }
      store.createAgent(agent.orgId, payload, agent.id);
      return { detail: `${payload.name} recruté(e)`, data: { status: "hired", name: payload.name } };
    },
  },
];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function toolNames(): string[] {
  return TOOLS.map((t) => t.name);
}

/** Tool specs, in the shape shared by app-server dynamicTools and MCP tools/list. */
export function toolSpecs(): { name: string; description: string; inputSchema: Record<string, unknown> }[] {
  return TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
}

export function isWriteTool(name: string): boolean {
  return !!BY_NAME.get(name)?.write;
}

const writesPerRun = new Map<string, number>();

/** Call a tool as an agent. Never throws: refusals are returned to the model so it can adapt. */
export function callTool(ctx: ToolContext, name: string, rawArgs: unknown): ToolResult {
  const def = BY_NAME.get(name);
  const record = (ok: boolean, detail: string) => {
    if (ctx.runId) {
      const action: AppliedAction = { type: name, ok, detail };
      store.appendRunAction(ctx.runId, action);
    }
  };
  if (!def) return { ok: false, text: `Unknown tool "${name}". Available: ${toolNames().join(", ")}` };
  const agent = store.findAgent(ctx.agentId);
  if (!agent) return { ok: false, text: "Your agent no longer exists." };
  const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {};

  if (def.write && ctx.runId) {
    const n = (writesPerRun.get(ctx.runId) ?? 0) + 1;
    writesPerRun.set(ctx.runId, n);
    if (n > MAX_WRITES_PER_RUN) {
      const msg = `refused: more than ${MAX_WRITES_PER_RUN} changes in one heartbeat. Finish now and continue next time.`;
      record(false, msg);
      return { ok: false, text: msg };
    }
  }

  try {
    const out = def.handler(agent, args);
    if (def.write) {
      const { detail, data } = out as { detail: string; data: unknown };
      record(true, detail);
      return { ok: true, text: JSON.stringify({ ok: true, ...(data as object) }) };
    }
    return { ok: true, text: JSON.stringify(out) };
  } catch (e) {
    const msg = e instanceof ToolError || e instanceof store.HttpError ? e.message : `internal error: ${(e as Error).message}`;
    if (!(e instanceof ToolError) && !(e instanceof store.HttpError)) console.error(`[tools] ${name} failed`, e);
    if (def.write) record(false, msg);
    return { ok: false, text: JSON.stringify({ ok: false, error: msg }) };
  }
}

export function forgetRun(runId: string): void {
  writesPerRun.delete(runId);
}

/** One-line rendering of a tool call for the run log. */
export function describeCall(name: string, args: unknown, res: ToolResult): string {
  const a = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  const shown = Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${typeof v === "string" ? JSON.stringify(v.length > 80 ? v.slice(0, 77) + "…" : v) : JSON.stringify(v)}`)
    .join(" ");
  let outcome: string;
  if (!res.ok) {
    try {
      outcome = `✗ ${JSON.parse(res.text).error}`;
    } catch {
      outcome = `✗ ${res.text}`;
    }
  } else if (isWriteTool(name)) {
    outcome = "✓";
  } else {
    outcome = `✓ ${res.text.length > 160 ? `${(res.text.length / 1000).toFixed(1)} k caractères` : res.text}`;
  }
  return `${name}${shown ? ` ${shown}` : ""}\n${outcome}`;
}
