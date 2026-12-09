import { randomBytes, randomUUID } from "node:crypto";
import { db, tx } from "./db.ts";
import { publish } from "./bus.ts";
import { config } from "./config.ts";
import { TASK_STATUSES } from "../../shared/types.ts";
import type {
  Activity,
  Agent,
  AppliedAction,
  Approval,
  ApprovalMode,
  Conversation,
  Message,
  Org,
  OrgStats,
  ParticipantId,
  Run,
  RunDetail,
  RunEvent,
  RunEventKind,
  SessionMode,
  Task,
  TaskComment,
  TaskDetail,
  TaskStatus,
} from "../../shared/types.ts";

type Row = Record<string, any>;

export const BOARD = "board";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const now = () => new Date().toISOString();
export const newId = () => randomUUID();
const newToken = () => `oai_${randomBytes(24).toString("base64url")}`;

// ---------- mappers ----------

const toOrg = (r: Row): Org => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  mission: r.mission,
  paused: !!r.paused,
  requireHireApproval: !!r.require_hire_approval,
  maxRunsPerAgentPerHour: r.max_runs_per_agent_per_hour,
  networkAccess: !!r.network_access,
  approvalMode: r.approval_mode === "board" ? "board" : "autonomous",
  createdAt: r.created_at,
});

