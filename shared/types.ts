// Shared API contract between the OrchestrAI server and the web client.
// Every id is a string. Every timestamp is an ISO-8601 string.
// "board" is the participant id of the human operator(s) at the top of the org.

export type ParticipantId = string; // agent id, or "board"

export const TASK_STATUSES = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type AgentStatus = "idle" | "queued" | "running" | "paused" | "error";
/** Codex reasoning effort ("low", "medium", "high", "xhigh"…). The valid values depend on the model (see CodexModel). */
export type ReasoningEffort = string;

/** How an agent's Codex conversation lives between heartbeats. */
export type SessionMode = "persistent" | "fresh";

/** What happens when an agent's sandbox needs more rights (network, writing outside its folders…). */
export type ApprovalMode = "autonomous" | "board";

export interface Org {
  id: string;
  name: string;
  prefix: string; // task key prefix, e.g. "ACME" -> ACME-12
  mission: string;
  paused: boolean; // when true, no agent of this org is woken
  requireHireApproval: boolean; // agent hires need a board approval
  maxRunsPerAgentPerHour: number; // loop guard
  networkAccess: boolean; // agents' Codex sandbox may reach the network
  approvalMode: ApprovalMode; // "board": sandbox escalations are sent to the board; "autonomous": they are refused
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
  sessionMode: SessionMode;
  session: AgentSession | null; // current Codex conversation, if any
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentSession {
  threadId: string;
  contextTokens: number | null; // tokens in the model context after the last turn
  contextWindow: number | null; // model context window size
  turns: number; // heartbeats played in this conversation
  startedAt: string;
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
  readAt: string | null; // set when the recipient agent received it (heartbeat prompt or live delivery), or the board opened it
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

export interface TokenUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number; // includes reasoning tokens
}

export interface Run {
  id: string;
  orgId: string;
  agentId: string;
  trigger: RunTrigger;
  reason: string;
  status: RunStatus;
  summary: string | null;
  error: string | null;
  actions: AppliedAction[]; // OrchestrAI tool calls that changed something (or were refused)
  usage: TokenUsage | null;
  threadId: string | null;
  steers: number; // messages delivered to the agent while it was working
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface AppliedAction {
  type: string; // tool name, e.g. "create_task"
  ok: boolean;
  detail: string; // human readable result or rejection reason
}

export type RunEventKind = "agent_message" | "reasoning" | "command" | "file_change" | "tool" | "steer" | "plan" | "error" | "info";

export interface RunEvent {
  id: number;
  runId: string;
  seq: number;
  kind: RunEventKind;
  text: string;
  createdAt: string;
}

export interface RunDetail extends Run {
  events: RunEvent[];
  prompt: string; // what the agent received at the start of this heartbeat
  instructions: string; // the agent's standing (developer) instructions for this conversation
}

/** Live text streamed while the model writes (not persisted; the final text arrives as a RunEvent). */
export interface RunDelta {
  runId: string;
  itemId: string;
  kind: "agent_message" | "reasoning";
  delta: string;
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

export interface HirePayload {
  name: string;
  role: string;
  personality: string;
  instructions: string;
  reportsTo: string | null;
}

/** A sandbox escalation asked by Codex while an agent works (run a command outside the sandbox, reach the network, write elsewhere). */
export interface SandboxPayload {
  command: string | null;
  cwd: string | null;
  reason: string | null;
  paths: string[];
}

export type Approval = {
  id: string;
  orgId: string;
  requestedBy: string; // agent id
  runId: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "expired";
  createdAt: string;
  decidedAt: string | null;
} & ({ type: "hire"; payload: HirePayload } | { type: "command" | "file_change"; payload: SandboxPayload });

export interface OrgStats {
  agents: number;
  running: number;
  queued: number;
  tasksByStatus: Record<TaskStatus, number>;
  runsLast24h: number;
  failedRunsLast24h: number;
  pendingApprovals: number;
  unreadForBoard: number;
  tokensLast24h: number;
}

export interface RateLimitWindow {
  usedPercent: number;
  windowMinutes: number | null;
  resetsAt: string | null;
}

export interface CodexRateLimits {
  primary: RateLimitWindow | null; // usually the 5 h window
  secondary: RateLimitWindow | null; // usually the weekly window
  reached: string | null; // non-null when a limit is hit
  updatedAt: string;
}

export interface CodexAccount {
  type: "chatgpt" | "apiKey" | "other";
  email: string | null;
  planType: string | null;
}

export interface CodexLogin {
  loginId: string;
  verificationUrl: string;
  userCode: string;
  startedAt: string;
  error: string | null;
}

export interface CodexStatus {
  simulation: boolean; // ORCHESTRAI_FAKE_CODEX=1: a scripted app-server stands in for Codex
  state: "stopped" | "starting" | "ready" | "error";
  version: string | null;
  command: string;
  error: string | null;
  account: CodexAccount | null;
  login: CodexLogin | null; // device-code login in progress
  rateLimits: CodexRateLimits | null;
  blockedUntil: string | null; // usage limit reached: heartbeats wait until then
  toolsTransport: "dynamic" | "mcp";
}

export interface CodexModel {
  id: string;
  displayName: string;
  description: string;
  efforts: string[];
  defaultEffort: string | null;
  isDefault: boolean;
}

export interface SystemInfo {
  version: string; // OrchestrAI version
  codex: CodexStatus;
  maxConcurrentRuns: number;
  runTimeoutMinutes: number;
  mcpUrl: string;
}

export interface AgentMcpAccess {
  url: string;
  token: string;
}

// Server-sent events on GET /api/events (EventSource). Each SSE message has
// event name "update" and a JSON body of this shape. orgId "*" = global (system) events.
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
    | "run.delta"
    | "activity.created"
    | "approval.updated"
    | "system.updated";
  orgId: string;
  data: unknown; // the full updated entity (Org, Agent, Task, TaskComment, Message, Run, RunEvent, RunDelta, Activity, Approval, SystemInfo) or {id} for deletions
}
