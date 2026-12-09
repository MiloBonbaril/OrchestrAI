// Codex / server status, shared by the whole org layout and kept live through
// "system.updated" events (account, login, usage limits, app-server state).
import { createContext, useContext, type ReactNode } from "react";
import { api } from "./api.ts";
import { useResource } from "./hooks.ts";
import { useLiveEvent } from "./live.ts";
import type { SystemInfo } from "./types.ts";

interface SystemCtx {
  system: SystemInfo | undefined;
  error: string | null;
  reload: () => void;
  setSystem: (s: SystemInfo) => void;
}

const Ctx = createContext<SystemCtx | null>(null);

export function SystemProvider({ children }: { children: ReactNode }) {
  const res = useResource(() => api.system(), [], { live: [] });
  const { setData } = res;
  useLiveEvent((e) => {
    if (e.type === "system.updated") setData(e.data as SystemInfo);
    else if (e.type === "resync") res.reload();
  }, ["system.updated"]);
  return <Ctx.Provider value={{ system: res.data, error: res.error, reload: res.reload, setSystem: setData }}>{children}</Ctx.Provider>;
}

export function useSystem(): SystemCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("SystemProvider manquant");
  return c;
}

export type CodexHealth = "ok" | "login" | "blocked" | "error" | "starting";

export function codexHealth(s: SystemInfo | undefined): CodexHealth {
  if (!s) return "starting";
  const c = s.codex;
  if (c.state === "error") return "error";
  if (c.state !== "ready") return "starting";
  if (!c.account) return "login";
  if (c.blockedUntil && new Date(c.blockedUntil).getTime() > Date.now()) return "blocked";
  return "ok";
}

export const HEALTH_STYLE: Record<CodexHealth, { dot: string; label: string }> = {
  ok: { dot: "bg-emerald-400", label: "Codex connecté" },
  login: { dot: "bg-amber-400", label: "Connexion requise" },
  blocked: { dot: "bg-amber-400", label: "Quota atteint" },
  error: { dot: "bg-red-500", label: "Codex indisponible" },
  starting: { dot: "bg-slate-500", label: "Démarrage de Codex…" },
};
