import { Check, ShieldCheck, X } from "lucide-react";
import { api } from "../api.ts";
import { Who } from "../components/Participant.tsx";
import { useToast } from "../components/Toast.tsx";
import { Chip, Empty, ErrorBox, Loading, PageHeader } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import { BOARD, cn, formatDateTime, timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Approval } from "../types.ts";

export default function ApprovalsPage() {
  const { orgId, reloadAgents, reloadStats } = useOrg();
  const toast = useToast();
  const res = useResource(() => api.listApprovals(orgId), [orgId], { live: ["approval.updated"] });

  const decide = async (a: Approval, ok: boolean) => {
    const r = await toast.run(() => (ok ? api.approve(a.id) : api.reject(a.id)), ok ? "Recrutement approuvé" : "Demande rejetée");
    if (r) {
      res.reload();
      reloadAgents();
      reloadStats();
    }
  };

  const list = res.data ?? [];
  const pending = list.filter((a) => a.status === "pending");
  const done = list.filter((a) => a.status !== "pending").sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));

  return (
    <div>
      <PageHeader title="Approbations" subtitle="Demandes de recrutement soumises par les agents au Conseil." />
      {res.loading && !res.data && <Loading />}
      {res.error && !res.data && <ErrorBox message={res.error} onRetry={res.reload} />}
      {res.data && pending.length === 0 && (
        <div className="card mb-6">
          <Empty icon={<ShieldCheck size={28} />} title="Aucune demande en attente">
            Quand un agent demandera à recruter (et que l'approbation est requise dans les paramètres), sa demande apparaîtra ici.
          </Empty>
        </div>
      )}
      <div className="space-y-3">
        {pending.map((a) => (
          <ApprovalCard key={a.id} a={a} onDecide={decide} />
        ))}
      </div>
      {done.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-sm font-semibold text-muted">Historique</h2>
          <div className="space-y-3">
            {done.map((a) => (
              <ApprovalCard key={a.id} a={a} onDecide={decide} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ApprovalCard({ a, onDecide }: { a: Approval; onDecide: (a: Approval, ok: boolean) => void }) {
  const { agentById, resolveText } = useOrg();
  const p = a.payload;
  const manager = p.reportsTo ?? BOARD;
  return (
    <div className={cn("card p-4", a.status === "pending" && "border-amber-500/30")}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Chip className="bg-amber-500/15 text-amber-300 ring-amber-500/30">Recrutement</Chip>
        <span className="text-muted">demandé par</span>
        <Who id={a.requestedBy} />
        <span className="text-xs text-faint" title={formatDateTime(a.createdAt)}>
          {timeAgo(a.createdAt)}
        </span>
        <div className="flex-1" />
        {a.status === "approved" && <Chip className="bg-emerald-500/15 text-emerald-300 ring-emerald-500/30">Approuvée</Chip>}
        {a.status === "rejected" && <Chip className="bg-red-500/15 text-red-300 ring-red-500/30">Rejetée</Chip>}
      </div>

      <div className="mt-3 rounded-lg border border-line bg-base p-3">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-base font-semibold">{p.name}</span>
          <span className="text-sm text-muted">{p.role}</span>
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
          Rattaché à <Who id={manager} size={16} link={!!agentById(manager)} />
        </div>
        {p.personality && <Block label="Personnalité" text={resolveText(p.personality)} />}
        {p.instructions && <Block label="Instructions" text={resolveText(p.instructions)} />}
      </div>
      {a.reason && (
        <div className="mt-3 text-sm">
          <span className="text-xs text-faint">Justification : </span>
          {resolveText(a.reason)}
        </div>
      )}

      {a.status === "pending" && (
        <div className="mt-3 flex justify-end gap-2">
          <button className="btn btn-danger" onClick={() => onDecide(a, false)}>
            <X size={14} /> Rejeter
          </button>
          <button className="btn btn-primary" onClick={() => onDecide(a, true)}>
            <Check size={14} /> Approuver
          </button>
        </div>
      )}
      {a.decidedAt && a.status !== "pending" && <div className="mt-2 text-xs text-faint">Décidée {timeAgo(a.decidedAt)}</div>}
    </div>
  );
}

function Block({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-2">
      <div className="text-[11px] uppercase tracking-wide text-faint">{label}</div>
      <p className="mt-0.5 line-clamp-6 whitespace-pre-wrap break-words text-sm text-muted">{text}</p>
    </div>
  );
}
