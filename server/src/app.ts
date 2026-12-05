import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { LiveEvent } from "../../shared/types.ts";
import * as store from "./store.ts";
import { BOARD, HttpError } from "./store.ts";
import { subscribe } from "./bus.ts";
import { wake, cancelRun, pump } from "./scheduler.ts";
import { onComment, onMessage, onTaskChanged } from "./triggers.ts";
import { seedTemplate } from "./templates.ts";
import { systemInfo } from "./codex.ts";

export const app = new Hono();
const api = new Hono();

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as any);
  if (err instanceof SyntaxError) return c.json({ error: "JSON invalide" }, 400);
  console.error(err);
  return c.json({ error: (err as Error).message ?? "erreur interne" }, 500);
});

const body = async (c: any): Promise<Record<string, any>> => {
  const text = await c.req.text();
  return text ? JSON.parse(text) : {};
};

// ---------- system ----------
api.get("/system", async (c) => c.json(await systemInfo()));

// ---------- orgs ----------
api.get("/orgs", (c) => c.json(store.listOrgs()));
api.post("/orgs", async (c) => c.json(store.createOrg((await body(c)) as any), 201));
api.get("/orgs/:orgId", (c) => c.json(store.getOrg(c.req.param("orgId"))));
api.patch("/orgs/:orgId", async (c) => {
  const org = store.updateOrg(c.req.param("orgId"), await body(c));
  if (!org.paused) pump();
  return c.json(org);
});
api.delete("/orgs/:orgId", (c) => {
  store.deleteOrg(c.req.param("orgId"));
  return c.json({ ok: true });
});
api.get("/orgs/:orgId/stats", (c) => c.json(store.orgStats(store.getOrg(c.req.param("orgId")).id)));
api.post("/orgs/:orgId/template", async (c) => {
  const { template } = await body(c);
  try {
    return c.json(seedTemplate(store.getOrg(c.req.param("orgId")).id, String(template)), 201);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
});

// ---------- agents ----------
api.get("/orgs/:orgId/agents", (c) => c.json(store.listAgents(c.req.param("orgId"))));
api.post("/orgs/:orgId/agents", async (c) => c.json(store.createAgent(c.req.param("orgId"), await body(c)), 201));
api.get("/agents/:id", (c) => c.json(store.getAgent(c.req.param("id"))));
api.patch("/agents/:id", async (c) => {
  const patch = await body(c);
  delete patch.status; // status is owned by the scheduler; use pause/resume
  return c.json(store.updateAgent(c.req.param("id"), patch));
});
api.delete("/agents/:id", (c) => {
  const id = c.req.param("id");
  for (const r of store.listRuns(store.getAgent(id).orgId, { agentId: id, limit: 500 }))
    if (r.status === "queued" || r.status === "running") cancelRun(r.id);
  store.deleteAgent(id);
  return c.json({ ok: true });
});
api.post("/agents/:id/wake", async (c) => {
  const agent = store.getAgent(c.req.param("id"));
  if (agent.status === "paused") throw new HttpError(409, "agent en pause");
  if (store.getOrg(agent.orgId).paused) throw new HttpError(409, "organisation en pause");
  const { reason } = await body(c);
  const run = wake(agent.id, "manual", reason?.trim() || "réveil manuel par le board");
  if (!run) throw new HttpError(429, "réveil refusé");
  return c.json(run, 202);
});
api.post("/agents/:id/pause", (c) => {
  const id = c.req.param("id");
  for (const r of store.listRuns(store.getAgent(id).orgId, { agentId: id, limit: 50 }))
    if (r.status === "queued") cancelRun(r.id);
  store.setAgentStatus(id, "paused");
  store.logActivity(store.getAgent(id).orgId, BOARD, "agent.paused", "agent", id, store.getAgent(id).name);
  return c.json(store.getAgent(id));
});
api.post("/agents/:id/resume", (c) => {
  const id = c.req.param("id");
  if (store.getAgent(id).status === "paused") store.setAgentStatus(id, "idle");
  store.logActivity(store.getAgent(id).orgId, BOARD, "agent.resumed", "agent", id, store.getAgent(id).name);
  pump();
  return c.json(store.getAgent(id));
});
api.get("/agents/:id/contacts", (c) => c.json(store.contactsOf(store.getAgent(c.req.param("id")))));
api.post("/agents/:id/messages", async (c) => {
  const agent = store.getAgent(c.req.param("id"));
  const m = store.sendMessage(agent.orgId, BOARD, agent.id, (await body(c)).body);
  onMessage(m);
  return c.json(m, 201);
});

// ---------- tasks ----------
api.get("/orgs/:orgId/tasks", (c) =>
  c.json(store.listTasks(c.req.param("orgId"), {
    status: c.req.query("status") || undefined,
    assigneeId: c.req.query("assigneeId") || undefined,
    parentId: c.req.query("parentId") || undefined,
  })),
);
api.post("/orgs/:orgId/tasks", async (c) => {
  const t = store.createTask(c.req.param("orgId"), (await body(c)) as any, BOARD);
  onTaskChanged(null, t, BOARD);
  return c.json(t, 201);
});
api.get("/tasks/:id", (c) => c.json(store.getTaskDetail(c.req.param("id"))));
api.patch("/tasks/:id", async (c) => {
  const before = store.getTask(c.req.param("id"));
  const after = store.updateTask(before.id, await body(c), BOARD);
  onTaskChanged(before, after, BOARD);
  return c.json(after);
});
api.delete("/tasks/:id", (c) => {
  store.deleteTask(c.req.param("id"));
  return c.json({ ok: true });
});
api.post("/tasks/:id/comments", async (c) => {
  const t = store.getTask(c.req.param("id"));
  const comment = store.addComment(t.id, BOARD, (await body(c)).body);
  onComment(t, comment);
  return c.json(comment, 201);
});

// ---------- messages ----------
api.get("/orgs/:orgId/conversations", (c) => c.json(store.listConversations(c.req.param("orgId"))));
api.get("/orgs/:orgId/conversations/:a/:b", (c) => {
  const { orgId, a, b } = c.req.param();
  if (a === BOARD) store.markBoardRead(orgId, b);
  if (b === BOARD) store.markBoardRead(orgId, a);
  return c.json(store.conversation(orgId, a, b));
});

// ---------- runs ----------
api.get("/orgs/:orgId/runs", (c) =>
  c.json(store.listRuns(c.req.param("orgId"), {
    agentId: c.req.query("agentId") || undefined,
    limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
  })),
);
api.get("/runs/:id", (c) => c.json(store.getRunDetail(c.req.param("id"))));
api.post("/runs/:id/cancel", (c) => c.json(cancelRun(c.req.param("id"))));

// ---------- activity & approvals ----------
api.get("/orgs/:orgId/activity", (c) => c.json(store.listActivity(c.req.param("orgId"), Number(c.req.query("limit") ?? 100))));
api.get("/orgs/:orgId/approvals", (c) => c.json(store.listApprovals(c.req.param("orgId"))));
api.post("/approvals/:id/approve", (c) => {
  const a = store.setApprovalStatus(c.req.param("id"), "approved");
  const hired = store.createAgent(a.orgId, a.payload, a.requestedBy);
  wake(a.requestedBy, "approval", `le board a approuvé le recrutement de ${hired.name}`);
  return c.json(a);
});
api.post("/approvals/:id/reject", (c) => {
  const a = store.setApprovalStatus(c.req.param("id"), "rejected");
  wake(a.requestedBy, "approval", `le board a refusé le recrutement de ${a.payload.name}`);
  return c.json(a);
});

// ---------- live events ----------
api.get("/events", (c) => {
  const orgId = c.req.query("orgId");
  return streamSSE(c, async (stream) => {
    const queue: LiveEvent[] = [];
    let wakeUp: (() => void) | null = null;
    const unsub = subscribe((e) => {
      if (orgId && e.orgId !== orgId) return;
      queue.push(e);
      wakeUp?.();
    });
    stream.onAbort(() => {
      unsub();
      wakeUp?.();
    });
    await stream.writeSSE({ event: "ready", data: "{}" });
    while (!stream.aborted) {
      if (!queue.length) {
        await new Promise<void>((r) => {
          wakeUp = r;
          setTimeout(r, 15_000); // keep-alive
        });
        wakeUp = null;
        if (!queue.length && !stream.aborted) await stream.write(": ping\n\n");
        continue;
      }
      const e = queue.shift()!;
      await stream.writeSSE({ event: "update", data: JSON.stringify(e) });
    }
    unsub();
  });
});

api.all("*", (c) => c.json({ error: "route inconnue" }, 404));
app.route("/api", api);
