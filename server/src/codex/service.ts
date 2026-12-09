// One long-lived `codex app-server` for the whole OrchestrAI process. It owns
// the ChatGPT login, the usage limits and the model list, and it routes the
// events of each Codex thread to the heartbeat that is using it.
//
// Protocol: Codex's experimental app-server API (JSON-RPC over stdio). The
// TypeScript bindings can be regenerated with `npm run codex:schema`; only the
// few shapes we rely on are written by hand below.

import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import type { CodexAccount, CodexLogin, CodexModel, CodexRateLimits, CodexStatus, RateLimitWindow, SystemInfo } from "../../../shared/types.ts";
import { publish } from "../bus.ts";
import { config } from "../config.ts";
import { RpcProcess } from "./rpc.ts";

// ---------- protocol shapes (subset) ----------

export type ApprovalDecision = "accept" | "decline";

export interface ThreadListener {
  onNotification(method: string, params: any): void;
  onToolCall(call: { tool: string; arguments: unknown; callId: string; turnId: string }): Promise<{ ok: boolean; text: string }>;
  onApproval(kind: "command" | "file_change", params: any): Promise<ApprovalDecision>;
  onExit(reason: string): void;
}

export interface ThreadOptions {
  cwd: string;
  writableRoots: string[];
  instructions: string;
  model: string | null;
  ephemeral: boolean;
  approvalPolicy: "never" | "on-request";
  dynamicTools?: { name: string; description: string; inputSchema: unknown }[];
  config?: Record<string, unknown>;
}

export interface TurnOptions {
  threadId: string;
  text: string;
  cwd: string;
  model: string | null;
  effort: string | null;
  writableRoots: string[];
  networkAccess: boolean;
  approvalPolicy: "never" | "on-request";
}

interface RawWindow {
  usedPercent: number;
  windowDurationMins: number | null;
  resetsAt: number | null;
}

const toWindow = (w: RawWindow | null | undefined): RateLimitWindow | null =>
  w ? { usedPercent: w.usedPercent, windowMinutes: w.windowDurationMins ?? null, resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null } : null;

const textInput = (text: string) => [{ type: "text", text, text_elements: [] }];

// ---------- service ----------

class CodexService {
  private rpc: RpcProcess | null = null;
  private starting: Promise<void> | null = null;
  private lastStart = 0;
  private listeners = new Map<string, ThreadListener>();
  private loaded = new Set<string>();
  private models: { at: number; list: CodexModel[] } | null = null;
  private readyCallbacks: (() => void)[] = [];
  private unblockTimer: NodeJS.Timeout | null = null;

  state: CodexStatus["state"] = "stopped";
  version: string | null = null;
  error: string | null = null;
  account: CodexAccount | null = null;
  login: CodexLogin | null = null;
  rateLimits: CodexRateLimits | null = null;
  blockedUntil: string | null = null;

  /** Command line used to start the app-server. */
  command(): { cmd: string; args: string[]; label: string } {
    if (config.fakeCodex) {
      const sim = resolve(import.meta.dirname, "..", "sim", "fake-app-server.ts");
      return { cmd: process.execPath, args: [sim], label: "simulation" };
    }
    let bin = config.codexBin;
    // npm's .bin/codex is a node script: run it with our own node so PATH does not matter.
    try {
      const real = realpathSync(bin);
      if (/\.(c|m)?js$/.test(real)) return { cmd: process.execPath, args: [real, "app-server"], label: bin };
      bin = real;
    } catch {}
    return { cmd: bin, args: ["app-server"], label: config.codexBin };
  }

  status(): CodexStatus {
    return {
      simulation: config.fakeCodex,
      state: this.state,
      version: this.version,
      command: this.command().label,
      error: this.error,
      account: this.account,
      login: this.login,
      rateLimits: this.rateLimits,
      blockedUntil: this.blockedUntil,
      toolsTransport: config.toolsTransport,
    };
  }

  /** True when heartbeats can start: app-server up, logged in, not rate limited. */
  canRun(): boolean {
    if (this.state !== "ready" || !this.account) return false;
    if (this.blockedUntil && Date.parse(this.blockedUntil) > Date.now()) return false;
    return true;
  }

