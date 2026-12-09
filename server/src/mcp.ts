// OrchestrAI tools over MCP (Streamable HTTP transport, stateless, JSON
// responses). Each agent has its own bearer token: whoever holds it acts as
// that agent, with exactly the same rules as the dynamicTools given to Codex.
// Used by Codex in ORCHESTRAI_TOOLS=mcp mode, and by any MCP client (Claude
// Code, an ACP agent, …) you want to plug into the organisation as an agent.

import type { Context } from "hono";
import { config } from "./config.ts";
import * as store from "./store.ts";
import { activeRunOf } from "./runner.ts";
import { callTool, describeCall, toolSpecs } from "./tools.ts";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type RpcMsg = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };

function reply(id: RpcMsg["id"], result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function fail(id: RpcMsg["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function handle(agentId: string, msg: RpcMsg): unknown | null {
  const isNotification = msg.id === undefined || msg.id === null;
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return reply(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "orchestrai", title: "OrchestrAI", version: config.version },
        instructions:
          "Tools to act inside an OrchestrAI organisation as the agent this token belongs to: read your tasks and messages, message your contacts, create and update tasks.",
      });
    }
    case "ping":
      return reply(msg.id, {});
    case "tools/list":
      return reply(msg.id, { tools: toolSpecs() });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = msg.params?.arguments ?? {};
      const run = activeRunOf(agentId);
      const res = callTool({ agentId, runId: run?.runId ?? null }, name, args);
      if (run) store.addRunEvent(run.runId, store.getAgent(agentId).orgId, "tool", describeCall(name, args, res));
      return reply(msg.id, { content: [{ type: "text", text: res.text }], isError: !res.ok });
    }
    default:
      if (isNotification) return null; // notifications/initialized, notifications/cancelled…
      return fail(msg.id, -32601, `method not found: ${msg.method}`);
  }
}

export async function mcpHandler(c: Context): Promise<Response> {
  if (c.req.method === "GET") return c.text("This MCP endpoint does not offer a server-sent event stream.", 405, { Allow: "POST, DELETE" });
  if (c.req.method === "DELETE") return c.body(null, 204);
  if (c.req.method !== "POST") return c.text("Method not allowed", 405);

  const token = c.req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  const agent = store.agentByMcpToken(token);
  if (!agent) return c.json(fail(null, -32001, "unknown or missing agent token (Authorization: Bearer <token>)"), 401);

  let body: RpcMsg | RpcMsg[];
  try {
    body = await c.req.json();
  } catch {
    return c.json(fail(null, -32700, "parse error"), 400);
  }
  if (Array.isArray(body)) {
    const out = body.map((m) => handle(agent.id, m)).filter((r) => r !== null);
    return out.length ? c.json(out) : c.body(null, 202);
  }
  const out = handle(agent.id, body);
  return out === null ? c.body(null, 202) : c.json(out);
}