const toAgent = (r: Row): Agent => ({
  id: r.id,
  orgId: r.org_id,
  name: r.name,
  role: r.role,
  personality: r.personality,
  instructions: r.instructions,
  reportsTo: r.reports_to ?? null,
  model: r.model ?? null,
  reasoningEffort: r.reasoning_effort ?? null,
  heartbeatMinutes: r.heartbeat_minutes,
  canHire: !!r.can_hire,
  avatar: r.avatar,
  color: r.color,
  status: r.status,
  sessionMode: r.session_mode === "fresh" ? "fresh" : "persistent",
  session: r.thread_id
    ? {
        threadId: r.thread_id,
        contextTokens: r.context_tokens ?? null,
        contextWindow: r.context_window ?? null,
        turns: r.thread_turns ?? 0,
        startedAt: r.thread_started_at ?? r.updated_at,
      }
    : null,
  lastRunAt: r.last_run_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toTask = (r: Row): Task => ({
  id: r.id,
  orgId: r.org_id,
  key: r.key,
  title: r.title,
  description: r.description,
  status: r.status,
  priority: r.priority,
  assigneeId: r.assignee_id ?? null,
  createdBy: r.created_by,
  parentId: r.parent_id ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  ...(r.comment_count !== undefined ? { commentCount: r.comment_count } : {}),
});

const toComment = (r: Row): TaskComment => ({
  id: r.id,
  taskId: r.task_id,
  authorId: r.author_id,
  body: r.body,
  createdAt: r.created_at,
});

const toMessage = (r: Row): Message => ({
  id: r.id,
  orgId: r.org_id,
  fromId: r.from_id,
  toId: r.to_id,
  body: r.body,
  readAt: r.read_at ?? null,
  createdAt: r.created_at,
});

const toRun = (r: Row): Run => ({
  id: r.id,
  orgId: r.org_id,
  agentId: r.agent_id,
  trigger: r.trigger,
  reason: r.reason,
  status: r.status,
  summary: r.summary ?? null,
  error: r.error ?? null,
  actions: JSON.parse(r.actions || "[]"),
  usage: r.usage ? JSON.parse(r.usage) : null,
  threadId: r.thread_id ?? null,
  steers: r.steers ?? 0,
  startedAt: r.started_at ?? null,
  finishedAt: r.finished_at ?? null,
  createdAt: r.created_at,
});

const toRunEvent = (r: Row): RunEvent => ({
  id: r.id,
  runId: r.run_id,
  seq: r.seq,
  kind: r.kind,
  text: r.text,
  createdAt: r.created_at,
});

const toActivity = (r: Row): Activity => ({
  id: r.id,
  orgId: r.org_id,
  actorId: r.actor_id,
  action: r.action,
  entityType: r.entity_type,
  entityId: r.entity_id,
  details: r.details,
  createdAt: r.created_at,
});

const toApproval = (r: Row): Approval =>
  ({
    id: r.id,
    orgId: r.org_id,
    type: r.type,
    requestedBy: r.requested_by,
    runId: r.run_id ?? null,
    payload: JSON.parse(r.payload),
    reason: r.reason,
    status: r.status,
    createdAt: r.created_at,
    decidedAt: r.decided_at ?? null,
  }) as Approval;

const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const all = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);

// ---------- activity ----------

export function logActivity(
  orgId: string,
  actorId: string,
  action: string,
  entityType: Activity["entityType"],
  entityId: string,
  details = "",
): void {
  const res = run(
    "INSERT INTO activity (org_id, actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?,?)",
    orgId, actorId, action, entityType, entityId, details, now(),
  );
  const a = one("SELECT * FROM activity WHERE id = ?", res.lastInsertRowid);
  if (a) publish("activity.created", orgId, toActivity(a));
}

export function listActivity(orgId: string, limit = 100): Activity[] {
  return all("SELECT * FROM activity WHERE org_id = ? ORDER BY id DESC LIMIT ?", orgId, limit).map(toActivity);
}

// ---------- orgs ----------

export function listOrgs(): Org[] {
  return all("SELECT * FROM orgs ORDER BY created_at").map(toOrg);
}

export function getOrg(id: string): Org {
  const r = one("SELECT * FROM orgs WHERE id = ?", id);
  if (!r) throw new HttpError(404, "organisation introuvable");
  return toOrg(r);
}

function derivePrefix(name: string): string {
  const letters = name.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase();
  return (letters.slice(0, 4) || "ORG").padEnd(3, "X");
}

export function createOrg(input: { name: string; mission?: string; prefix?: string }): Org {
  const name = input.name?.trim();
  if (!name) throw new HttpError(400, "le nom est requis");
  const prefix = (input.prefix?.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || derivePrefix(name)).slice(0, 8);
  const id = newId();
  run(
    "INSERT INTO orgs (id, name, prefix, mission, network_access, created_at) VALUES (?,?,?,?,?,?)",
    id, name, prefix, input.mission ?? "", config.network ? 1 : 0, now(),
  );
  const org = getOrg(id);
  logActivity(id, BOARD, "org.created", "org", id, name);
  publish("org.updated", id, org);
  return org;
}

export function updateOrg(id: string, patch: Partial<Org>): Org {
  getOrg(id);
  const map: Record<string, [string, (v: any) => any]> = {
    name: ["name", (v) => String(v).trim()],
    mission: ["mission", String],
    paused: ["paused", (v) => (v ? 1 : 0)],
    requireHireApproval: ["require_hire_approval", (v) => (v ? 1 : 0)],
    maxRunsPerAgentPerHour: ["max_runs_per_agent_per_hour", (v) => Math.max(1, Math.floor(Number(v) || 1))],
    networkAccess: ["network_access", (v) => (v ? 1 : 0)],
    approvalMode: ["approval_mode", (v: ApprovalMode) => (v === "board" ? "board" : "autonomous")],
  };
  for (const [k, v] of Object.entries(patch)) {
    const m = map[k];
    if (m && v !== undefined) run(`UPDATE orgs SET ${m[0]} = ? WHERE id = ?`, m[1](v), id);
  }
  const org = getOrg(id);
  logActivity(id, BOARD, "org.updated", "org", id, Object.keys(patch).join(", "));
  publish("org.updated", id, org);
  return org;
}

export function deleteOrg(id: string): void {
  getOrg(id);
  run("DELETE FROM orgs WHERE id = ?", id);
}

// ---------- agents ----------

export function listAgents(orgId: string): Agent[] {
  return all("SELECT * FROM agents WHERE org_id = ? ORDER BY created_at", orgId).map(toAgent);
}

export function getAgent(id: string): Agent {
  const r = one("SELECT * FROM agents WHERE id = ?", id);
  if (!r) throw new HttpError(404, "agent introuvable");
  return toAgent(r);
}

export function findAgent(id: string): Agent | null {
  const r = one("SELECT * FROM agents WHERE id = ?", id);
  return r ? toAgent(r) : null;
}

/** Resolve an agent reference written by a human or an LLM: id, exact name, or case-insensitive name. */
export function resolveAgentRef(orgId: string, ref: string | null | undefined): Agent | null {
  if (!ref) return null;
  const s = ref.trim().replace(/^@/, "");
  const byId = one("SELECT * FROM agents WHERE id = ? AND org_id = ?", s, orgId);
  if (byId) return toAgent(byId);
  const byName = all("SELECT * FROM agents WHERE org_id = ? AND lower(name) = lower(?)", orgId, s);
  return byName.length === 1 ? toAgent(byName[0]) : null;
}

/** All descendants of an agent in the org chart (not including the agent). */
export function subtreeOf(agentId: string): Agent[] {
  return all(
    `WITH RECURSIVE sub(id) AS (
       SELECT id FROM agents WHERE reports_to = ?
       UNION SELECT a.id FROM agents a JOIN sub ON a.reports_to = sub.id)
     SELECT agents.* FROM agents JOIN sub ON agents.id = sub.id`,
    agentId,
  ).map(toAgent);
}

export interface Contacts {
  manager: ParticipantId | null;
  peers: string[];
  reports: string[];
}

/** Who an agent may talk to: its manager (or the board for top-level agents), peers sharing its manager, and its direct reports. */
export function contactsOf(agent: Agent): Contacts {
  const peers = (
    agent.reportsTo
      ? all("SELECT id FROM agents WHERE reports_to = ? AND id != ?", agent.reportsTo, agent.id)
      : all("SELECT id FROM agents WHERE org_id = ? AND reports_to IS NULL AND id != ?", agent.orgId, agent.id)
  ).map((r) => r.id as string);
  const reports = all("SELECT id FROM agents WHERE reports_to = ?", agent.id).map((r) => r.id as string);
  return { manager: agent.reportsTo ?? BOARD, peers, reports };
}

export function canTalk(from: Agent, toId: ParticipantId): boolean {
  const c = contactsOf(from);
  return c.manager === toId || c.peers.includes(toId) || c.reports.includes(toId);
}

const AGENT_FIELDS: Record<string, [string, (v: any) => any]> = {
  name: ["name", (v) => String(v).trim().slice(0, 60)],
  role: ["role", (v) => String(v).trim().slice(0, 120)],
  personality: ["personality", (v) => String(v).slice(0, 4000)],
  instructions: ["instructions", (v) => String(v).slice(0, 8000)],
  reportsTo: ["reports_to", (v) => v || null],
  model: ["model", (v) => (v ? String(v).trim() : null)],
  reasoningEffort: ["reasoning_effort", (v) => (v ? String(v) : null)],
  heartbeatMinutes: ["heartbeat_minutes", (v) => Math.max(0, Math.floor(Number(v) || 0))],
  canHire: ["can_hire", (v) => (v ? 1 : 0)],
  avatar: ["avatar", (v) => String(v).slice(0, 16) || "🤖"],
  color: ["color", (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v)) ? String(v) : "#6366f1")],
  sessionMode: ["session_mode", (v: SessionMode) => (v === "fresh" ? "fresh" : "persistent")],
};

