import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Agent } from "../../shared/types.ts";
import { config } from "./config.ts";

export interface Workspace {
  workspace: string; // the agent's private working directory (Codex cwd)
  sharedDir: string; // shared by the whole organisation
}

export function workspaceOf(orgId: string, agentId: string): Workspace {
  const orgDir = join(config.workspacesDir, orgId);
  return { workspace: join(orgDir, "agents", agentId), sharedDir: join(orgDir, "shared") };
}

export function ensureWorkspace(agent: Agent): Workspace {
  const ws = workspaceOf(agent.orgId, agent.id);
  for (const d of [ws.workspace, ws.sharedDir]) mkdirSync(d, { recursive: true });
  const notes = join(ws.workspace, "NOTES.md");
  if (!existsSync(notes)) writeFileSync(notes, `# Notes de ${agent.name}\n\n(mémoire persistante entre deux réveils)\n`);
  return ws;
}
