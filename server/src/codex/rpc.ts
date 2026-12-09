// Minimal JSON-RPC client over the stdio of a child process, as spoken by
// `codex app-server`: one JSON object per line, no "jsonrpc" field. Both sides
// send requests: the server asks us to run tools and approve commands.

import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

export class RpcError extends Error {
  code: number;
  data: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export interface RpcHandlers {
  onNotification(method: string, params: any): void;
  onRequest(method: string, params: any): Promise<unknown>;
  onExit(info: { code: number | null; signal: string | null; stderr: string }): void;
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; method: string };

export class RpcProcess {
  private child: ChildProcess;
  private nextId = 1;
  private pending = new Map<number | string, Pending>();
  private exited = false;
  stderrTail = "";
  private handlers: RpcHandlers;

  constructor(command: string, args: string[], handlers: RpcHandlers, env: NodeJS.ProcessEnv = process.env) {
    this.handlers = handlers;
    this.child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env });
    createInterface({ input: this.child.stdout! }).on("line", (line) => this.onLine(line));
    this.child.stderr!.setEncoding("utf8");
    this.child.stderr!.on("data", (c: string) => (this.stderrTail = (this.stderrTail + c).slice(-8000)));
    this.child.stdin!.on("error", () => {}); // EPIPE when the child dies; handled by "exit"
    const done = (code: number | null, signal: NodeJS.Signals | null) => {
      if (this.exited) return;
      this.exited = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(`codex app-server s'est arrêté (${p.method})`));
      }
      this.pending.clear();
      this.handlers.onExit({ code, signal, stderr: this.stderrTail });
    };
    this.child.on("exit", done);
    this.child.on("error", (e) => {
      this.stderrTail += `\n${e.message}`;
      done(null, null);
    });
  }

  get alive(): boolean {
    return !this.exited;
  }

  request<T = any>(method: string, params: unknown = {}, timeoutMs = 120_000): Promise<T> {
    if (this.exited) return Promise.reject(new Error("codex app-server n'est pas démarré"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`délai dépassé pour ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.write({ id, method, params });
    });
  }

  notify(method: string, params?: unknown): void {
    this.write(params === undefined ? { method } : { method, params });
  }

  kill(): void {
    if (!this.exited) this.child.kill("SIGTERM");
  }

  private write(msg: unknown): void {
    if (this.exited) return;
    this.child.stdin!.write(JSON.stringify(msg) + "\n");
  }

  private onLine(line: string): void {
    if (!line.trim()) return;
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      this.stderrTail = (this.stderrTail + `\n[stdout] ${line}`).slice(-8000);
      return;
    }
    if (msg.method && msg.id !== undefined) {
      this.handlers
        .onRequest(msg.method, msg.params ?? {})
        .then((result) => this.write({ id: msg.id, result }))
        .catch((e: Error) => this.write({ id: msg.id, error: { code: e instanceof RpcError ? e.code : -32000, message: e.message } }));
    } else if (msg.method) {
      try {
        this.handlers.onNotification(msg.method, msg.params ?? {});
      } catch (e) {
        console.error("[codex] notification handler failed", msg.method, e);
      }
    } else if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new RpcError(msg.error.code ?? -32000, msg.error.message ?? "erreur codex", msg.error.data));
      else p.resolve(msg.result);
    }
  }
}
