import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
const dataDir = resolve(process.env.ORCHESTRAI_DATA ?? resolve(root, "data"));
const env = process.env;

/** Codex CLI to drive: $CODEX_BIN, else the version pinned in server/package.json, else `codex` from PATH. */
function resolveCodexBin(): string {
  if (env.CODEX_BIN) return env.CODEX_BIN;
  const pinned = resolve(root, "server", "node_modules", ".bin", "codex");
  return existsSync(pinned) ? pinned : "codex";
}

const version = (() => {
  try {
    return JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version as string;
  } catch {
    return "0.0.0";
  }
})();

const port = Number(env.PORT ?? 4317);
const host = env.HOST ?? "127.0.0.1";

export const config = {
  version,
  root,
  dataDir,
  dbPath: env.ORCHESTRAI_DB ?? resolve(dataDir, "orchestrai.db"),
  workspacesDir: resolve(dataDir, "workspaces"),
  webDist: resolve(root, "web", "dist"),
  port,
  host,
  /** Base URL Codex (running on this machine) uses to reach the MCP endpoint. */
  internalUrl: env.ORCHESTRAI_INTERNAL_URL ?? `http://${host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host}:${port}`,
  codexBin: resolveCodexBin(),
  maxConcurrentRuns: Math.max(1, Number(env.ORCHESTRAI_MAX_CONCURRENT ?? 2)),
  runTimeoutMs: Number(env.ORCHESTRAI_RUN_TIMEOUT_MIN ?? 20) * 60_000,
  // Default for new organisations: may agents reach the network from their Codex sandbox?
  network: env.ORCHESTRAI_NETWORK === "1",
  // How OrchestrAI tools reach Codex: "dynamic" (app-server dynamicTools) or "mcp" (OrchestrAI's /mcp endpoint).
  toolsTransport: (env.ORCHESTRAI_TOOLS === "mcp" ? "mcp" : "dynamic") as "dynamic" | "mcp",
  // ChatGPT apps/connectors (GitHub, mail…) inside agents' Codex threads. Off by default: agents are autonomous.
  codexApps: env.ORCHESTRAI_CODEX_APPS === "1",
  // Set ORCHESTRAI_FAKE_CODEX=1 to use a scripted app-server stand-in (tests, demos without quota).
  fakeCodex: env.ORCHESTRAI_FAKE_CODEX === "1",
  fakeDelayMs: Number(env.ORCHESTRAI_FAKE_DELAY_MS ?? 400),
  // How long the board has to answer a sandbox escalation before it is refused.
  approvalTimeoutMs: Number(env.ORCHESTRAI_APPROVAL_TIMEOUT_MIN ?? 15) * 60_000,
  // Messages delivered into a running turn (turn/steer) before further ones wait for a new heartbeat.
  maxSteersPerRun: Number(env.ORCHESTRAI_MAX_STEERS ?? 6),
};
