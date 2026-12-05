import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { app } from "./app.ts";
import { config } from "./config.ts";
import { failOrphanRuns } from "./store.ts";
import { pump, startTicker } from "./scheduler.ts";
import { systemInfo } from "./codex.ts";

// Serve the built web client (web/dist) with an SPA fallback.
if (existsSync(config.webDist)) {
  const root = relative(process.cwd(), config.webDist) || ".";
  app.use("/*", serveStatic({ root }));
  const index = readFileSync(`${config.webDist}/index.html`, "utf8");
  app.get("*", (c) => c.html(index));
}

failOrphanRuns();
startTicker();
pump();

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, async (info) => {
  console.log(`OrchestrAI → http://${info.address}:${info.port}`);
  const s = await systemInfo();
  if (config.fakeCodex) console.log("⚠ mode simulation : Codex n'est pas appelé");
  else if (!s.codexInstalled) console.log(`⚠ codex introuvable (${config.codexBin}) — installez Codex CLI`);
  else console.log(`${s.codexVersion} · ${s.codexLoginDetail} · modèle par défaut : ${s.defaultModel ?? "?"}`);
});
