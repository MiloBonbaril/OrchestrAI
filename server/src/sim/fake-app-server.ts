// A scripted stand-in for `codex app-server` (ORCHESTRAI_FAKE_CODEX=1). It
// speaks the same JSON-RPC protocol over stdio and plays every agent with a
// tiny rule set that acts only through the OrchestrAI tools, exactly like a
// real model would: tests and demos exercise the whole stack without quota.
//
// Standalone on purpose (no imports from the server): it runs as a child
// process, like Codex.

import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const DELAY = Number(process.env.ORCHESTRAI_FAKE_DELAY_MS ?? 400);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Json = any;
let nextId = 1;
const pending = new Map<number, (v: Json) => void>();
const send = (m: Json) => process.stdout.write(JSON.stringify(m) + "\n");
const notify = (method: string, params: Json) => send({ method, params });
const request = (method: string, params: Json) =>
  new Promise<Json>((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    send({ id, method, params });
  });

let account: Json = process.env.ORCHESTRAI_FAKE_LOGGED_OUT === "1" ? null : { type: "chatgpt", email: "simulation@orchestrai.local", planType: "pro" };
const now = () => Math.floor(Date.now() / 1000);

interface Turn {
  id: string;
  steers: string[];
  interrupted: boolean;
}
const threads = new Map<string, { turn: Turn | null; tokens: number }>();

class RpcErr extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const MODELS = [
  { model: "sim-large", displayName: "Simulation Large", description: "Agent scripté (aucun quota consommé).", efforts: ["low", "medium", "high"], isDefault: true },
  { model: "sim-mini", displayName: "Simulation Mini", description: "Le même, en plus pressé.", efforts: ["low", "medium"], isDefault: false },
];

async function handle(method: string, p: Json): Promise<Json> {
  switch (method) {
    case "initialize":
      return { userAgent: "orchestrai/0.0.0-simulation (OrchestrAI simulation)", codexHome: "/tmp/orchestrai-sim", platformFamily: "unix", platformOs: "linux" };
    case "account/read":
      return { account, requiresOpenaiAuth: true, workspaceRouting: null };
    case "account/rateLimits/read":
      return {
        rateLimits: {
          limitId: "codex",
          primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: now() + 3 * 3600 },
          secondary: { usedPercent: 31, windowDurationMins: 10080, resetsAt: now() + 4 * 86400 },
          rateLimitReachedType: null,
        },
      };
    case "account/login/start": {
      const loginId = randomUUID();
      setTimeout(() => {
        account = { type: "chatgpt", email: "simulation@orchestrai.local", planType: "pro" };
        notify("account/login/completed", { loginId, success: true, error: null });
        notify("account/updated", { authMode: "chatgpt", planType: "pro" });
      }, 3000);
      return { type: "chatgptDeviceCode", loginId, verificationUrl: "https://auth.openai.com/codex/device", userCode: "SIMU-LATE" };
    }
    case "account/login/cancel":
      return {};
    case "account/logout":
      account = null;
      return {};
    case "model/list":
      return {
        data: MODELS.map((m) => ({
          id: m.model,
          model: m.model,
          displayName: m.displayName,
          description: m.description,
          hidden: false,
          supportedReasoningEfforts: m.efforts.map((e) => ({ reasoningEffort: e, description: e })),
          defaultReasoningEffort: "medium",
          isDefault: m.isDefault,
        })),
        nextCursor: null,
      };
    case "thread/start": {
      const id = randomUUID();
      threads.set(id, { turn: null, tokens: 0 });
      notify("thread/started", { thread: { id } });
      return { thread: { id, turns: [] }, model: p.model ?? "sim-large" };
    }
    case "thread/resume":
      if (!threads.has(p.threadId)) throw new RpcErr(-32600, `thread not found: ${p.threadId}`);
      return { thread: { id: p.threadId, turns: [] }, model: p.model ?? "sim-large" };
    case "turn/start": {
      const t = threads.get(p.threadId);
      if (!t) throw new RpcErr(-32600, "thread not found");
      if (!account) throw new RpcErr(-32600, "not logged in");
      const turn: Turn = { id: randomUUID(), steers: [], interrupted: false };
      t.turn = turn;
      const text = (p.input ?? []).map((i: Json) => i.text ?? "").join("\n");
      setTimeout(() => simulate(p.threadId, turn, text).catch((e) => console.error("[sim]", e)), 0);
      return { turn: { id: turn.id, items: [], status: "inProgress", error: null } };
    }
    case "turn/steer": {
      const turn = threads.get(p.threadId)?.turn;
      if (!turn || turn.id !== p.expectedTurnId) throw new RpcErr(-32600, "no active turn");
      turn.steers.push((p.input ?? []).map((i: Json) => i.text ?? "").join("\n"));
      return { turnId: turn.id };
    }
    case "turn/interrupt": {
      const turn = threads.get(p.threadId)?.turn;
      if (turn && turn.id === p.turnId) turn.interrupted = true;
      return {};
    }
    default:
      throw new RpcErr(-32601, `method not supported by the simulation: ${method}`);
  }
}