  onReady(fn: () => void): void {
    this.readyCallbacks.push(fn);
  }

  private changed(): void {
    publish("system.updated", "*", systemInfo());
    if (this.canRun()) for (const fn of this.readyCallbacks) fn();
  }

  // ----- lifecycle -----

  ensure(): Promise<void> {
    if (this.rpc?.alive && this.state === "ready") return Promise.resolve();
    if (this.starting) return this.starting;
    this.starting = this.start().finally(() => (this.starting = null));
    return this.starting;
  }

  private async start(): Promise<void> {
    const wait = 3000 - (Date.now() - this.lastStart);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastStart = Date.now();
    this.state = "starting";
    this.error = null;
    this.changed();
    const { cmd, args } = this.command();
    const env: NodeJS.ProcessEnv = { ...process.env, RUST_LOG: process.env.RUST_LOG ?? "error" };
    if (config.fakeCodex) env.ORCHESTRAI_FAKE_DELAY_MS = String(config.fakeDelayMs);
    const rpc = new RpcProcess(cmd, args, {
      onNotification: (m, p) => this.onNotification(m, p),
      onRequest: (m, p) => this.onRequest(m, p),
      onExit: ({ code, signal, stderr }) => this.onExit(rpc, code, signal, stderr),
    }, env);
    this.rpc = rpc;
    try {
      const init = await rpc.request<{ userAgent: string }>(
        "initialize",
        { clientInfo: { name: "orchestrai", title: "OrchestrAI", version: config.version }, capabilities: { experimentalApi: true, requestAttestation: false } },
        30_000,
      );
      rpc.notify("initialized");
      this.version = init.userAgent.match(/\/(\d+\.\d+\.\d+[^\s]*)/)?.[1] ?? init.userAgent;
      this.state = "ready";
      await this.refreshAccount();
    } catch (e) {
      const tail = rpc.stderrTail.split("\n").filter((l) => l.trim()).slice(-4).join("\n");
      this.state = "error";
      this.error = `${(e as Error).message}${tail ? `\n${tail}` : ""}`;
      rpc.kill();
      this.changed();
      throw new Error(this.error);
    }
    this.changed();
  }

  private onExit(rpc: RpcProcess, code: number | null, signal: string | null, stderr: string): void {
    if (this.rpc !== rpc) return;
    this.rpc = null;
    const tail = stderr.split("\n").filter((l) => l.trim() && !/^\s*at /.test(l)).slice(-4).join("\n");
    const reason = `codex app-server s'est arrêté (${signal ?? `code ${code}`})${tail ? ` : ${tail}` : ""}`;
    for (const l of this.listeners.values()) l.onExit(reason);
    this.listeners.clear();
    this.loaded.clear();
    this.state = this.state === "stopped" ? "stopped" : "error";
    if (this.state === "error") this.error = reason;
    this.login = null;
    this.changed();
  }

  stop(): void {
    this.state = "stopped";
    this.rpc?.kill();
  }

  async restart(): Promise<void> {
    this.stop();
    await new Promise((r) => setTimeout(r, 200));
    this.lastStart = 0;
    await this.ensure();
  }

  private request<T = any>(method: string, params: unknown = {}, timeoutMs?: number): Promise<T> {
    if (!this.rpc?.alive) return Promise.reject(new Error("codex app-server n'est pas démarré"));
    return this.rpc.request<T>(method, params, timeoutMs);
  }

  // ----- account, limits, models -----

  async refreshAccount(): Promise<void> {
    const r = await this.request<{ account: any }>("account/read", { refreshToken: false });
    const a = r.account;
    this.account = !a ? null : a.type === "chatgpt" ? { type: "chatgpt", email: a.email ?? null, planType: a.planType ?? null } : { type: a.type === "apiKey" ? "apiKey" : "other", email: null, planType: null };
    if (this.account) await this.refreshRateLimits().catch(() => {});
    else this.rateLimits = null;
    this.changed();
  }

  async refreshRateLimits(): Promise<void> {
    const r = await this.request<{ rateLimits: any }>("account/rateLimits/read", {}, 20_000);
    this.setRateLimits(r.rateLimits);
  }

