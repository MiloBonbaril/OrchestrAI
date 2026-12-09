import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { compress } from "hono/compress";
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { app } from "./app.ts";
import { config } from "./config.ts";
import { failOrphanRuns } from "./store.ts";
import { pump, startTicker } from "./scheduler.ts";
import { codex } from "./codex/service.ts";

// Serve the built web client (web/dist) with an SPA fallback, compressed (phones on mobile data).
// The API is left alone: the live event stream must not be buffered by a compressor.
if (existsSync(config.webDist)) {
  const gzip = compress();
  app.use("*", (c, next) => (c.req.path.startsWith("/api/") || c.req.path === "/mcp" ? next() : gzip(c, next)));
  const root = relative(process.cwd(), config.webDist) || ".";
  app.use("/*", serveStatic({ root }));
  const index = readFileSync(`${config.webDist}/index.html`, "utf8");
  app.get("*", (c) => c.html(index));
}

failOrphanRuns();
startTicker();

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, async (info) => {
  console.log(`OrchestrAI ${config.version} → http://${info.address}:${info.port}`);
  try {
    await codex.ensure();
    const s = codex.status();
    if (s.simulation) console.log("⚠ mode simulation : un faux app-server remplace Codex");
    else
      console.log(
        `codex ${s.version} (app-server) · ${s.account ? `connecté : ${s.account.email ?? s.account.type}${s.account.planType ? ` (${s.account.planType})` : ""}` : "NON CONNECTÉ — page Codex de l'interface"} · outils : ${s.toolsTransport}`,
      );
  } catch (e) {
    console.log(`⚠ codex app-server indisponible (${codex.command().label}) : ${(e as Error).message.split("\n")[0]}`);
  }
  pump();
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    codex.stop();
    server.close();
    setTimeout(() => process.exit(0), 300).unref();
  });
}
