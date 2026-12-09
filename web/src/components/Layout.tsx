import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useParams, Link } from "react-router";
import {
  Activity as ActivityIcon,
  Check,
  ChevronsUpDown,
  Cpu,
  KanbanSquare,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Network,
  PauseCircle,
  Plus,
  Settings,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { api } from "../api.ts";
import { useResource } from "../hooks.ts";
import { useLiveConnection, useLiveStatus } from "../live.ts";
import { OrgProvider, useOrg } from "../org.tsx";
import { HEALTH_STYLE, SystemProvider, codexHealth, useSystem } from "../system.tsx";
import { cn } from "../lib.ts";

export const LAST_ORG_KEY = "orchestrai.lastOrg";

export function OrgLayout() {
  const { orgId } = useParams();
  useLiveConnection(orgId);
  useEffect(() => {
    if (!orgId) return;
    try {
      localStorage.setItem(LAST_ORG_KEY, orgId);
    } catch {
      /* ignore */
    }
  }, [orgId]);
  if (!orgId) return null;
  return (
    <SystemProvider>
      <OrgProvider orgId={orgId} key={orgId}>
        <Shell />
      </OrgProvider>
    </SystemProvider>
  );
}

function Shell() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const { org } = useOrg();
  const fullBleed = /\/messages(\/|$)/.test(loc.pathname);

  useEffect(() => setOpen(false), [loc.pathname]);

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-panel md:flex">
        <SidebarContent />
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="anim-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-panel pb-[env(safe-area-inset-bottom)]">
            <button className="btn btn-ghost btn-sm absolute right-2 top-2 z-10" onClick={() => setOpen(false)} aria-label="Fermer le menu">
              <X size={16} />
            </button>
            <SidebarContent />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 md:hidden">
          <button className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} aria-label="Menu">
            <Menu size={18} />
          </button>
          <div className="min-w-0 flex-1 truncate text-sm font-semibold">{org.name}</div>
          {org.paused && <PauseCircle size={16} className="text-amber-400" />}
          <LiveBadge compact />
        </header>
        <main className="relative min-h-0 flex-1 overflow-y-auto">
          {fullBleed ? (
            <div className="absolute inset-0">
              <Outlet />
            </div>
          ) : (
            <div className="mx-auto w-full max-w-7xl p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-6">
              <Outlet />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function LiveBadge({ compact }: { compact?: boolean }) {
  const on = useLiveStatus();
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", on ? "text-emerald-400" : "text-faint")} title={on ? "Mises à jour en temps réel actives" : "Flux temps réel déconnecté"}>
      {on ? <Wifi size={13} /> : <WifiOff size={13} />}
      {!compact && (on ? "Temps réel" : "Hors ligne")}
    </span>
  );
}

function SidebarContent() {
  const { orgId, org, stats } = useOrg();
  const { system } = useSystem();
  const health = codexHealth(system);
  const base = `/o/${orgId}`;
  const nav: { to: string; label: string; icon: typeof Users; end?: boolean; badge?: number; tone?: string; dot?: string }[] = [
    { to: base, label: "Tableau de bord", icon: LayoutDashboard, end: true },
    { to: `${base}/organigramme`, label: "Organigramme", icon: Network },
    { to: `${base}/agents`, label: "Agents", icon: Users },
    { to: `${base}/taches`, label: "Tâches", icon: KanbanSquare },
    { to: `${base}/messages`, label: "Messages", icon: MessageSquare, badge: stats?.unreadForBoard, tone: "bg-accent text-white" },
    { to: `${base}/activite`, label: "Activité", icon: ActivityIcon },
    { to: `${base}/approbations`, label: "Approbations", icon: ShieldCheck, badge: stats?.pendingApprovals, tone: "bg-amber-500 text-black" },
    { to: `${base}/codex`, label: "Codex", icon: Cpu, dot: HEALTH_STYLE[health].dot },
    { to: `${base}/parametres`, label: "Paramètres", icon: Settings },
  ];
  return (
    <>
      <OrgSwitcher />
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition",
                isActive ? "bg-hover text-fg" : "text-muted hover:bg-hover/60 hover:text-fg",
              )
            }
          >
            <n.icon size={16} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{n.label}</span>
            {!!n.badge && <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none", n.tone)}>{n.badge}</span>}
            {n.dot && <span className={cn("h-2 w-2 rounded-full", n.dot)} title={HEALTH_STYLE[health].label} />}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-2 border-t border-line p-3">
        {org.paused && (
          <div className="flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5 text-xs text-amber-300 ring-1 ring-inset ring-amber-500/30">
            <PauseCircle size={13} /> Pause globale active
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-faint">
            <img src="/logo.svg" alt="" className="h-4 w-4" />
            OrchestrAI
          </span>
          <LiveBadge />
        </div>
      </div>
    </>
  );
}

function OrgSwitcher() {
  const { orgId, org } = useOrg();
  const orgs = useResource(() => api.listOrgs(), [], { live: ["org.updated"] });
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  return (
    <div ref={ref} className="relative border-b border-line p-2">
      <button
        onClick={() => {
          setOpen((o) => !o);
          if (!open) orgs.reload();
        }}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left transition hover:bg-hover"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-[11px] font-bold tracking-tight text-accent ring-1 ring-inset ring-accent/40">
          {org.prefix.slice(0, 3)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{org.name}</span>
          <span className="block truncate text-[11px] text-faint">{org.prefix}</span>
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-faint" />
      </button>
      {open && (
        <div className="anim-in absolute inset-x-2 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line2 bg-panel2 shadow-xl shadow-black/50">
          <div className="max-h-64 overflow-y-auto py-1">
            {(orgs.data ?? [org]).map((o) => (
              <button
                key={o.id}
                onClick={() => {
                  setOpen(false);
                  if (o.id !== orgId) nav(`/o/${o.id}`);
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm hover:bg-hover"
              >
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                <span className="text-[11px] text-faint">{o.prefix}</span>
                {o.id === orgId && <Check size={14} className="text-accent" />}
              </button>
            ))}
          </div>
          <Link to="/new" onClick={() => setOpen(false)} className="flex items-center gap-2 border-t border-line px-3 py-2 text-sm text-muted hover:bg-hover hover:text-fg">
            <Plus size={14} /> Nouvelle organisation
          </Link>
        </div>
      )}
    </div>
  );
}
