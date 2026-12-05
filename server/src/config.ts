import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
const dataDir = resolve(process.env.ORCHESTRAI_DATA ?? resolve(root, "data"));

export const config = {
  root,
  dataDir,
  dbPath: process.env.ORCHESTRAI_DB ?? resolve(dataDir, "orchestrai.db"),
  workspacesDir: resolve(dataDir, "workspaces"),
  webDist: resolve(root, "web", "dist"),
  port: Number(process.env.PORT ?? 4317),
  host: process.env.HOST ?? "127.0.0.1",
  codexBin: process.env.CODEX_BIN ?? "codex",
  maxConcurrentRuns: Number(process.env.ORCHESTRAI_MAX_CONCURRENT ?? 2),
  runTimeoutMs: Number(process.env.ORCHESTRAI_RUN_TIMEOUT_MIN ?? 20) * 60_000,
  // Lets agents reach the network from their Codex sandbox (web research, package installs).
  network: process.env.ORCHESTRAI_NETWORK === "1",
  // Set ORCHESTRAI_FAKE_CODEX=1 to use a scripted stand-in (tests, demos without quota).
  fakeCodex: process.env.ORCHESTRAI_FAKE_CODEX === "1",
};