function validateAgentPatch(orgId: string, agentId: string | null, patch: Record<string, any>): void {
  if ("name" in patch) {
    const name = String(patch.name ?? "").trim();
    if (!name) throw new HttpError(400, "le nom est requis");
    const dup = one("SELECT id FROM agents WHERE org_id = ? AND lower(name) = lower(?) AND id != ?", orgId, name, agentId ?? "");
    if (dup) throw new HttpError(409, `un agent s'appelle déjà « ${name} »`);
  }
  if (patch.reasoningEffort && !/^[a-z_-]{2,20}$/.test(String(patch.reasoningEffort))) throw new HttpError(400, "reasoningEffort invalide");
  if (patch.reportsTo) {
    const mgr = findAgent(patch.reportsTo);
    if (!mgr || mgr.orgId !== orgId) throw new HttpError(400, "manager introuvable dans cette organisation");
    if (agentId && (patch.reportsTo === agentId || subtreeOf(agentId).some((a) => a.id === patch.reportsTo)))
      throw new HttpError(400, "ce rattachement créerait un cycle dans l'organigramme");
  }
}

const PALETTE = ["#6366f1", "#ec4899", "#f59e0b", "#10b981", "#06b6d4", "#8b5cf6", "#ef4444", "#84cc16"];

export function createAgent(orgId: string, input: Record<string, any>, actorId: string = BOARD): Agent {
  getOrg(orgId);
  validateAgentPatch(orgId, null, { name: input.name, ...input });
  const id = newId();
  const t = now();
  const count = (one("SELECT count(*) AS n FROM agents WHERE org_id = ?", orgId)?.n as number) ?? 0;
  run(
    "INSERT INTO agents (id, org_id, name, color, mcp_token, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    id, orgId, String(input.name).trim(), PALETTE[count % PALETTE.length], newToken(), t, t,
  );
  for (const [k, v] of Object.entries(input)) {
    const m = AGENT_FIELDS[k];
    if (m && v !== undefined && k !== "name") run(`UPDATE agents SET ${m[0]} = ? WHERE id = ?`, m[1](v), id);
  }
  const agent = getAgent(id);
  logActivity(orgId, actorId, "agent.created", "agent", id, `${agent.name} (${agent.role || "sans rôle"})`);
  publish("agent.updated", orgId, agent);
  return agent;
}