async function simulate(threadId: string, turn: Turn, input: string): Promise<void> {
  const base = { threadId, turnId: turn.id };
  const thread = threads.get(threadId)!;
  let n = 0;
  const say = (text: string) => {
    const item = { type: "agentMessage", id: `msg_${++n}`, text, phase: null, memoryCitation: null, delivery: null, questions: null };
    notify("item/started", { ...base, item: { ...item, text: "" } });
    for (const w of text.split(/(?<= )/)) notify("item/agentMessage/delta", { ...base, itemId: item.id, delta: w });
    notify("item/completed", { ...base, item, completedAtMs: Date.now() });
  };
  const tool = async (name: string, args: Json): Promise<Json> => {
    const callId = `call_${++n}`;
    const item = { type: "dynamicToolCall", id: callId, namespace: null, tool: name, arguments: args, status: "inProgress", contentItems: null, success: null, durationMs: null };
    notify("item/started", { ...base, item });
    const res = await request("item/tool/call", { ...base, callId, namespace: null, tool: name, arguments: args });
    notify("item/completed", { ...base, item: { ...item, status: "completed", contentItems: res.contentItems, success: res.success }, completedAtMs: Date.now() });
    try {
      return JSON.parse(res.contentItems?.[0]?.text ?? "{}");
    } catch {
      return {};
    }
  };
  const step = async () => {
    await sleep(DELAY);
    return turn.interrupted;
  };
  const end = (status: "completed" | "interrupted") => {
    thread.tokens += 1500;
    notify("thread/tokenUsage/updated", {
      ...base,
      tokenUsage: {
        total: { totalTokens: thread.tokens, inputTokens: thread.tokens * 0.8, cachedInputTokens: thread.tokens * 0.5, cacheWriteInputTokens: 0, outputTokens: thread.tokens * 0.2, reasoningOutputTokens: 0 },
        last: { totalTokens: 1500, inputTokens: 1200, cachedInputTokens: 750, cacheWriteInputTokens: 0, outputTokens: 300, reasoningOutputTokens: 0 },
        modelContextWindow: 200000,
      },
    });
    notify("turn/completed", { threadId, turn: { id: turn.id, items: [], status, error: null, startedAt: null, completedAt: now(), durationMs: null } });
    thread.turn = null;
  };

  notify("turn/started", { threadId, turn: { id: turn.id, items: [], status: "inProgress", error: null } });
  if (await step()) return end("interrupted");
  const me = await tool("whoami", {});
  const name = me.you?.name ?? "?";
  say(`(simulation) ${name} examine sa situation.`);
  const manager: string = typeof me.manager === "string" ? "board" : me.manager?.name;
  const managerLabel = manager === "board" ? "the Board" : manager;
  let actions = 0;

  // Answer the manager (never peers or reports: simulated agents must not ping-pong forever).
  const from = [...input.matchAll(/^### From (.+?) ·/gm)].map((m) => m[1]);
  if (from.includes(managerLabel)) {
    const body = input.split(`### From ${managerLabel}`)[1]?.split("\n").slice(1).join(" ").trim().slice(0, 60) ?? "";
    await tool("send_message", { to: manager, body: `Bien reçu : « ${body} »` });
    actions++;
  }

  notify("item/started", { ...base, item: { type: "commandExecution", id: `cmd_${++n}`, command: "/bin/bash -lc 'cat NOTES.md'", status: "inProgress" } });
  notify("item/completed", { ...base, item: { type: "commandExecution", id: `cmd_${n}`, command: "cat NOTES.md", status: "completed", aggregatedOutput: `# Notes de ${name}`, exitCode: 0 }, completedAtMs: Date.now() });

  // "#escalate" in the wake reason: ask to run a command outside the sandbox.
  if (input.includes("#escalate")) {
    const r = await request("item/commandExecution/requestApproval", {
      ...base, itemId: `cmd_${++n}`, startedAtMs: Date.now(), kind: "sandboxEscalation",
      command: "curl -sI https://example.com", cwd: "/tmp", reason: "vérifier que le site répond",
    });
    say(`Décision du sandbox : ${r.decision}`);
  }

  // "#slow" in the wake reason: keep working a while so the board can steer us.
  if (input.includes("#slow")) {
    for (let i = 0; i < 60 && !turn.steers.length && !turn.interrupted; i++) await sleep(50);
  }
  if (await step()) return end("interrupted");

  const { tasks = [] } = await tool("list_tasks", { scope: "mine" });
  const task = tasks.find((t: Json) => !["in_review", "done", "cancelled"].includes(t.status));
  if (task) {
    const reports = me.direct_reports ?? [];
    if (reports.length && !task.subtasks) {
      await tool("create_task", { title: `Sous-partie de ${task.key}`, description: task.title, assignee: reports[0].name, parent_task: task.key, priority: "medium" });
      await tool("update_task", { task: task.key, status: "in_progress", comment: "Je délègue une partie à mon équipe." });
      actions += 2;
    } else if (!task.subtasks?.some((s: Json) => s.status !== "done")) {
      await tool("update_task", { task: task.key, status: "done", comment: "Travail terminé (simulation)." });
      actions++;
    }
  }
  if (await step()) return end("interrupted");

  for (const s of turn.steers) {
    const m = s.match(/New message from (.+?):\n([\s\S]*)/);
    if (m && m[1] === managerLabel) {
      await tool("send_message", { to: manager, body: `Reçu en direct : « ${m[2].trim().slice(0, 60)} »` });
      actions++;
    }
  }
  say(`${name} : ${actions} action(s) en simulation${turn.steers.length ? `, ${turn.steers.length} message(s) reçu(s) en cours de route` : ""}.`);
  end("completed");
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method && msg.id !== undefined) {
    handle(msg.method, msg.params ?? {})
      .then((result) => send({ id: msg.id, result }))
      .catch((e: Error) => send({ id: msg.id, error: { code: e instanceof RpcErr ? e.code : -32000, message: e.message } }));
  } else if (msg.id !== undefined && pending.has(msg.id)) {
    pending.get(msg.id)!(msg.error ? { success: false, contentItems: [{ type: "inputText", text: JSON.stringify({ ok: false, error: msg.error.message }) }] } : msg.result);
    pending.delete(msg.id);
  }
});
