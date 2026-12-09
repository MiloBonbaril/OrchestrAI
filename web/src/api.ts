import type {
  Activity,
  Agent,
  AgentMcpAccess,
  Approval,
  CodexLogin,
  CodexModel,
  Conversation,
  Message,
  Org,
  OrgStats,
  ParticipantId,
  ReasoningEffort,
  Run,
  RunDetail,
  SessionMode,
  SystemInfo,
  Task,
  TaskComment,
  TaskDetail,
  TaskPriority,
  TaskStatus,
} from "./types.ts";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Serveur injoignable", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Erreur ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

const get = <T>(p: string) => request<T>("GET", p);
const post = <T>(p: string, b?: unknown) => request<T>("POST", p, b ?? {});
const patch = <T>(p: string, b: unknown) => request<T>("PATCH", p, b);
const del = <T>(p: string) => request<T>("DELETE", p);

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}
const e = encodeURIComponent;

export type AgentInput = {
  name: string;
  role: string;
  personality?: string;
  instructions?: string;
  reportsTo?: string | null;
  model?: string | null;
  reasoningEffort?: ReasoningEffort | null;
  heartbeatMinutes?: number;
  canHire?: boolean;
  avatar?: string;
  color?: string;
  sessionMode?: SessionMode;
};
export type AgentPatch = Partial<AgentInput>;
export type TaskInput = {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string | null;
  parentId?: string | null;
};
export type OrgPatch = Partial<Pick<Org, "name" | "mission" | "paused" | "requireHireApproval" | "maxRunsPerAgentPerHour" | "networkAccess" | "approvalMode">>;
export type Contacts = { manager: ParticipantId | null; peers: string[]; reports: string[] };

export const api = {
  system: () => get<SystemInfo>("/system"),
  codexModels: () => get<CodexModel[]>("/codex/models"),
  codexLogin: () => post<CodexLogin>("/codex/login"),
  codexCancelLogin: () => post<SystemInfo>("/codex/login/cancel"),
  codexLogout: () => post<SystemInfo>("/codex/logout"),
  codexRestart: () => post<SystemInfo>("/codex/restart"),
  codexRefresh: () => post<SystemInfo>("/codex/refresh"),

  listOrgs: () => get<Org[]>("/orgs"),
  createOrg: (b: { name: string; mission?: string; prefix?: string }) => post<Org>("/orgs", b),
  getOrg: (id: string) => get<Org>(`/orgs/${e(id)}`),
  patchOrg: (id: string, b: OrgPatch) => patch<Org>(`/orgs/${e(id)}`, b),
  deleteOrg: (id: string) => del<{ ok: true }>(`/orgs/${e(id)}`),
  stats: (id: string) => get<OrgStats>(`/orgs/${e(id)}/stats`),
  seedTemplate: (id: string, template: "startup" | "studio") => post<Agent[]>(`/orgs/${e(id)}/template`, { template }),

  listAgents: (orgId: string) => get<Agent[]>(`/orgs/${e(orgId)}/agents`),
  createAgent: (orgId: string, b: AgentInput) => post<Agent>(`/orgs/${e(orgId)}/agents`, b),
  getAgent: (id: string) => get<Agent>(`/agents/${e(id)}`),
  patchAgent: (id: string, b: AgentPatch) => patch<Agent>(`/agents/${e(id)}`, b),
  deleteAgent: (id: string) => del<{ ok: true }>(`/agents/${e(id)}`),
  wakeAgent: (id: string, reason?: string) => post<Run>(`/agents/${e(id)}/wake`, reason ? { reason } : {}),
  pauseAgent: (id: string) => post<Agent>(`/agents/${e(id)}/pause`),
  resumeAgent: (id: string) => post<Agent>(`/agents/${e(id)}/resume`),
  contacts: (id: string) => get<Contacts>(`/agents/${e(id)}/contacts`),
  resetSession: (id: string) => post<Agent>(`/agents/${e(id)}/session/reset`),
  agentMcp: (id: string) => get<AgentMcpAccess>(`/agents/${e(id)}/mcp`),
  rotateAgentMcp: (id: string) => post<AgentMcpAccess>(`/agents/${e(id)}/mcp/rotate`),

  listTasks: (orgId: string, f: { status?: string; assigneeId?: string; parentId?: string } = {}) =>
    get<Task[]>(`/orgs/${e(orgId)}/tasks${qs(f)}`),
  createTask: (orgId: string, b: TaskInput) => post<Task>(`/orgs/${e(orgId)}/tasks`, b),
  getTask: (id: string) => get<TaskDetail>(`/tasks/${e(id)}`),
  patchTask: (id: string, b: Partial<TaskInput>) => patch<Task>(`/tasks/${e(id)}`, b),
  deleteTask: (id: string) => del<{ ok: true }>(`/tasks/${e(id)}`),
  addComment: (id: string, body: string) => post<TaskComment>(`/tasks/${e(id)}/comments`, { body }),

  listConversations: (orgId: string) => get<Conversation[]>(`/orgs/${e(orgId)}/conversations`),
  getConversation: (orgId: string, a: string, b: string) => get<Message[]>(`/orgs/${e(orgId)}/conversations/${e(a)}/${e(b)}`),
  sendMessage: (agentId: string, body: string) => post<Message>(`/agents/${e(agentId)}/messages`, { body }),

  listRuns: (orgId: string, f: { agentId?: string; limit?: number } = {}) => get<Run[]>(`/orgs/${e(orgId)}/runs${qs(f)}`),
  getRun: (id: string) => get<RunDetail>(`/runs/${e(id)}`),
  cancelRun: (id: string) => post<Run>(`/runs/${e(id)}/cancel`),

  listActivity: (orgId: string, limit = 100) => get<Activity[]>(`/orgs/${e(orgId)}/activity${qs({ limit })}`),
  listApprovals: (orgId: string) => get<Approval[]>(`/orgs/${e(orgId)}/approvals`),
  approve: (id: string) => post<Approval>(`/approvals/${e(id)}/approve`),
  reject: (id: string) => post<Approval>(`/approvals/${e(id)}/reject`),
};