  private setRateLimits(raw: any): void {
    if (!raw) return;
    this.rateLimits = {
      primary: toWindow(raw.primary),
      secondary: toWindow(raw.secondary),
      reached: raw.rateLimitReachedType ?? null,
      updatedAt: new Date().toISOString(),
    };
    const full = [this.rateLimits.primary, this.rateLimits.secondary].filter((w): w is RateLimitWindow => !!w && w.usedPercent >= 100);
    let until: number | null = null;
    for (const w of full) if (w.resetsAt) until = Math.max(until ?? 0, Date.parse(w.resetsAt));
    if (!until && this.rateLimits.reached) {
      const r = this.rateLimits.primary?.resetsAt ?? this.rateLimits.secondary?.resetsAt;
      until = r ? Date.parse(r) : Date.now() + 15 * 60_000;
    }
    this.setBlocked(until && until > Date.now() ? until : null);
  }

  /** A turn failed with a usage limit: stop starting heartbeats until the limit resets. */
  async noteUsageLimit(): Promise<void> {
    await this.refreshRateLimits().catch(() => {});
    if (!this.blockedUntil) this.setBlocked(Date.now() + 15 * 60_000);
    this.changed();
  }

  private setBlocked(until: number | null): void {
    this.blockedUntil = until ? new Date(until).toISOString() : null;
    if (this.unblockTimer) clearTimeout(this.unblockTimer);
    this.unblockTimer = null;
    if (until) {
      this.unblockTimer = setTimeout(() => {
        this.blockedUntil = null;
        this.refreshRateLimits().catch(() => {}).finally(() => this.changed());
      }, Math.min(until - Date.now() + 5000, 2 ** 31 - 1));
      this.unblockTimer.unref();
    }
  }