export function updateAgent(id: string, patch: Record<string, any>, actorId: string = BOARD): Agent {
  const before = getAgent(id);
  validateAgentPatch(before.orgId, id, patch);
  const changed: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const m = AGENT_FIELDS[k];
    if (!m || v === undefined) continue;
    run(`UPDATE agents SET ${m[0]} = ? WHERE id = ?`, m[1](v), id);
    changed.push(k);
  }
  if (!changed.length) return before;
  run("UPDATE agents SET updated_at = ? WHERE id = ?", now(), id);
  const agent = getAgent(id);
  const rename = before.name !== agent.name ? ` (« ${before.name} » → « ${agent.name} »)` : "";
  logActivity(agent.orgId, actorId, "agent.profile_updated", "agent", id, changed.join(", ") + rename);
  publish("agent.updated", agent.orgId, agent);
  return agent;
}

export function setAgentStatus(id: string, status: Agent["status"], extra: { lastRunAt?: string } = {}): void {
  const a = findAgent(id);
  if (!a) return;
  run("UPDATE agents SET status = ?, last_run_at = coalesce(?, last_run_at) WHERE id = ?", status, extra.lastRunAt ?? null, id);
  publish("agent.updated", a.orgId, getAgent(id));
}

// ---------- agent sessions (Codex threads) & MCP access ----------

export function agentThread(id: string): { threadId: string; hash: string | null } | null {
  const r = one("SELECT thread_id, thread_hash FROM agents WHERE id = ?", id);
  return r?.thread_id ? { threadId: r.thread_id, hash: r.thread_hash ?? null } : null;
}

export function setAgentThread(id: string, threadId: string, hash: string): void {
  run(
    "UPDATE agents SET thread_id = ?, thread_hash = ?, thread_turns = 0, thread_started_at = ?, context_tokens = NULL, context_window = NULL WHERE id = ?",
    threadId, hash, now(), id,
  );
  publishAgent(id);
}

export function recordAgentTurn(id: string, context: { tokens: number | null; window: number | null }): void {
  run(
    "UPDATE agents SET thread_turns = thread_turns + 1, context_tokens = coalesce(?, context_tokens), context_window = coalesce(?, context_window) WHERE id = ?",
    context.tokens, context.window, id,
  );
  publishAgent(id);
}

export function clearAgentThread(id: string): void {
  run("UPDATE agents SET thread_id = NULL, thread_hash = NULL, thread_turns = 0, thread_started_at = NULL, context_tokens = NULL, context_window = NULL WHERE id = ?", id);
  publishAgent(id);
}

function publishAgent(id: string): void {
  const a = findAgent(id);
  if (a) publish("agent.updated", a.orgId, a);
}

/** Bearer token an external MCP client (or Codex in MCP mode) uses to act as this agent. */
export function mcpTokenOf(id: string): string {
  getAgent(id);
  const cur = one("SELECT mcp_token FROM agents WHERE id = ?", id)?.mcp_token as string | null;
  if (cur) return cur;
  const t = newToken();
  run("UPDATE agents SET mcp_token = ? WHERE id = ?", t, id);
  return t;
}

export function rotateMcpToken(id: string): string {
  getAgent(id);
  const t = newToken();
  run("UPDATE agents SET mcp_token = ? WHERE id = ?", t, id);
  return t;
}

export function agentByMcpToken(token: string): Agent | null {
  if (!token) return null;
  const r = one("SELECT * FROM agents WHERE mcp_token = ?", token);
  return r ? toAgent(r) : null;
}

export function deleteAgent(id: string): void {
  const a = getAgent(id);
  tx(() => {
    run("UPDATE agents SET reports_to = ? WHERE reports_to = ?", a.reportsTo, id);
    run("UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ?", id);
    run("DELETE FROM agents WHERE id = ?", id);
  });
  logActivity(a.orgId, BOARD, "agent.deleted", "agent", id, a.name);
  publish("agent.deleted", a.orgId, { id });
  for (const r of all("SELECT * FROM agents WHERE org_id = ? AND reports_to IS ?", a.orgId, a.reportsTo))
    publish("agent.updated", a.orgId, toAgent(r));
}

// ---------- tasks ----------

