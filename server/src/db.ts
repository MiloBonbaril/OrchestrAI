import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS orgs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  mission TEXT NOT NULL DEFAULT '',
  paused INTEGER NOT NULL DEFAULT 0,
  require_hire_approval INTEGER NOT NULL DEFAULT 1,
  max_runs_per_agent_per_hour INTEGER NOT NULL DEFAULT 12,
  task_counter INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  personality TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  reports_to TEXT REFERENCES agents(id) ON DELETE SET NULL,
  model TEXT,
  reasoning_effort TEXT,
  heartbeat_minutes INTEGER NOT NULL DEFAULT 0,
  can_hire INTEGER NOT NULL DEFAULT 0,
  avatar TEXT NOT NULL DEFAULT '🤖',
  color TEXT NOT NULL DEFAULT '#6366f1',
  status TEXT NOT NULL DEFAULT 'idle',
  last_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  priority TEXT NOT NULL DEFAULT 'medium',
  assignee_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  created_by TEXT NOT NULL,
  parent_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_org ON tasks(org_id);
CREATE TABLE IF NOT EXISTS task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_org ON messages(org_id);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  trigger TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  summary TEXT,
  error TEXT,
  actions TEXT NOT NULL DEFAULT '[]',
  usage TEXT,
  prompt TEXT NOT NULL DEFAULT '',
  thread_id TEXT,
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_agent ON runs(agent_id, created_at);
CREATE TABLE IF NOT EXISTS run_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS run_events_run ON run_events(run_id, seq);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_org ON activity(org_id, id);
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  payload TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  decided_at TEXT
);
`;

// Forward-only migrations, tracked with PRAGMA user_version. SCHEMA above is
// version 1; never edit it, add a migration instead.
const MIGRATIONS: string[] = [
  // v2 — app-server integration: persistent Codex threads, live tools, sandbox approvals.
  `
  ALTER TABLE orgs ADD COLUMN network_access INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orgs ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'autonomous';
  ALTER TABLE agents ADD COLUMN session_mode TEXT NOT NULL DEFAULT 'persistent';
  ALTER TABLE agents ADD COLUMN thread_id TEXT;
  ALTER TABLE agents ADD COLUMN thread_hash TEXT;
  ALTER TABLE agents ADD COLUMN thread_turns INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE agents ADD COLUMN thread_started_at TEXT;
  ALTER TABLE agents ADD COLUMN context_tokens INTEGER;
  ALTER TABLE agents ADD COLUMN context_window INTEGER;
  ALTER TABLE agents ADD COLUMN mcp_token TEXT;
  ALTER TABLE runs ADD COLUMN turn_id TEXT;
  ALTER TABLE runs ADD COLUMN steers INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE runs ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
  ALTER TABLE approvals ADD COLUMN run_id TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS agents_mcp_token ON agents(mcp_token);
  `,
];

export function openDb(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  let version = Math.max(1, Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version));
  for (; version <= MIGRATIONS.length; version++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version - 1]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return db;
}

export const db = openDb(config.dbPath);

export function tx<T>(fn: () => T): T {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
