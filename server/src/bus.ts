import { EventEmitter } from "node:events";
import type { LiveEvent } from "../../shared/types.ts";

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

export function publish(type: LiveEvent["type"], orgId: string, data: unknown): void {
  emitter.emit("event", { type, orgId, data } satisfies LiveEvent);
}

export function subscribe(fn: (e: LiveEvent) => void): () => void {
  emitter.on("event", fn);
  return () => emitter.off("event", fn);
}
