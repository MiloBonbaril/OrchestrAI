# OrchestrAI HTTP API

Base URL: `/api`. JSON in, JSON out. Types live in `shared/types.ts`.
Errors: non-2xx with `{ "error": string }`.

## System & Codex
- `GET /api/system` → `SystemInfo` (Codex app-server state, account, usage limits, pending device login)
- `GET /api/codex/models` → `CodexModel[]` (models and reasoning efforts, from `model/list`)
- `POST /api/codex/login` → `CodexLogin` — starts a ChatGPT device-code login: open `verificationUrl` on any device and enter `userCode`; completion arrives as a `system.updated` event
- `POST /api/codex/login/cancel` → `SystemInfo`
- `POST /api/codex/logout` → `SystemInfo`
- `POST /api/codex/refresh` → `SystemInfo` (re-reads account and usage limits)
- `POST /api/codex/restart` → `SystemInfo` (restarts the app-server; running turns fail)

## Orgs
- `GET /api/orgs` → `Org[]`
- `POST /api/orgs` `{ name, mission?, prefix? }` → `Org`
- `GET /api/orgs/:orgId` → `Org`
- `PATCH /api/orgs/:orgId` `Partial<Pick<Org,"name"|"mission"|"paused"|"requireHireApproval"|"maxRunsPerAgentPerHour"|"networkAccess"|"approvalMode">>` → `Org`
- `DELETE /api/orgs/:orgId` → `{ ok: true }`
- `GET /api/orgs/:orgId/stats` → `OrgStats`
- `POST /api/orgs/:orgId/template` `{ template: "startup" | "studio" }` → `Agent[]` — seeds an example org chart

## Agents
- `GET /api/orgs/:orgId/agents` → `Agent[]`
- `POST /api/orgs/:orgId/agents` `{ name, role, personality?, instructions?, reportsTo?, model?, reasoningEffort?, heartbeatMinutes?, canHire?, avatar?, color?, sessionMode? }` → `Agent`
- `GET /api/agents/:id` → `Agent`
- `PATCH /api/agents/:id` (any editable Agent field) → `Agent`. Server rejects a `reportsTo` that would create a cycle.
- `DELETE /api/agents/:id` → `{ ok: true }` (reports are re-attached to the deleted agent's manager; its tasks are unassigned)
- `POST /api/agents/:id/wake` `{ reason? }` → `Run` (queued)
- `POST /api/agents/:id/pause` / `POST /api/agents/:id/resume` → `Agent`
- `GET /api/agents/:id/contacts` → `{ manager: ParticipantId | null, peers: string[], reports: string[] }` (who this agent may talk to)
- `POST /api/agents/:id/session/reset` → `Agent` — forget the agent's Codex conversation (409 while it runs)
- `GET /api/agents/:id/mcp` → `AgentMcpAccess` `{ url, token }` — MCP access as this agent
- `POST /api/agents/:id/mcp/rotate` → `AgentMcpAccess` (new token; the old one stops working)

## Tasks
- `GET /api/orgs/:orgId/tasks?status=&assigneeId=&parentId=` → `Task[]` (with `commentCount`)
- `POST /api/orgs/:orgId/tasks` `{ title, description?, status?, priority?, assigneeId?, parentId? }` → `Task` (createdBy = "board"; assigning wakes the assignee)
- `GET /api/tasks/:id` → `TaskDetail`
- `PATCH /api/tasks/:id` `Partial<{ title, description, status, priority, assigneeId, parentId }>` → `Task`
- `DELETE /api/tasks/:id` → `{ ok: true }`
- `POST /api/tasks/:id/comments` `{ body }` → `TaskComment` (author "board"; wakes the assignee)

## Messages
- `GET /api/orgs/:orgId/conversations` → `Conversation[]` (all pairs, newest first; the board can read every conversation)
- `GET /api/orgs/:orgId/conversations/:a/:b` → `Message[]` oldest first (marks messages to board as read)
- `POST /api/agents/:id/messages` `{ body }` → `Message` (from board to that agent; delivered into its running turn if it is working, otherwise wakes it)

## Runs (heartbeats)
- `GET /api/orgs/:orgId/runs?agentId=&limit=` → `Run[]` newest first
- `GET /api/runs/:id` → `RunDetail`
- `POST /api/runs/:id/cancel` → `Run`

## Activity & approvals
- `GET /api/orgs/:orgId/activity?limit=` → `Activity[]` newest first
- `GET /api/orgs/:orgId/approvals` → `Approval[]`
- `POST /api/approvals/:id/approve` / `POST /api/approvals/:id/reject` → `Approval`
  - `type: "hire"`: approving creates the agent; the requester is woken either way.
  - `type: "command" | "file_change"`: a sandbox escalation; the decision is sent to the waiting Codex turn. Once that turn is over (or after `ORCHESTRAI_APPROVAL_TIMEOUT_MIN`) the request is `expired`.

## Live updates
- `GET /api/events?orgId=` — Server-Sent Events, event name `update`, data = `LiveEvent` JSON. Events with `orgId: "*"` (`system.updated`) are sent to every subscriber. `run.delta` carries text as the model writes it (not stored).

## MCP — `/mcp`
OrchestrAI's agent tools over MCP (Streamable HTTP, stateless, JSON responses only; `GET` returns 405).
Authenticate with `Authorization: Bearer <agent token>` (see `GET /api/agents/:id/mcp`): the client acts as that agent, with the same rules as Codex.
Supported methods: `initialize`, `ping`, `tools/list`, `tools/call` (`isError: true` on refusal, with the reason in the text).
Example: `claude mcp add --transport http orchestrai-ada http://127.0.0.1:4317/mcp --header "Authorization: Bearer <token>"`.

### Tools
| Tool | Purpose |
|---|---|
| `whoami` | identity, contacts, team, folders |
| `get_org_chart` | every agent, role, manager, status |
| `list_tasks` | `scope`: mine, delegated, team, unassigned, visible; filters `status[]`, `include_closed`, `query`, `limit` |
| `get_task` | description, all comments, subtasks, parent |
| `read_messages` | conversation with a contact |
| `send_message` | to manager / peer / direct report (or `"board"`) |
| `comment_task` | comment a task in scope |
| `create_task` | returns the new key; `parent_task` for subtasks |
| `update_task` | status, priority, assignee, title, description, optional `comment` |
| `update_agent` | reshape someone below you |
| `hire_agent` | new report (board approval if required) |
