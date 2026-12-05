import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ORCHESTRAI_DATA = mkdtempSync(join(tmpdir(), "orchestrai-test-"));
process.env.ORCHESTRAI_DB = ":memory:";
process.env.ORCHESTRAI_FAKE_CODEX = "1";
process.env.ORCHESTRAI_FAKE_DELAY_MS = "5";

const { app } = await import("../src/app.ts");
const store = await import("../src/store.ts");
const { applyActions } = await import("../src/actions.ts");

const call = async (method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
};

const blank = { to: null, task: null, title: null, body: null, status: null, priority: null, assignee: null, agent: null, name: null, role: null, personality: null, instructions: null, parent_task: null };

async function until(pred: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function makeOrg(name: string) {
  const org = (await call("POST", "/orgs", { name, mission: "Construire un produit génial" })).json;
  const agents = (await call("POST", `/orgs/${org.id}/template`, { template: "startup" })).json;
  const by = (n: string) => agents.find((a: any) => a.name === n);
  return { org, by };
}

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

test("agents can only message manager, peers and reports", async () => {
  const { by } = await makeOrg("Messaging");
  const grace = store.getAgent(by("Grace").id);
  const res = applyActions(grace, [
    { ...blank, type: "send_message", to: "Ada", body: "salut patronne" },
    { ...blank, type: "send_message", to: "Linus", body: "j'ai fini" },
    { ...blank, type: "send_message", to: "board", body: "coucou" },
    { ...blank, type: "send_message", to: "Victor", body: "hello" },
  ]);
  assert.deepEqual(res.map((r) => r.ok), [false, true, false, false]);
  const ada = store.getAgent(by("Ada").id);
  assert.equal(applyActions(ada, [{ ...blank, type: "send_message", to: "board", body: "rapport" }])[0].ok, true);
});

test("only managers (of the subtree) can edit name and personality", async () => {
  const { by } = await makeOrg("Profiles");
  const linus = store.getAgent(by("Linus").id);
  const ok = applyActions(linus, [{ ...blank, type: "update_agent", agent: "Grace", name: "Hopper", personality: "Pirate du code" }]);
  assert.equal(ok[0].ok, true, ok[0].detail);
  assert.equal(store.getAgent(by("Grace").id).name, "Hopper");
  assert.equal(store.getAgent(by("Grace").id).personality, "Pirate du code");
  const ada = store.getAgent(by("Ada").id);
  assert.equal(applyActions(ada, [{ ...blank, type: "update_agent", agent: "Hopper", role: "Lead dev" }])[0].ok, true, "grand-manager can edit");
  const coco = store.getAgent(by("Coco").id);
  assert.equal(applyActions(coco, [{ ...blank, type: "update_agent", agent: "Hopper", name: "X" }])[0].ok, false);
  const grace = store.getAgent(by("Grace").id);
  assert.equal(applyActions(grace, [{ ...blank, type: "update_agent", agent: "Linus", name: "Boss" }])[0].ok, false);
});

test("a task assigned by the board cascades down the hierarchy and back up", async () => {
  const { org, by } = await makeOrg("Cascade");
  const t = (await call("POST", `/orgs/${org.id}/tasks`, { title: "Lancer la v1", assigneeId: by("Ada").id, priority: "high" })).json;
  assert.equal(t.key.endsWith("-1"), true);
  await until(() => store.getTask(t.id).status === "done", 8000);
  const all = store.listTasks(org.id);
  const linusTask = all.find((x) => x.assigneeId === by("Linus").id)!;
  const graceTask = all.find((x) => x.assigneeId === by("Grace").id)!;
  assert.equal(linusTask.parentId, t.id);
  assert.equal(graceTask.parentId, linusTask.id);
  assert.equal(graceTask.status, "done");
  assert.equal(linusTask.status, "done");
  const runs = store.listRuns(org.id, { limit: 100 });
  assert.ok(runs.every((r) => r.status === "succeeded"), JSON.stringify(runs.map((r) => [r.status, r.error])));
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

test("hiring goes through board approval", async () => {
  const { org, by } = await makeOrg("Hiring");
  const ada = store.getAgent(by("Ada").id);
  const r = applyActions(ada, [{ ...blank, type: "hire_agent", name: "Marie", role: "Data scientist", personality: "Rigoureuse", body: "besoin d'analyses" }]);
  assert.equal(r[0].ok, true);
  const approvals = (await call("GET", `/orgs/${org.id}/approvals`)).json;
  assert.equal(approvals[0].status, "pending");
  await call("POST", `/approvals/${approvals[0].id}/approve`);
  const marie = store.resolveAgentRef(org.id, "marie");
  assert.ok(marie);
  assert.equal(marie!.reportsTo, ada.id);
  const grace = store.getAgent(by("Grace").id);
  assert.equal(applyActions(grace, [{ ...blank, type: "hire_agent", name: "Bob", role: "x" }])[0].ok, false);
});

test("hourly run cap stops wake loops; org pause stops everything", async () => {
  const { org, by } = await makeOrg("Loops");
  await call("PATCH", `/orgs/${org.id}`, { maxRunsPerAgentPerHour: 2 });
  const { wake } = await import("../src/scheduler.ts");
  const id = by("Victor").id;
  for (let i = 0; i < 5; i++) {
    wake(id, "message", `ping ${i}`);
    await until(() => !store.hasPendingRun(id) && store.getAgent(id).status !== "running");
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
