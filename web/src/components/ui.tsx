import type { ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import type { AgentStatus, RunStatus, TaskPriority, TaskStatus } from "../types.ts";
import {
  AGENT_STATUS_LABEL,
  AGENT_STATUS_STYLE,
  PRIORITY_LABEL,
  PRIORITY_STYLE,
  RUN_STATUS_LABEL,
  RUN_STATUS_STYLE,
  STATUS_LABEL,
  STATUS_STYLE,
  cn,
} from "../lib.ts";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("animate-spin text-muted", className)} size={18} />;
}

export function Loading({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{message}</div>
      {onRetry && (
        <button className="btn btn-sm" onClick={onRetry}>
          Réessayer
        </button>
      )}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      {icon && <div className="text-faint">{icon}</div>}
      <div className="text-sm font-medium text-fg">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="h-page truncate">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-faint">{hint}</p>}
    </div>
  );
}

export function Chip({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", className)}>{children}</span>;
}

export function TaskStatusChip({ status }: { status: TaskStatus }) {
  return <Chip className={STATUS_STYLE[status].chip}>{STATUS_LABEL[status]}</Chip>;
}
export function PriorityChip({ priority }: { priority: TaskPriority }) {
  return <Chip className={PRIORITY_STYLE[priority].chip}>{PRIORITY_LABEL[priority]}</Chip>;
}
export function RunStatusChip({ status }: { status: RunStatus }) {
  return (
    <Chip className={RUN_STATUS_STYLE[status]}>
      {status === "running" && <Loader2 size={10} className="animate-spin" />}
      {RUN_STATUS_LABEL[status]}
    </Chip>
  );
}
export function AgentStatusChip({ status }: { status: AgentStatus }) {
  return (
    <Chip className={AGENT_STATUS_STYLE[status].chip}>
      <StatusDot status={status} size={6} />
      {AGENT_STATUS_LABEL[status]}
    </Chip>
  );
}

export function StatusDot({ status, size = 8 }: { status: AgentStatus; size?: number }) {
  return (
    <span
      title={AGENT_STATUS_LABEL[status]}
      style={{ width: size, height: size }}
      className={cn("inline-block shrink-0 rounded-full", AGENT_STATUS_STYLE[status].dot, status === "running" && "dot-running")}
    />
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-sm", disabled && "pointer-events-none opacity-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-5 w-9 shrink-0 rounded-full transition", checked ? "bg-accent" : "bg-line2")}
      >
        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </button>
      {label}
    </label>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; badge?: number }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="-mx-4 mb-4 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
      <div className="flex min-w-max gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              "-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition",
              value === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {t.label}
            {!!t.badge && <span className="ml-1.5 rounded-full bg-hover px-1.5 py-0.5 text-[10px] text-muted">{t.badge}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
