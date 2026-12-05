// Executes one heartbeat: builds the prompt, runs `codex exec` in the agent's
// workspace (on the operator's ChatGPT/Codex subscription), streams its JSONL
// events into the run log, then applies the structured actions it returns.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { RunEvent } from "../../shared/types.ts";
import { config } from "./config.ts";
import * as store from "./store.ts";
import { buildPrompt } from "./prompt.ts";
import { RESULT_SCHEMA, applyActions, parseResult, type AgentResult } from "./actions.ts";
import { fakeCodex } from "./fake.ts";

const procs = new Map<string, ChildProcess>();
const cancelled = new Set<string>();

export function workspaceOf(orgId: string, agentId: string) {
  const orgDir = join(config.workspacesDir, orgId);
  return { workspace: join(orgDir, "agents", agentId), sharedDir: join(orgDir, "shared"), runDir: join(orgDir, "runs") };
}

export function killRun(runId: string): void {
  cancelled.add(runId);
  const p = procs.get(runId);
  if (p && p.exitCode === null) {
    p.kill("SIGTERM");
    setTimeout(() => p.exitCode === null && p.kill("SIGKILL"), 5000).unref();
  }
}

export async function executeRun(runId: string): Promise<void> {
  const run = store.getRun(runId);
  if (run.status !== "queued") return;
  const agent = store.getAgent(run.agentId);
  const { workspace, sharedDir, runDir } = workspaceOf(agent.orgId, agent.id);
  for (const d of [workspace, sharedDir, runDir]) mkdirSync(d, { recursive: true });
  const notes = join(workspace, "NOTES.md");
  if (!existsSync(notes)) writeFileSync(notes, `# Notes de ${agent.name}\n\n(mémoire persistante entre deux réveils)\n`);

  const unread = store.unreadFor(agent.id);
  const prompt = buildPrompt({ agent, run, unread, workspace, sharedDir });
  store.markRead(unread.map((m) => m.id));

  const startedAt = store.now();
  store.updateRun(runId, { status: "running", startedAt, prompt });
  store.setAgentStatus(agent.id, "running", { lastRunAt: startedAt });

  const ev = (kind: RunEvent["kind"], text: string) => store.addRunEvent(runId, agent.orgId, kind, text);
  let usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } | null = null;

  let result: AgentResult | null = null;
  let error: string | null = null;
  try {
    if (config.fakeCodex) {
      result = await fakeCodex(agent, prompt, ev);
    } else {
      const out = await runCodex(runId, agent, prompt, workspace, sharedDir, runDir, ev, (u) => (usage = u),
        (threadId) => store.updateRun(runId, { threadId }));
      result = parseResult(out);
    }
  } catch (e) {
    error = cancelled.has(runId) ? "annulée par le board" : (e as Error).message;
  }

  if (result) {
    if (result.summary) ev("info", `Résumé : ${result.summary}`);
    const applied = applyActions(agent, result.actions ?? []);
    for (const a of applied) ev(a.ok ? "info" : "error", `${a.ok ? "✓" : "✗"} ${a.type} — ${a.detail}`);
    store.updateRun(runId, { status: "succeeded", summary: result.summary, actions: applied, usage: usage ?? undefined, finishedAt: store.now() });
    store.logActivity(agent.orgId, agent.id, "run.finished", "run", runId, result.summary);
  } else {
    const status = cancelled.has(runId) ? "cancelled" : "failed";
    ev("error", error ?? "échec inconnu");
    store.updateRun(runId, { status, error: error ?? "échec inconnu", usage: usage ?? undefined, finishedAt: store.now() });
    if (status === "failed") store.logActivity(agent.orgId, "system", "run.failed", "run", runId, `${agent.name} : ${error}`);
  }
  cancelled.delete(runId);

  const fresh = store.findAgent(agent.id);
  if (fresh && fresh.status !== "paused") {
    const next = store.hasPendingRun(agent.id) ? "queued" : result ? "idle" : "error";
    store.setAgentStatus(agent.id, next);
  }
}