  async listModels(): Promise<CodexModel[]> {
    if (this.models && Date.now() - this.models.at < 10 * 60_000) return this.models.list;
    await this.ensure();
    const list: CodexModel[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: any[]; nextCursor: string | null } = await this.request("model/list", { cursor, limit: 50 });
      for (const m of page.data) {
        if (m.hidden) continue;
        list.push({
          id: m.model ?? m.id,
          displayName: m.displayName ?? m.id,
          description: m.description ?? "",
          efforts: (m.supportedReasoningEfforts ?? []).map((e: any) => e.reasoningEffort),
          defaultEffort: m.defaultReasoningEffort ?? null,
          isDefault: !!m.isDefault,
        });
      }
      cursor = page.nextCursor;
    } while (cursor);
    this.models = { at: Date.now(), list };
    return list;
  }

  // ----- login (device code: works from a phone, no local browser needed) -----

  async startLogin(): Promise<CodexLogin> {
    await this.ensure();
    if (this.login) await this.cancelLogin().catch(() => {});
    const r = await this.request<{ type: string; loginId: string; verificationUrl: string; userCode: string }>("account/login/start", { type: "chatgptDeviceCode" });
    this.login = { loginId: r.loginId, verificationUrl: r.verificationUrl, userCode: r.userCode, startedAt: new Date().toISOString(), error: null };
    this.changed();
    return this.login;
  }

  async cancelLogin(): Promise<void> {
    const l = this.login;
    this.login = null;
    if (l) await this.request("account/login/cancel", { loginId: l.loginId }).catch(() => {});
    this.changed();
  }

  async logout(): Promise<void> {
    await this.ensure();
    await this.request("account/logout", {});
    this.account = null;
    this.rateLimits = null;
    this.changed();
  }

  // ----- threads & turns -----

  isLoaded(threadId: string): boolean {
    return this.loaded.has(threadId);
  }

  subscribe(threadId: string, l: ThreadListener): () => void {
    this.listeners.set(threadId, l);
    return () => {
      if (this.listeners.get(threadId) === l) this.listeners.delete(threadId);
    };
  }

  async startThread(o: ThreadOptions): Promise<{ threadId: string; model: string }> {
    const r = await this.request<{ thread: { id: string }; model: string }>("thread/start", {
      cwd: o.cwd,
      runtimeWorkspaceRoots: o.writableRoots,
      model: o.model,
      sandbox: "workspace-write",
      approvalPolicy: o.approvalPolicy,
      developerInstructions: o.instructions,
      ephemeral: o.ephemeral,
      ...(o.dynamicTools ? { dynamicTools: o.dynamicTools.map((t) => ({ type: "function", ...t })) } : {}),
      ...(o.config ? { config: o.config } : {}),
    });
    this.loaded.add(r.thread.id);
    return { threadId: r.thread.id, model: r.model };
  }

  async resumeThread(threadId: string, o: ThreadOptions): Promise<void> {
    await this.request("thread/resume", {
      threadId,
      cwd: o.cwd,
      runtimeWorkspaceRoots: o.writableRoots,
      model: o.model,
      sandbox: "workspace-write",
      approvalPolicy: o.approvalPolicy,
      developerInstructions: o.instructions,
      excludeTurns: true,
      ...(o.config ? { config: o.config } : {}),
    });
    this.loaded.add(threadId);
  }

  async startTurn(o: TurnOptions): Promise<string> {
    const r = await this.request<{ turn: { id: string } }>("turn/start", {
      threadId: o.threadId,
      input: textInput(o.text),
      cwd: o.cwd,
      model: o.model,
      effort: o.effort,
      approvalPolicy: o.approvalPolicy,
      sandboxPolicy: { type: "workspaceWrite", writableRoots: o.writableRoots, networkAccess: o.networkAccess, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
    });
    return r.turn.id;
  }

  async steer(threadId: string, turnId: string, text: string): Promise<boolean> {
    try {
      await this.request("turn/steer", { threadId, expectedTurnId: turnId, input: textInput(text) }, 20_000);
      return true;
    } catch {
      return false;
    }
  }

  async interrupt(threadId: string, turnId: string): Promise<void> {
    await this.request("turn/interrupt", { threadId, turnId }, 20_000).catch(() => {});
  }

  forget(threadId: string): void {
    this.loaded.delete(threadId);
  }

  // ----- inbound traffic -----

  private onNotification(method: string, params: any): void {
    switch (method) {
      case "account/updated":
        this.refreshAccount().catch(() => {});
        return;
      case "account/login/completed":
        if (params.success) {
          this.login = null;
          this.refreshAccount().catch(() => {});
        } else if (this.login && (!params.loginId || params.loginId === this.login.loginId)) {
          this.login = { ...this.login, error: params.error ?? "connexion refusée" };
          this.changed();
        }
        return;
      case "account/rateLimits/updated":
        this.setRateLimits(params.rateLimits);
        this.changed();
        return;
      case "thread/closed":
        this.loaded.delete(params.threadId);
        break;
    }
    if (params?.threadId) this.listeners.get(params.threadId)?.onNotification(method, params);
  }

  private async onRequest(method: string, params: any): Promise<unknown> {
    const l = params?.threadId ? this.listeners.get(params.threadId) : undefined;
    switch (method) {
      case "item/tool/call": {
        if (!l) return { success: false, contentItems: [{ type: "inputText", text: "No OrchestrAI heartbeat is attached to this conversation." }] };
        const res = await l.onToolCall({ tool: params.tool, arguments: params.arguments, callId: params.callId, turnId: params.turnId });
        return { success: res.ok, contentItems: [{ type: "inputText", text: res.text }] };
      }
      case "item/commandExecution/requestApproval":
        return { decision: l ? await l.onApproval("command", params) : "decline" };
      case "item/fileChange/requestApproval":
        return { decision: l ? await l.onApproval("file_change", params) : "decline" };
      case "item/tool/requestUserInput":
        return { answers: {} }; // nobody to ask mid-turn: the agent must decide by itself
      default:
        throw new Error(`requête non prise en charge par OrchestrAI : ${method}`);
    }
  }
}

export const codex = new CodexService();

export function systemInfo(): SystemInfo {
  return {
    version: config.version,
    codex: codex.status(),
    maxConcurrentRuns: config.maxConcurrentRuns,
    runTimeoutMinutes: config.runTimeoutMs / 60_000,
    mcpUrl: `${config.internalUrl}/mcp`,
  };
}