export function listTasks(orgId: string, f: { status?: string; assigneeId?: string; parentId?: string } = {}): Task[] {
  const where = ["t.org_id = ?"];
  const params: any[] = [orgId];
  if (f.status) { where.push("t.status = ?"); params.push(f.status); }
  if (f.assigneeId) { where.push("t.assignee_id = ?"); params.push(f.assigneeId); }
  if (f.parentId) { where.push("t.parent_id = ?"); params.push(f.parentId); }
  return all(
    `SELECT t.*, (SELECT count(*) FROM task_comments c WHERE c.task_id = t.id) AS comment_count
     FROM tasks t WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
    ...params,
  ).map(toTask);
}

export function getTask(id: string): Task {
  const r = one("SELECT * FROM tasks WHERE id = ?", id);
  if (!r) throw new HttpError(404, "tâche introuvable");
  return toTask(r);
}

/** Resolve a task reference: id or key (e.g. ACME-12), within an org. */
export function resolveTaskRef(orgId: string, ref: string | null | undefined): Task | null {
  if (!ref) return null;
  const s = ref.trim();
  const r = one("SELECT * FROM tasks WHERE org_id = ? AND (id = ? OR upper(key) = upper(?))", orgId, s, s);
  return r ? toTask(r) : null;
}

export function getTaskDetail(id: string): TaskDetail {
  const t = getTask(id);
  return {
    ...t,
    comments: listComments(id),
    subtasks: listTasks(t.orgId, { parentId: id }),
    parent: t.parentId ? getTask(t.parentId) : null,
  };
}

function checkTaskFields(orgId: string, taskId: string | null, p: Record<string, any>): void {
  if (p.status !== undefined && !TASK_STATUSES.includes(p.status)) throw new HttpError(400, "statut invalide");
  if (p.priority !== undefined && !["low", "medium", "high", "urgent"].includes(p.priority)) throw new HttpError(400, "priorité invalide");
  if (p.assigneeId) {
    const a = findAgent(p.assigneeId);
    if (!a || a.orgId !== orgId) throw new HttpError(400, "assigné introuvable");
  }
  if (p.parentId) {
    const parent = one("SELECT id FROM tasks WHERE id = ? AND org_id = ?", p.parentId, orgId);
    if (!parent) throw new HttpError(400, "tâche parente introuvable");
    if (taskId) {
      // walk up from the new parent; reaching taskId means a cycle
      let cur: string | null = p.parentId;
      while (cur) {
        if (cur === taskId) throw new HttpError(400, "cycle de sous-tâches");
        cur = (one("SELECT parent_id FROM tasks WHERE id = ?", cur)?.parent_id as string) ?? null;
      }
    }
  }
}

export function createTask(
  orgId: string,
  input: { title: string; description?: string; status?: TaskStatus; priority?: string; assigneeId?: string | null; parentId?: string | null },
  createdBy: ParticipantId,
): Task {
  getOrg(orgId);
  const title = input.title?.trim();
  if (!title) throw new HttpError(400, "le titre est requis");
  checkTaskFields(orgId, null, input);
  const id = newId();
  const t = now();
  const task = tx(() => {
    run("UPDATE orgs SET task_counter = task_counter + 1 WHERE id = ?", orgId);
    const o = one("SELECT prefix, task_counter FROM orgs WHERE id = ?", orgId)!;
    run(
      `INSERT INTO tasks (id, org_id, key, title, description, status, priority, assignee_id, created_by, parent_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, orgId, `${o.prefix}-${o.task_counter}`, title, input.description ?? "",
      input.status ?? (input.assigneeId ? "todo" : "backlog"), input.priority ?? "medium",
      input.assigneeId ?? null, createdBy, input.parentId ?? null, t, t,
    );
    return getTask(id);
  });
  logActivity(orgId, createdBy, "task.created", "task", id, `${task.key} ${task.title}`);
  publish("task.updated", orgId, task);
  return task;
}

