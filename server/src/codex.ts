import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SystemInfo } from "../../shared/types.ts";
import { config } from "./config.ts";

function exec(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(config.codexBin, args, { timeout: 10_000 }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: `${stdout}${stderr}`.trim() }),
    );
  });
}

let cache: { at: number; info: SystemInfo } | null = null;

export async function systemInfo(): Promise<SystemInfo> {
  if (cache && Date.now() - cache.at < 30_000) return cache.info;
  const version = await exec(["--version"]);
  const login = version.ok ? await exec(["login", "status"]) : { ok: false, out: "" };
  let defaultModel: string | null = null;
  try {
    const toml = readFileSync(join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "config.toml"), "utf8");
    defaultModel = toml.match(/^model\s*=\s*"([^"]+)"/m)?.[1] ?? null;
  } catch {}
  const info: SystemInfo = {
    codexInstalled: version.ok,
    codexVersion: version.ok ? version.out.split("\n")[0] : null,
    codexLoggedIn: login.ok && /logged in/i.test(login.out),
    codexLoginDetail: config.fakeCodex ? "mode simulation (ORCHESTRAI_FAKE_CODEX=1)" : login.out.split("\n").pop() ?? "",
    defaultModel,
    maxConcurrentRuns: config.maxConcurrentRuns,
  };
  cache = { at: Date.now(), info };
  return info;
}
