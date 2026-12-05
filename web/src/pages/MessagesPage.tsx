import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Eye, MessageSquarePlus } from "lucide-react";
import { api } from "../api.ts";
import { ChatThread } from "../components/ChatThread.tsx";
import { Avatar, Who } from "../components/Participant.tsx";
import { Modal } from "../components/Modal.tsx";
import { AgentSelect } from "../components/TaskForm.tsx";
import { Empty, ErrorBox, Loading } from "../components/ui.tsx";
import { useResource } from "../hooks.ts";
import { BOARD, cn, sortPair, timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Conversation } from "../types.ts";

export default function MessagesPage() {
  const { a, b } = useParams();
  const { orgId, agents, nameOf, resolveText } = useOrg();
  const nav = useNavigate();
  const convs = useResource(() => api.listConversations(orgId), [orgId], { live: ["message.created"], debounceMs: 250 });
  const [newOpen, setNewOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);

  const all = convs.data ?? [];
  const sorted = [...all].sort((x, y) => y.lastMessage.createdAt.localeCompare(x.lastMessage.createdAt));
  const mine = sorted.filter((c) => c.a === BOARD || c.b === BOARD);
  const observed = sorted.filter((c) => c.a !== BOARD && c.b !== BOARD);
  const selected = a && b ? { a, b } : null;
  const isSel = (c: Conversation) => !!selected && sortPair(selected.a, selected.b).join("|") === `${c.a}|${c.b}`;

  const startNew = () => {
    if (!target) return;
    setNewOpen(false);
    const [x, y] = sortPair(BOARD, target);
    nav(`/o/${orgId}/messages/${x}/${y}`);
    setTarget(null);
  };

  return (
    <div className="flex h-full">
      <div className={cn("w-full shrink-0 flex-col border-r border-line bg-panel md:flex md:w-80", selected ? "hidden" : "flex")}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h1 className="h-page">Messages</h1>
          <button className="btn btn-sm" onClick={() => setNewOpen(true)} disabled={agents.length === 0}>
            <MessageSquarePlus size={14} /> Nouveau
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {convs.loading && !convs.data && <Loading />}
          {convs.error && !convs.data && (
            <div className="p-3">
              <ErrorBox message={convs.error} onRetry={convs.reload} />
            </div>
          )}
          {convs.data && all.length === 0 && (
            <Empty title="Aucune conversation">Écrivez à un agent pour démarrer, ou laissez-les s'écrire entre eux.</Empty>
          )}
          {mine.length > 0 && <SectionTitle>Avec le Conseil</SectionTitle>}
          {mine.map((c) => {
            const other = c.a === BOARD ? c.b : c.a;
            return (
              <ConvLink key={`${c.a}|${c.b}`} to={`/o/${orgId}/messages/${c.a}/${c.b}`} active={isSel(c)}>
                <Avatar id={other} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{nameOf(other)}</span>
                    <span className="shrink-0 text-[11px] text-faint">{timeAgo(c.lastMessage.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="line-clamp-1 min-w-0 flex-1 text-xs text-muted">
                      {c.lastMessage.fromId === BOARD && <span className="text-faint">Vous : </span>}
                      {resolveText(c.lastMessage.body)}
                    </p>
                    {c.unreadForBoard > 0 && <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">{c.unreadForBoard}</span>}
                  </div>
                </div>
              </ConvLink>
            );
          })}
          {observed.length > 0 && (
            <SectionTitle>
              <Eye size={11} /> Observation · entre agents
            </SectionTitle>
          )}
          {observed.map((c) => (
            <ConvLink key={`${c.a}|${c.b}`} to={`/o/${orgId}/messages/${c.a}/${c.b}`} active={isSel(c)}>
              <div className="relative h-9 w-10 shrink-0">
                <span className="absolute left-0 top-0">
                  <Avatar id={c.a} size={26} />
                </span>
                <span className="absolute bottom-0 right-0 rounded-full ring-2 ring-panel">
                  <Avatar id={c.b} size={26} />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">
                    {nameOf(c.a)} ↔ {nameOf(c.b)}
                  </span>
                  <span className="shrink-0 text-[11px] text-faint">{timeAgo(c.lastMessage.createdAt)}</span>
                </div>
                <p className="line-clamp-1 text-xs text-muted">
                  <span className="text-faint">{nameOf(c.lastMessage.fromId)} : </span>
                  {resolveText(c.lastMessage.body)}
                </p>
              </div>
            </ConvLink>
          ))}
        </div>
      </div>

      <div className={cn("min-w-0 flex-1 flex-col bg-base md:flex", selected ? "flex" : "hidden")}>
        {selected ? (
          <>
            <div className="flex items-center gap-3 border-b border-line bg-panel px-3 py-2.5 sm:px-4">
              <Link to={`/o/${orgId}/messages`} className="btn btn-ghost btn-sm md:hidden" aria-label="Retour">
                <ArrowLeft size={16} />
              </Link>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <Who id={selected.b === BOARD ? selected.b : selected.a} size={24} />
                <span className="text-faint">↔</span>
                <Who id={selected.b === BOARD ? selected.a : selected.b} size={24} />
              </div>
            </div>
            <ChatThread a={selected.a} b={selected.b} className="flex-1" onRead={convs.reload} />
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <Empty title="Sélectionnez une conversation">Les messages adressés au Conseil apparaissent en premier. Les échanges entre agents sont consultables en lecture seule.</Empty>
          </div>
        )}
      </div>

      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="Nouveau message"
        footer={
          <>
            <button className="btn" onClick={() => setNewOpen(false)}>
              Annuler
            </button>
            <button className="btn btn-primary" disabled={!target} onClick={startNew}>
              Ouvrir la conversation
            </button>
          </>
        }
      >
        <label className="label">Destinataire</label>
        <AgentSelect value={target} onChange={setTarget} noneLabel="Choisir un agent…" />
      </Modal>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-1.5 bg-base/40 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">{children}</div>;
}

function ConvLink({ to, active, children }: { to: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link to={to} className={cn("flex items-center gap-3 border-b border-line px-4 py-2.5 transition hover:bg-hover/50", active && "bg-hover")}>
      {children}
    </Link>
  );
}