export function updateTask(id: string, patch: Record<string, any>, actorId: ParticipantId): Task {
  const before = getTask(id);
  checkTaskFields(before.orgId, id, patch);
  const map: Record<string, string> = {
    title: "title", description: "description", status: "status",
    priority: "priority", assigneeId: "assignee_id", parentId: "parent_id",
  };
  const changes: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in map) || v === undefined) continue;
    if (k === "title" && !String(v).trim()) throw new HttpError(400, "le titre est requis");
    run(`UPDATE tasks SET ${map[k]} = ? WHERE id = ?`, v === "" && (k === "assigneeId" || k === "parentId") ? null : v, id);
    changes.push(k);
  }
  if (!changes.length) return before;
  run("UPDATE tasks SET updated_at = ? WHERE id = ?", now(), id);
  const task = getTask(id);
  const parts: string[] = [];
  if (before.status !== task.status) parts.push(`statut ${before.status} → ${task.status}`);
  if (before.assigneeId !== task.assigneeId) parts.push(`assigné → ${task.assigneeId ? findAgent(task.assigneeId)?.name : "personne"}`);
  if (before.priority !== task.priority) parts.push(`priorité → ${task.priority}`);
  logActivity(task.orgId, actorId, "task.updated", "task", id, `${task.key}: ${parts.join(", ") || changes.join(", ")}`);
  publish("task.updated", task.orgId, task);
  return task;
}

export function deleteTask(id: string): void {
  const t = getTask(id);
  run("DELETE FROM tasks WHERE id = ?", id);
  logActivity(t.orgId, BOARD, "task.deleted", "task", id, `${t.key} ${t.title}`);
  publish("task.deleted", t.orgId, { id });
}

export function listComments(taskId: string): TaskComment[] {
  return all("SELECT * FROM task_comments WHERE task_id = ? ORDER BY created_at, rowid", taskId).map(toComment);
}

export function addComment(taskId: string, authorId: string, body: string): TaskComment {
  const t = getTask(taskId);
  const text = body?.trim();
  if (!text) throw new HttpError(400, "commentaire vide");
  const id = newId();
  run("INSERT INTO task_comments (id, task_id, author_id, body, created_at) VALUES (?,?,?,?,?)", id, taskId, authorId, text, now());
  run("UPDATE tasks SET updated_at = ? WHERE id = ?", now(), taskId);
  const c = toComment(one("SELECT * FROM task_comments WHERE id = ?", id)!);
  publish("comment.created", t.orgId, c);
  publish("task.updated", t.orgId, getTask(taskId));
  if (authorId !== "system") logActivity(t.orgId, authorId, "task.commented", "task", taskId, `${t.key}: ${text.slice(0, 140)}`);
  return c;
}

// ---------- messages ----------

export function sendMessage(orgId: string, fromId: ParticipantId, toId: ParticipantId, body: string): Message {
  const text = body?.trim();
  if (!text) throw new HttpError(400, "message vide");
  const id = newId();
  run("INSERT INTO messages (id, org_id, from_id, to_id, body, created_at) VALUES (?,?,?,?,?,?)", id, orgId, fromId, toId, text, now());
  const m = toMessage(one("SELECT * FROM messages WHERE id = ?", id)!);
  publish("message.created", orgId, m);
  return m;
}

