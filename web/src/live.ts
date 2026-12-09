// One EventSource per org (opened by the org layout), fanned out to subscribers.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { LiveEvent } from "./types.ts";

/** Synthetic event emitted after an SSE reconnect: subscribers should refetch everything. */
export type ResyncEvent = { type: "resync"; orgId: string; data: null };
export type AppLiveEvent = LiveEvent | ResyncEvent;
export type LiveType = AppLiveEvent["type"];

type Listener = (e: AppLiveEvent) => void;
const listeners = new Set<Listener>();
const statusSubs = new Set<() => void>();
let connected = false;

function setConnected(v: boolean) {
  if (connected === v) return;
  connected = v;
  statusSubs.forEach((f) => f());
}

function emit(e: AppLiveEvent) {
  listeners.forEach((l) => {
    try {
      l(e);
    } catch (err) {
      console.error("live listener failed", err);
    }
  });
}

/** Opens the SSE stream for an org. Returns a closer. */
export function openLive(orgId: string | null): () => void {
  let es: EventSource | null = null;
  let dropped = false;
  let closed = false;

  const connect = () => {
    if (closed) return;
    es = new EventSource(orgId ? `/api/events?orgId=${encodeURIComponent(orgId)}` : "/api/events?orgId=*");
    es.onopen = () => {
      setConnected(true);
      if (dropped) {
        dropped = false;
        emit({ type: "resync", orgId: orgId ?? "*", data: null });
      }
    };
    es.onerror = () => {
      dropped = true;
      setConnected(false);
      // EventSource retries by itself unless the browser gave up (readyState CLOSED).
      if (es && es.readyState === EventSource.CLOSED) {
        es.close();
        setTimeout(connect, 3000);
      }
    };
    es.addEventListener("update", (msg) => {
      try {
        emit(JSON.parse((msg as MessageEvent<string>).data) as LiveEvent);
      } catch {
        /* ignore malformed event */
      }
    });
  };
  connect();

  return () => {
    closed = true;
    es?.close();
    setConnected(false);
  };
}

export function subscribeLive(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Subscribe to live events from a component. `types` filters; resync always passes. */
export function useLiveEvent(handler: Listener, types?: readonly LiveType[]) {
  const ref = useRef(handler);
  ref.current = handler;
  const typesKey = types ? types.join(",") : "*";
  useEffect(() => {
    const set = types ? new Set<string>(types) : null;
    return subscribeLive((e) => {
      if (!set || e.type === "resync" || set.has(e.type)) ref.current(e);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typesKey]);
}

/** Opens the stream for the lifetime of the calling component. */
export function useLiveConnection(orgId: string | undefined | null) {
  useEffect(() => {
    if (orgId === undefined) return;
    return openLive(orgId);
  }, [orgId]);
}

export function useLiveStatus(): boolean {
  return useSyncExternalStore(
    (cb) => {
      statusSubs.add(cb);
      return () => statusSubs.delete(cb);
    },
    () => connected,
    () => false,
  );
}
