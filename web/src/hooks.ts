import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveEvent, type AppLiveEvent, type LiveType } from "./live.ts";

export interface Resource<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
  setData: React.Dispatch<React.SetStateAction<T | undefined>>;
}

interface ResourceOpts {
  /** live event types that trigger a (debounced, silent) refetch */
  live?: readonly LiveType[];
  /** extra predicate on the live event */
  filter?: (e: AppLiveEvent) => boolean;
  enabled?: boolean;
  debounceMs?: number;
}

/** Fetch-on-mount + refetch on relevant live events. Refetches are silent (no loading flash). */
export function useResource<T>(fetcher: () => Promise<T>, deps: readonly unknown[], opts: ResourceOpts = {}): Resource<T> {
  const { live, filter, enabled = true, debounceMs = 350 } = opts;
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = useCallback(async (silent: boolean) => {
    const my = ++seq.current;
    if (!silent) setLoading(true);
    try {
      const res = await fetcherRef.current();
      if (my !== seq.current) return;
      setData(res);
      setError(null);
    } catch (err) {
      if (my !== seq.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setData(undefined);
    setError(null);
    void run(false);
    return () => {
      seq.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  useEffect(() => () => clearTimeout(timer.current), []);

  useLiveEvent((e) => {
    if (!enabled) return;
    if (filter && e.type !== "resync" && !filter(e)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void run(true), debounceMs);
  }, live ?? []);

  const reload = useCallback(() => void run(true), [run]);
  return { data, error, loading, reload, setData };
}

/** Re-render every `ms` (relative times, durations of running things). */
export function useTick(ms = 15000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function useLocalStorage(key: string, initial: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => {
    try {
      return localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (nv: string) => {
      setV(nv);
      try {
        localStorage.setItem(key, nv);
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}

/** Editable copy of a server value: follows server changes unless the user has local edits. */
export function useDraft(base: string): { value: string; set: (v: string) => void; dirty: boolean; reset: () => void } {
  const [value, set] = useState(base);
  const prev = useRef(base);
  useEffect(() => {
    set((cur) => (cur === prev.current ? base : cur));
    prev.current = base;
  }, [base]);
  return { value, set, dirty: value !== base, reset: () => set(base) };
}
