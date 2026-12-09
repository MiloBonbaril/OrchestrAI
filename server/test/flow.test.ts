import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The whole stack runs against the simulated app-server (src/sim/fake-app-server.ts),
// which speaks Codex's JSON-RPC protocol and acts only through the OrchestrAI tools.
process.env.ORCHESTRAI_DATA = mkdtempSync(join(tmpdir(), "orchestrai-test-"));
process.env.ORCHESTRAI_DB = ":memory:";
process.env.ORCHESTRAI_FAKE_CODEX = "1";
process.env.ORCHESTRAI_FAKE_DELAY_MS = "5";

const { app } = await import("../src/app.ts");
const store = await import("../src/store.ts");
const { callTool } = await import("../src/tools.ts");
const { wake } = await import("../src/scheduler.ts");
const { codex } = await import("../src/codex/service.ts");

before(async () => {
  await codex.ensure();
});
after(() => codex.stop());

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await app.request(path.startsWith("/mcp") ? path : `/api${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : null) as any };
};

async function until(pred: () => boolean, ms = 6000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
}

const idle = (id: string) => () => !store.hasPendingRun(id) && store.getAgent(id).status !== "running" && store.getAgent(id).status !== "queued";

async function makeOrg(name: string) {
  const org = (await call("POST", "/orgs", { name, mission: "Construire un produit génial" })).json;
  const agents = (await call("POST", `/orgs/${org.id}/template`, { template: "startup" })).json;
  const by = (n: string) => agents.find((a: any) => a.name === n);
  return { org, by };
}

/** Call a tool as an agent, outside any heartbeat. */
const as = (agentId: string, tool: string, args: Record<string, unknown> = {}) => {
  const r = callTool({ agentId, runId: null }, tool, args);
  return { ok: r.ok, data: JSON.parse(r.text) };
};

test("contacts follow the org chart", async () => {
  const { by } = await makeOrg("Contacts");
  const grace = (await call("GET", `/agents/${by("Grace").id}/contacts`)).json;
  assert.equal(grace.manager, by("Linus").id);
  assert.deepEqual(grace.peers, []);
  const linus = (await call("GET", `/agents/${by("Linus").id}/contacts`)).json;
  assert.deepEqual(linus.peers, [by("Coco").id]);
  assert.deepEqual(linus.reports, [by("Grace").id]);
  const ada = (await call("GET", `/agents/${by("Ada").id}/contacts`)).json;
  assert.equal(ada.manager, "board");
});

test("agents can only message manager, peers and reports — refusals explain why", async () => {
  const { org, by } = await makeOrg("Messaging");
  await call("PATCH", `/orgs/${org.id}`, { paused: true }); // keep recipients asleep
  const g = by("Grace").id;
  const toAda = as(g, "send_message", { to: "Ada", body: "salut patronne" });
  assert.equal(toAda.ok, false);
  assert.match(toAda.data.error, /not one of your contacts/);
  assert.equal(as(g, "send_message", { to: "Linus", body: "j'ai fini" }).ok, true);
  assert.equal(as(g, "send_message", { to: "board", body: "coucou" }).ok, false);
  assert.equal(as(g, "send_message", { to: "Victor", body: "hello" }).ok, false);
  assert.equal(as(by("Ada").id, "send_message", { to: "board", body: "rapport" }).ok, true);
  assert.equal(as(g, "send_message", { to: "Nobody", body: "?" }).data.error.includes("agents: "), true, "lists valid names");
});

test("only managers (of the subtree) can edit name and personality", async () => {
  const { by } = await makeOrg("Profiles");
  const ok = as(by("Linus").id, "update_agent", { agent: "Grace", name: "Hopper", personality: "Pirate du code" });
  assert.equal(ok.ok, true, JSON.stringify(ok.data));
  assert.equal(store.getAgent(by("Grace").id).name, "Hopper");
  assert.equal(store.getAgent(by("Grace").id).personality, "Pirate du code");
  assert.equal(as(by("Ada").id, "update_agent", { agent: "Hopper", role: "Lead dev" }).ok, true, "grand-manager can edit");
  assert.equal(as(by("Coco").id, "update_agent", { agent: "Hopper", name: "X" }).ok, false);
  assert.equal(as(by("Grace").id, "update_agent", { agent: "Linus", name: "Boss" }).ok, false);
});

test("tools give immediate feedback: a created task can be used right away", async () => {
  const { org, by } = await makeOrg("Feedback");
  await call("PATCH", `/orgs/${org.id}`, { paused: true });
  const linus = by("Linus").id;
  const parent = as(linus, "create_task", { title: "Refonte API", description: "v2", priority: "high" });
  assert.equal(parent.ok, true);
  const key = parent.data.created.key;
  assert.match(key, /^FEED-\d+$/);
  const child = as(linus, "create_task", { title: "Endpoints", assignee: "Grace", parent_task: key });
  assert.equal(child.ok, true, JSON.stringify(child.data));
  assert.equal(child.data.created.parent, key);
  const mine = as(by("Grace").id, "list_tasks", {});
  assert.deepEqual(mine.data.tasks.map((t: any) => t.title), ["Endpoints"]);
  const detail = as(linus, "get_task", { task: key });
  assert.equal(detail.data.subtasks[0].assignee, "Grace");
  // Grace cannot assign work to Victor (another branch), nor see or change his tasks.
  assert.equal(as(by("Grace").id, "create_task", { title: "x", assignee: "Victor" }).ok, false);
  const victorTask = as(by("Coco").id, "create_task", { title: "Slogan", assignee: "Victor" }).data.created.key;
  assert.equal(as(by("Grace").id, "get_task", { task: victorTask }).ok, false);
  assert.equal(as(by("Grace").id, "update_task", { task: victorTask, status: "done" }).ok, false);
});

test("a task assigned by the board cascades down the hierarchy and back up", async () => {
  const { org, by } = await makeOrg("Cascade");
  const t = (await call("POST", `/orgs/${org.id}/tasks`, { title: "Lancer la v1", assigneeId: by("Ada").id, priority: "high" })).json;
  assert.equal(t.key.endsWith("-1"), true);
  await until(() => store.getTask(t.id).status === "done", 15000);
  const all = store.listTasks(org.id);
  const linusTask = all.find((x) => x.assigneeId === by("Linus").id)!;
  const graceTask = all.find((x) => x.assigneeId === by("Grace").id)!;
  assert.equal(linusTask.parentId, t.id);
  assert.equal(graceTask.parentId, linusTask.id);
  assert.equal(graceTask.status, "done");
  assert.equal(linusTask.status, "done");
  await until(() => store.listRuns(org.id, { limit: 100 }).every((r) => r.status !== "running" && r.status !== "queued"));
  const runs = store.listRuns(org.id, { limit: 100 });
  assert.ok(runs.every((r) => r.status === "succeeded"), JSON.stringify(runs.map((r) => [r.status, r.error])));
  const adaRun = runs.find((r) => r.agentId === by("Ada").id && r.actions.some((a) => a.type === "create_task"))!;
  assert.ok(adaRun.actions.every((a) => a.ok));
  assert.ok(adaRun.usage && adaRun.usage.inputTokens > 0, "token usage recorded");
  const detail = store.getRunDetail(adaRun.id);
  assert.ok(detail.events.some((e) => e.kind === "tool" && e.text.startsWith("create_task")), "tool calls are logged");
  assert.match(detail.instructions, /OrchestrAI tools/);
});

test("board message wakes the agent, who answers", async () => {
  const { org, by } = await makeOrg("Chat");
  const ada = by("Ada").id;
  await call("POST", `/agents/${ada}/messages`, { body: "Quel est le plan ?" });
  await until(() => store.conversation(org.id, "board", ada).length === 2);
  const convs = (await call("GET", `/orgs/${org.id}/conversations`)).json;
  assert.equal(convs[0].unreadForBoard, 1);
  await call("GET", `/orgs/${org.id}/conversations/board/${ada}`);
  assert.equal((await call("GET", `/orgs/${org.id}/conversations`)).json[0].unreadForBoard, 0);
});

test("a message to an agent that is working is steered into its running turn", async () => {
  const { org, by } = await makeOrg("Steer");
  const ada = by("Ada").id;
  const run = (await call("POST", `/agents/${ada}/wake`, { reason: "point d'étape #slow" })).json;
  await until(() => !!store.getRunDetail(run.id).events.find((e) => e.kind === "command"));
  await call("POST", `/agents/${ada}/messages`, { body: "Change de priorité" });
  await until(() => store.getRun(run.id).status === "succeeded");
  await until(idle(ada));
  const done = store.getRun(run.id);
  assert.equal(done.steers, 1);
  assert.ok(store.getRunDetail(run.id).events.some((e) => e.kind === "steer" && e.text.includes("Change de priorité")));
  assert.equal(store.listRuns(org.id, { agentId: ada }).length, 1, "no extra heartbeat");
  const conv = store.conversation(org.id, "board", ada);
  assert.ok(conv[0].readAt, "delivered live");
  assert.match(conv[conv.length - 1].body, /Reçu en direct/);
});

test("persistent sessions keep the Codex thread across heartbeats; fresh ones do not", async () => {
  const { org, by } = await makeOrg("Sessions");
  const victor = by("Victor").id;
  await call("POST", `/agents/${victor}/wake`, {});
  await until(idle(victor));
  const first = store.getAgent(victor).session!;
  assert.ok(first.threadId);
  await call("POST", `/agents/${victor}/wake`, {});
  await until(idle(victor));
  const second = store.getAgent(victor).session!;
  assert.equal(second.threadId, first.threadId);
  assert.equal(second.turns, 2);
  assert.ok(second.contextWindow);
  const runs = store.listRuns(org.id, { agentId: victor });
  assert.ok(runs.every((r) => r.threadId === first.threadId));
  // A profile change starts a new conversation.
  await call("PATCH", `/agents/${victor}`, { personality: "Laconique." });
  await call("POST", `/agents/${victor}/wake`, {});
  await until(idle(victor));
  assert.notEqual(store.getAgent(victor).session!.threadId, first.threadId);
  // Reset, then fresh mode: no thread kept.
  assert.equal((await call("POST", `/agents/${victor}/session/reset`)).json.session, null);
  await call("PATCH", `/agents/${victor}`, { sessionMode: "fresh" });
  await call("POST", `/agents/${victor}/wake`, {});
  await until(idle(victor));
  assert.equal(store.getAgent(victor).session, null);
  assert.equal(store.listRuns(org.id, { agentId: victor })[0].status, "succeeded");
});

test("hiring goes through board approval", async () => {
  const { org, by } = await makeOrg("Hiring");
  await call("PATCH", `/orgs/${org.id}`, { paused: true });
  const r = as(by("Ada").id, "hire_agent", { name: "Marie", role: "Data scientist", personality: "Rigoureuse", reason: "besoin d'analyses" });
  assert.equal(r.ok, true);
  assert.equal(r.data.status, "pending_board_approval");
  const approvals = (await call("GET", `/orgs/${org.id}/approvals`)).json;
  assert.equal(approvals[0].status, "pending");
  assert.equal(approvals[0].type, "hire");
  await call("POST", `/approvals/${approvals[0].id}/approve`);
  const marie = store.resolveAgentRef(org.id, "marie");
  assert.ok(marie);
  assert.equal(marie!.reportsTo, by("Ada").id);
  assert.equal(as(by("Grace").id, "hire_agent", { name: "Bob", role: "x", reason: "y" }).ok, false);
});

test("sandbox escalations wait for the board in approval mode 'board'", async () => {
  const { org, by } = await makeOrg("Sandbox");
  const victor = by("Victor").id;
  // Autonomous (default): refused without asking.
  let run = (await call("POST", `/agents/${victor}/wake`, { reason: "#escalate" })).json;
  await until(idle(victor));
  assert.ok(store.getRunDetail(run.id).events.some((e) => e.text.includes("Décision du sandbox : decline")));
  // Board mode: an approval appears; approving it resumes the turn.
  await call("PATCH", `/orgs/${org.id}`, { approvalMode: "board" });
  run = (await call("POST", `/agents/${victor}/wake`, { reason: "#escalate" })).json;
  await until(() => store.listApprovals(org.id).some((a) => a.status === "pending"));
  const a = store.listApprovals(org.id).find((x) => x.status === "pending")!;
  assert.equal(a.type, "command");
  assert.equal(a.type === "command" && a.payload.command, "curl -sI https://example.com");
  assert.equal(a.runId, run.id);
  await call("POST", `/approvals/${a.id}/approve`);
  await until(idle(victor));
  assert.ok(store.getRunDetail(run.id).events.some((e) => e.text.includes("Décision du sandbox : accept")));
});

test("MCP endpoint serves the same tools to an external client, per agent token", async () => {
  const { org, by } = await makeOrg("Mcp");
  await call("PATCH", `/orgs/${org.id}`, { paused: true });
  const linus = by("Linus").id;
  assert.equal((await call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
  const { token, url } = (await call("GET", `/agents/${linus}/mcp`)).json;
  assert.match(url, /\/mcp$/);
  const auth = { authorization: `Bearer ${token}` };
  const init = await call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, auth);
  assert.equal(init.json.result.protocolVersion, "2025-06-18");
  assert.equal((await call("POST", "/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, auth)).status, 202);
  const list = await call("POST", "/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list" }, auth);
  assert.ok(list.json.result.tools.some((t: any) => t.name === "send_message" && t.inputSchema.required.includes("to")));
  const res = await call("POST", "/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "create_task", arguments: { title: "Via MCP", assignee: "Grace" } } }, auth);
  assert.equal(res.json.result.isError, false);
  const t = store.listTasks(org.id).find((x) => x.title === "Via MCP")!;
  assert.equal(t.createdBy, linus);
  const denied = await call("POST", "/mcp", { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "send_message", arguments: { to: "Victor", body: "hi" } } }, auth);
  assert.equal(denied.json.result.isError, true);
  const rotated = (await call("POST", `/agents/${linus}/mcp/rotate`)).json.token;
  assert.notEqual(rotated, token);
  assert.equal((await call("POST", "/mcp", { jsonrpc: "2.0", id: 5, method: "ping" }, auth)).status, 401);
});

test("system info, models and the device-code login go through the app-server", async () => {
  const sys = (await call("GET", "/system")).json;
  assert.equal(sys.codex.simulation, true);
  assert.equal(sys.codex.state, "ready");
  assert.equal(sys.codex.account.email, "simulation@orchestrai.local");
  assert.equal(sys.codex.rateLimits.primary.usedPercent, 12);
  const models = (await call("GET", "/codex/models")).json;
  assert.equal(models[0].id, "sim-large");
  assert.deepEqual(models[0].efforts, ["low", "medium", "high"]);

  // Logged out: heartbeats wait in the queue instead of failing.
  const { org, by } = await makeOrg("Login");
  await call("POST", "/codex/logout");
  assert.equal((await call("GET", "/system")).json.codex.account, null);
  const coco = by("Coco").id;
  const run = (await call("POST", `/agents/${coco}/wake`, {})).json;
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(store.getRun(run.id).status, "queued");
  const login = (await call("POST", "/codex/login")).json;
  assert.equal(login.userCode, "SIMU-LATE");
  assert.match(login.verificationUrl, /^https:\/\//);
  await until(() => store.getRun(run.id).status === "succeeded", 8000);
  assert.ok(codex.account);
  assert.equal(org.networkAccess, false);
});

test("hourly run cap stops wake loops; org pause stops everything", async () => {
  const { org, by } = await makeOrg("Loops");
  await call("PATCH", `/orgs/${org.id}`, { maxRunsPerAgentPerHour: 2 });
  const id = by("Victor").id;
  for (let i = 0; i < 5; i++) {
    wake(id, "message", `ping ${i}`);
    await until(idle(id));
  }
  assert.equal(store.listRuns(org.id, { agentId: id }).length, 2);
  await call("PATCH", `/orgs/${org.id}`, { paused: true });
  assert.equal(wake(by("Ada").id, "message", "x"), null);
});

test("org chart edits reject cycles", async () => {
  const { by } = await makeOrg("Cycles");
  const res = await call("PATCH", `/agents/${by("Ada").id}`, { reportsTo: by("Grace").id });
  assert.equal(res.status, 400);
});
