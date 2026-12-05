import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, CheckCheck, Eye, Send } from "lucide-react";
import { api } from "../api.ts";
import { useResource } from "../hooks.ts";
import { BOARD, cn, formatDay, formatTime, sortPair } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Message } from "../types.ts";
import { Avatar } from "./Participant.tsx";
import { useToast } from "./Toast.tsx";
import { ErrorBox, Loading } from "./ui.tsx";

/** Conversation between two participants. The board can write only when it is one of them. */
export function ChatThread({ a, b, onRead, className }: { a: string; b: string; onRead?: () => void; className?: string }) {
  const { orgId, reloadStats, resolveText, nameOf } = useOrg();
  const toast = useToast();
  const [x, y] = sortPair(a, b);
  const boardInvolved = a === BOARD || b === BOARD;
  const agentId = a === BOARD ? b : a;

  const conv = useResource(() => api.getConversation(orgId, x, y), [orgId, x, y], {
    live: ["message.created"],
    filter: (e) => {
      const m = e.data as Message;
      return (m.fromId === x && m.toId === y) || (m.fromId === y && m.toId === x);
    },
    debounceMs: 150,
  });

  // GET marks board messages as read server-side: refresh badges.
  const msgCount = conv.data?.length;
  useEffect(() => {
    if (conv.data && boardInvolved) {
      reloadStats();
      onRead?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgCount, boardInvolved]);

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [conv.data]);
  useEffect(() => {
    stick.current = true;
  }, [x, y]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const m = await toast.run(() => api.sendMessage(agentId, body));
    setSending(false);
    if (m) {
      setText("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      stick.current = true;
      conv.setData((l) => (l && !l.some((z) => z.id === m.id) ? [...l, m] : l));
      conv.reload();
    }
  };

  const messages = conv.data ?? [];
  let lastDay = "";

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-4 sm:px-4"
      >
        {conv.loading && !conv.data && <Loading />}
        {conv.error && <ErrorBox message={conv.error} onRetry={conv.reload} />}
        {conv.data && messages.length === 0 && <div className="py-12 text-center text-sm text-muted">Aucun message pour l'instant.</div>}
        {messages.map((m, i) => {
          const day = formatDay(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          const mine = boardInvolved ? m.fromId === BOARD : m.fromId === b;
          const prev = messages[i - 1];
          const grouped = prev && prev.fromId === m.fromId && !showDay;
          return (
            <div key={m.id}>
              {showDay && <div className="my-3 text-center text-[11px] uppercase tracking-wider text-faint">{day}</div>}
              <div className={cn("flex items-end gap-2", mine ? "flex-row-reverse" : "flex-row")}>
                <div className="w-7 shrink-0">{!grouped && <Avatar id={m.fromId} size={28} />}</div>
                <div className={cn("flex max-w-[82%] flex-col sm:max-w-[70%]", mine ? "items-end" : "items-start")}>
                  {!grouped && !mine && (
                    <div className="mb-0.5 px-1 text-[11px] text-faint">
                      {nameOf(m.fromId)}
                    </div>
                  )}
                  <div
                    className={cn(
                      "whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                      mine ? "rounded-br-md bg-accent text-white" : "rounded-bl-md border border-line bg-panel2",
                    )}
                  >
                    {resolveText(m.body)}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 px-1 text-[10px] text-faint">
                    {formatTime(m.createdAt)}
                    {m.fromId === BOARD &&
                      (m.readAt ? <CheckCheck size={12} className="text-emerald-400" aria-label="Lu" /> : <Check size={12} aria-label="Envoyé" />)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {boardInvolved ? (
        <div className="border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              className="input max-h-40 min-h-[40px] resize-none"
              rows={1}
              value={text}
              placeholder="Écrire un message…"
              onChange={(e) => {
                setText(e.target.value);
                e.currentTarget.style.height = "auto";
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 160)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button className="btn btn-primary h-10" disabled={!text.trim() || sending} onClick={send} aria-label="Envoyer">
              <Send size={16} />
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-faint">Entrée pour envoyer, Maj+Entrée pour un saut de ligne. Envoyer un message réveille l'agent.</p>
        </div>
      ) : (
        <div className="flex items-center gap-2 border-t border-line bg-panel2/50 px-4 py-2.5 text-xs text-muted">
          <Eye size={14} /> Observation : conversation entre agents, en lecture seule.
        </div>
      )}
    </div>
  );
}