function runCodex(
  runId: string,
  agent: { model: string | null; reasoningEffort: string | null },
  prompt: string,
  workspace: string,
  sharedDir: string,
  runDir: string,
  ev: (kind: RunEvent["kind"], text: string) => void,
  onUsage: (u: { inputTokens: number; cachedInputTokens: number; outputTokens: number }) => void,
  onThread: (id: string) => void,
): Promise<string> {
  const schemaPath = join(runDir, "result.schema.json");
  writeFileSync(schemaPath, JSON.stringify(RESULT_SCHEMA));
  const lastPath = join(runDir, `${runId}.last.json`);

  const args = [
    "exec", "--json", "--skip-git-repo-check", "--ephemeral",
    "-s", "workspace-write",
    "-C", workspace,
    "--add-dir", sharedDir,
    "--output-schema", schemaPath,
    "-o", lastPath,
    "-c", 'approval_policy="never"',
  ];
  if (config.network) args.push("-c", "sandbox_workspace_write.network_access=true");
  if (agent.model) args.push("-m", agent.model);
  if (agent.reasoningEffort) args.push("-c", `model_reasoning_effort="${agent.reasoningEffort}"`);
  args.push("-");

  return new Promise((resolve, reject) => {
    const child = spawn(config.codexBin, args, { cwd: workspace, stdio: ["pipe", "pipe", "pipe"], env: process.env });
    procs.set(runId, child);
    const timer = setTimeout(() => {
      ev("error", `délai dépassé (${config.runTimeoutMs / 60000} min), arrêt de Codex`);
      child.kill("SIGTERM");
    }, config.runTimeoutMs);

    let buf = "";
    let stderr = "";
    let lastAgentMessage = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = handleEvent(JSON.parse(line), ev, onUsage, onThread);
          if (msg !== null) lastAgentMessage = msg;
        } catch {
          ev("info", line.slice(0, 2000));
        }
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c: string) => (stderr = (stderr + c).slice(-8000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      procs.delete(runId);
      reject(new Error(`impossible de lancer codex (${config.codexBin}) : ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      procs.delete(runId);
      let final = "";
      try {
        final = readFileSync(lastPath, "utf8");
        rmSync(lastPath, { force: true });
      } catch {
        final = lastAgentMessage;
      }
      if (code === 0 && final.trim()) return resolve(final);
      const tail = stderr.split("\n").filter((l) => l.trim() && !/skills scan|traversal limit/.test(l)).slice(-6).join("\n");
      reject(new Error(`codex s'est terminé avec le code ${code}${tail ? ` :\n${tail}` : ""}`));
    });
    child.stdin.end(prompt);
  });
}

/** Maps one codex JSONL event to a run event. Returns the agent message text when there is one. */
function handleEvent(
  e: any,
  ev: (kind: RunEvent["kind"], text: string) => void,
  onUsage: (u: { inputTokens: number; cachedInputTokens: number; outputTokens: number }) => void,
  onThread: (id: string) => void,
): string | null {
  switch (e.type) {
    case "thread.started":
      onThread(e.thread_id);
      return null;
    case "turn.completed":
      if (e.usage) onUsage({
        inputTokens: e.usage.input_tokens ?? 0,
        cachedInputTokens: e.usage.cached_input_tokens ?? 0,
        outputTokens: (e.usage.output_tokens ?? 0) + (e.usage.reasoning_output_tokens ?? 0),
      });
      return null;
    case "turn.failed":
      ev("error", e.error?.message ?? "tour échoué");
      return null;
    case "error":
      ev("error", e.message ?? JSON.stringify(e));
      return null;
    case "item.started": {
      const it = e.item;
      if (it?.type === "command_execution") ev("command", `$ ${stripShell(it.command)}`);
      return null;
    }
    case "item.completed": {
      const it = e.item ?? {};
      switch (it.type) {
        case "agent_message":
          ev("agent_message", it.text ?? "");
          return it.text ?? "";
        case "reasoning":
          if (it.text) ev("reasoning", it.text);
          return null;
        case "command_execution": {
          const out = String(it.aggregated_output ?? "").trim();
          ev("command", `↳ code ${it.exit_code ?? "?"}${out ? `\n${out.length > 4000 ? out.slice(0, 1500) + "\n…\n" + out.slice(-2000) : out}` : ""}`);
          return null;
        }
        case "file_change":
          ev("file_change", (it.changes ?? []).map((c: any) => `${c.kind ?? "edit"} ${c.path}`).join("\n") || "fichiers modifiés");
          return null;
        case "mcp_tool_call":
          ev("tool", `${it.server ?? ""}.${it.tool ?? ""} ${it.status ?? ""}`);
          return null;
        case "web_search":
          ev("tool", `recherche web : ${it.query ?? ""}`);
          return null;
        case "todo_list":
          ev("info", (it.items ?? []).map((t: any) => `${t.completed ? "☑" : "☐"} ${t.text}`).join("\n"));
          return null;
        case "error":
          ev("error", it.message ?? "erreur");
          return null;
        default:
          return null;
      }
    }
    default:
      return null;
  }
}

function stripShell(cmd: unknown): string {
  const s = String(cmd ?? "");
  const m = s.match(/^\S+\s+-l?c\s+(['"])([\s\S]*)\1$/);
  return m ? m[2] : s;
}