export function listConversations(orgId: string): Conversation[] {
  const rows = all(
    `SELECT min(from_id, to_id) AS a, max(from_id, to_id) AS b, count(*) AS n,
            sum(CASE WHEN to_id = 'board' AND read_at IS NULL THEN 1 ELSE 0 END) AS unread,
            max(created_at) AS last
     FROM messages WHERE org_id = ? GROUP BY a, b ORDER BY last DESC`,
    orgId,
  );
  return rows.map((r) => ({
    a: r.a,
    b: r.b,
    count: r.n,
    unreadForBoard: r.unread,
    lastMessage: toMessage(
      one(
        `SELECT * FROM messages WHERE org_id = ? AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
        orgId, r.a, r.b, r.b, r.a,
      )!,
    ),
  }));
}

export function conversation(orgId: string, a: string, b: string, limit = 500): Message[] {
  return all(
    `SELECT * FROM (SELECT *, rowid AS rid FROM messages WHERE org_id = ? AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
     ORDER BY created_at DESC, rid DESC LIMIT ?) ORDER BY created_at, rid`,
    orgId, a, b, b, a, limit,
  ).map(toMessage);
}

export function markBoardRead(orgId: string, other: string): void {
  run("UPDATE messages SET read_at = ? WHERE org_id = ? AND to_id = 'board' AND from_id = ? AND read_at IS NULL", now(), orgId, other);
}

export function unreadFor(agentId: string): Message[] {
  return all("SELECT * FROM messages WHERE to_id = ? AND read_at IS NULL ORDER BY created_at, rowid", agentId).map(toMessage);
}

export function markRead(ids: string[]): void {
  const t = now();
  for (const id of ids) run("UPDATE messages SET read_at = ? WHERE id = ? AND read_at IS NULL", t, id);
}

// ---------- runs ----------

export function createRun(agent: Agent, trigger: Run["trigger"], reason: string): Run {
  const id = newId();
  run(
    "INSERT INTO runs (id, org_id, agent_id, trigger, reason, status, created_at) VALUES (?,?,?,?,?,?,?)",
    id, agent.orgId, agent.id, trigger, reason, "queued", now(),
  );
  const r = getRun(id);
  publish("run.updated", agent.orgId, r);
  return r;
}

export function getRun(id: string): Run {
  const r = one("SELECT * FROM runs WHERE id = ?", id);
  if (!r) throw new HttpError(404, "exécution introuvable");
  return toRun(r);
}

export function getRunDetail(id: string): RunDetail {
  const r = one("SELECT * FROM runs WHERE id = ?", id);
  if (!r) throw new HttpError(404, "exécution introuvable");
  return {
    ...toRun(r),
    prompt: r.prompt,
    instructions: r.instructions ?? "",
    events: all("SELECT * FROM run_events WHERE run_id = ? ORDER BY seq", id).map(toRunEvent),
  };
}

export function listRuns(orgId: string, f: { agentId?: string; limit?: number } = {}): Run[] {
  const limit = Math.min(f.limit ?? 50, 500);
  return (f.agentId
    ? all("SELECT * FROM runs WHERE org_id = ? AND agent_id = ? ORDER BY created_at DESC LIMIT ?", orgId, f.agentId, limit)
    : all("SELECT * FROM runs WHERE org_id = ? ORDER BY created_at DESC LIMIT ?", orgId, limit)
  ).map(toRun);
}

export function updateRun(
  id: string,
  p: Partial<{
    status: Run["status"]; summary: string; error: string; actions: AppliedAction[]; usage: Run["usage"]; prompt: string;
    instructions: string; threadId: string; turnId: string; startedAt: string; finishedAt: string;
  }>,
): Run {
  const map: Record<string, [string, (v: any) => any]> = {
    status: ["status", String], summary: ["summary", String], error: ["error", String],
    actions: ["actions", (v) => JSON.stringify(v)], usage: ["usage", (v) => JSON.stringify(v)],
    prompt: ["prompt", String], instructions: ["instructions", String],
    threadId: ["thread_id", String], turnId: ["turn_id", String],
    startedAt: ["started_at", String], finishedAt: ["finished_at", String],
  };
  for (const [k, v] of Object.entries(p)) if (map[k] && v !== undefined) run(`UPDATE runs SET ${map[k][0]} = ? WHERE id = ?`, map[k][1](v), id);
  const r = getRun(id);
  publish("run.updated", r.orgId, r);
  return r;
}

export function appendRunAction(id: string, action: AppliedAction): void {
  const r = one("SELECT actions FROM runs WHERE id = ?", id);
  if (!r) return;
  const actions = JSON.parse(r.actions || "[]") as AppliedAction[];
  actions.push(action);
  updateRun(id, { actions });
}

export function incrementRunSteers(id: string): void {
  run("UPDATE runs SET steers = steers + 1 WHERE id = ?", id);
  const r = getRun(id);
  publish("run.updated", r.orgId, r);
}

export function updateRunReason(id: string, reason: string): void {
  run("UPDATE runs SET reason = ? WHERE id = ?", reason, id);
  const r = getRun(id);
  publish("run.updated", r.orgId, r);
}

export function addRunEvent(runId: string, orgId: string, kind: RunEventKind, text: string): void {
  const seq = ((one("SELECT max(seq) AS m FROM run_events WHERE run_id = ?", runId)?.m as number) ?? 0) + 1;
  const res = run("INSERT INTO run_events (run_id, seq, kind, text, created_at) VALUES (?,?,?,?,?)", runId, seq, kind, text.slice(0, 20000), now());
  publish("run.event", orgId, toRunEvent(one("SELECT * FROM run_events WHERE id = ?", res.lastInsertRowid)!));
}

export function runsSince(agentId: string, sinceIso: string): number {
  return (one("SELECT count(*) AS n FROM runs WHERE agent_id = ? AND created_at >= ? AND status != 'cancelled'", agentId, sinceIso)?.n as number) ?? 0;
}

export function hasPendingRun(agentId: string): Run | null {
  const r = one("SELECT * FROM runs WHERE agent_id = ? AND status = 'queued' ORDER BY created_at LIMIT 1", agentId);
  return r ? toRun(r) : null;
}

export function queuedRuns(): Run[] {
  return all("SELECT * FROM runs WHERE status = 'queued' ORDER BY created_at").map(toRun);
}

/** Crash recovery: runs left 'running' by a previous process can never finish. */
export function failOrphanRuns(): void {
  for (const r of all("SELECT * FROM runs WHERE status = 'running'")) {
    updateRun(r.id, { status: "failed", error: "serveur redémarré pendant l'exécution", finishedAt: now() });
  }
  run("UPDATE agents SET status = 'idle' WHERE status IN ('running', 'error')");
  run("UPDATE agents SET status = 'queued' WHERE status != 'paused' AND id IN (SELECT agent_id FROM runs WHERE status = 'queued')");
  // Sandbox escalations wait on a live Codex turn: once the server restarts nobody can answer them.
  run("UPDATE approvals SET status = 'expired', decided_at = ? WHERE status = 'pending' AND type != 'hire'", now());
}

// ---------- approvals ----------

export function createApproval(
  orgId: string,
  requestedBy: string,
  req: Pick<Approval, "type" | "payload"> & { reason: string; runId?: string | null },
): Approval {
  const id = newId();
  run(
    "INSERT INTO approvals (id, org_id, type, requested_by, payload, reason, run_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
    id, orgId, req.type, requestedBy, JSON.stringify(req.payload), req.reason, req.runId ?? null, now(),
  );
  const a = getApproval(id);
  publish("approval.updated", orgId, a);
  logActivity(orgId, requestedBy, "approval.requested", "approval", id, approvalLabel(a));
  return a;
}

export function approvalLabel(a: Approval): string {
  if (a.type === "hire") return `recrutement : ${a.payload.name} (${a.payload.role})`;
  const what = a.payload.command ? `commande « ${a.payload.command.slice(0, 120)} »` : a.payload.paths.length ? `écriture dans ${a.payload.paths.join(", ")}` : "élévation de droits";
  return `${a.type === "command" ? "sandbox" : "fichiers"} : ${what}`;
}

export function getApproval(id: string): Approval {
  const r = one("SELECT * FROM approvals WHERE id = ?", id);
  if (!r) throw new HttpError(404, "demande introuvable");
  return toApproval(r);
}

export function listApprovals(orgId: string): Approval[] {
  return all("SELECT * FROM approvals WHERE org_id = ? ORDER BY status = 'pending' DESC, created_at DESC", orgId).map(toApproval);
}

export function setApprovalStatus(id: string, status: "approved" | "rejected" | "expired"): Approval {
  const a = getApproval(id);
  if (a.status !== "pending") throw new HttpError(409, "demande déjà traitée");
  run("UPDATE approvals SET status = ?, decided_at = ? WHERE id = ?", status, now(), id);
  const out = getApproval(id);
  publish("approval.updated", a.orgId, out);
  logActivity(a.orgId, status === "expired" ? "system" : BOARD, `approval.${status}`, "approval", id, approvalLabel(a));
  return out;
}

// ---------- stats ----------

export function orgStats(orgId: string): OrgStats {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>;
  for (const r of all("SELECT status, count(*) AS n FROM tasks WHERE org_id = ? GROUP BY status", orgId)) tasksByStatus[r.status as TaskStatus] = r.n;
  let tokens = 0;
  for (const r of all("SELECT usage FROM runs WHERE org_id = ? AND created_at >= ? AND usage IS NOT NULL", orgId, since)) {
    const u = JSON.parse(r.usage);
    tokens += (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
  }
  const n = (sql: string, ...p: any[]) => (one(sql, ...p)?.n as number) ?? 0;
  return {
    agents: n("SELECT count(*) AS n FROM agents WHERE org_id = ?", orgId),
    running: n("SELECT count(*) AS n FROM agents WHERE org_id = ? AND status = 'running'", orgId),
    queued: n("SELECT count(*) AS n FROM runs WHERE org_id = ? AND status = 'queued'", orgId),
    tasksByStatus,
    runsLast24h: n("SELECT count(*) AS n FROM runs WHERE org_id = ? AND created_at >= ?", orgId, since),
    failedRunsLast24h: n("SELECT count(*) AS n FROM runs WHERE org_id = ? AND created_at >= ? AND status = 'failed'", orgId, since),
    pendingApprovals: n("SELECT count(*) AS n FROM approvals WHERE org_id = ? AND status = 'pending'", orgId),
    unreadForBoard: n("SELECT count(*) AS n FROM messages WHERE org_id = ? AND to_id = 'board' AND read_at IS NULL", orgId),
    tokensLast24h: tokens,
  };
}
