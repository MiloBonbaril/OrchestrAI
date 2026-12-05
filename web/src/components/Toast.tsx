import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";

interface ToastItem {
  id: number;
  kind: "success" | "error";
  text: string;
}
interface ToastApi {
  success: (text: string) => void;
  error: (text: string) => void;
  /** Runs an async action; shows an error toast on failure. Returns undefined on failure. */
  run: <T>(fn: () => Promise<T>, successText?: string) => Promise<T | undefined>;
}

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const push = useCallback((kind: ToastItem["kind"], text: string) => {
    const id = nextId.current++;
    setItems((l) => [...l.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (t) => push("success", t),
      error: (t) => push("error", t),
      run: async (fn, successText) => {
        try {
          const r = await fn();
          if (successText) push("success", successText);
          return r;
        } catch (err) {
          push("error", err instanceof Error ? err.message : String(err));
          return undefined;
        }
      },
    }),
    [push],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end">
        {items.map((t) => (
          <div
            key={t.id}
            className={`anim-in pointer-events-auto flex max-w-md items-start gap-2 rounded-lg border px-3 py-2 text-sm shadow-xl shadow-black/40 ${
              t.kind === "error" ? "border-red-500/40 bg-red-950/90 text-red-100" : "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
            }`}
          >
            {t.kind === "error" ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
            <span className="min-w-0 break-words">{t.text}</span>
            <button className="ml-1 shrink-0 opacity-60 hover:opacity-100" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("ToastProvider manquant");
  return c;
}
