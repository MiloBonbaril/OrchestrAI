// Shared API contract between the OrchestrAI server and the web client.
// Every id is a string. Every timestamp is an ISO-8601 string.
// "board" is the participant id of the human operator(s) at the top of the org.

export type ParticipantId = string; // agent id, or "board"

export const TASK_STATUSES = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type AgentStatus = "idle" | "queued" | "running" | "paused" | "error";
export type ReasoningEffort = "minimal" | "low" | "medium" | "high" | "xhigh";

export interface Org {
  id: string;
  name: string;
  prefix: string; // task key prefix, e.g. "ACME" -> ACME-12
  mission: string;
  paused: boolean; // when true, no agent of this org is woken
  requireHireApproval: boolean; // agent hires need a board approval
  maxRunsPerAgentPerHour: number; // loop guard
  createdAt: string;
}

export interface Agent {
  id: string;
  orgId: string;
  name: string;
  role: string; // job title, e.g. "CTO"
  personality: string; // free text: tone, values, quirks
  instructions: string; // standing operating instructions
  reportsTo: string | null; // manager agent id; null = reports to the board
  model: string | null; // codex model override, null = codex default
  reasoningEffort: ReasoningEffort | null;
  heartbeatMinutes: number; // periodic wake-up, 0 = only on events
  canHire: boolean;
  avatar: string; // an emoji
  color: string; // hex color
  status: AgentStatus;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  orgId: string;
  key: string; // e.g. "ACME-12"
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null; // agent id
  createdBy: ParticipantId;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  commentCount?: number;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: ParticipantId | "system";
  body: string;
  createdAt: string;
}

export interface TaskDetail extends Task {
  comments: TaskComment[];
  subtasks: Task[];
  parent: Task | null;
}

export interface Message {
  id: string;
  orgId: string;
  fromId: ParticipantId;
  toId: ParticipantId;
  body: string;
  readAt: string | null; // set when the recipient agent consumed it in a run (or board opened it)
  createdAt: string;
}

export interface Conversation {
  a: ParticipantId; // the two participants, sorted
  b: ParticipantId;
  lastMessage: Message;
  count: number;
  unreadForBoard: number;
}

export type RunTrigger = "manual" | "assignment" | "message" | "comment" | "schedule" | "approval";
export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface Run {
  id: string;
  orgId: string;
  agentId: string;
  trigger: RunTrigger;
  reason: string;
  status: RunStatus;
  summary: string | null;
  error: string | null;
  actions: AppliedAction[];
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface AppliedAction {
  type: string;
  ok: boolean;
  detail: string; // human readable result or rejection reason
}

export interface RunEvent {
  id: number;
  runId: string;
  seq: number;
  kind: "agent_message" | "reasoning" | "command" | "file_change" | "tool" | "error" | "info";
  text: string;
  createdAt: string;
}

export interface RunDetail extends Run {
  events: RunEvent[];
  prompt: string;
}

export interface Activity {
  id: number;
  orgId: string;
  actorId: ParticipantId | "system";
  action: string; // e.g. "task.created", "agent.profile_updated"
  entityType: "agent" | "task" | "message" | "org" | "approval" | "run";
  entityId: string;
  details: string;
  createdAt: string;
}

export interface Approval {
  id: string;
  orgId: string;
  type: "hire";
  requestedBy: string; // agent id
  payload: { name: string; role: string; personality: string; instructions: string; reportsTo: string | null };
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  decidedAt: string | null;
}

export interface OrgStats {
  agents: number;
  running: number;
  tasksByStatus: Record<TaskStatus, number>;
  runsLast24h: number;
  failedRunsLast24h: number;
  pendingApprovals: number;
  unreadForBoard: number;
  tokensLast24h: number;
}

export interface SystemInfo {
  codexInstalled: boolean;
  codexVersion: string | null;
  codexLoggedIn: boolean;
  codexLoginDetail: string;
  defaultModel: string | null;
  maxConcurrentRuns: number;
}

// Server-sent events on GET /api/events (EventSource). Each SSE message has
// event name "update" and a JSON body of this shape.
export interface LiveEvent {
  type:
    | "org.updated"
    | "agent.updated"
    | "agent.deleted"
    | "task.updated"
    | "task.deleted"
    | "comment.created"
    | "message.created"
    | "run.updated"
    | "run.event"
    | "activity.created"
    | "approval.updated";
  orgId: string;
  data: unknown; // the full updated entity (Org, Agent, Task, TaskComment, Message, Run, RunEvent, Activity, Approval) or {id} for deletions
}
