import { Cog, Crown } from "lucide-react";
import { Link } from "react-router";
import { useOrg } from "../org.tsx";
import { BOARD, SYSTEM, cn } from "../lib.ts";
import type { Agent } from "../types.ts";

export function AgentAvatar({ agent, size = 32, className }: { agent?: Pick<Agent, "avatar" | "color"> | null; size?: number; className?: string }) {
  const color = agent?.color || "#64748b";
  return (
    <span
      className={cn("inline-flex shrink-0 select-none items-center justify-center rounded-full leading-none", className)}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.52,
        background: `${color}26`,
        boxShadow: `inset 0 0 0 1.5px ${color}99`,
      }}
    >
      {agent?.avatar || "🤖"}
    </span>
  );
}

export function BoardAvatar({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400 ring-1 ring-inset ring-amber-500/50", className)}
      style={{ width: size, height: size }}
    >
      <Crown size={size * 0.5} />
    </span>
  );
}

/** Avatar for any participant id (agent / board / system). */
export function Avatar({ id, size = 32, className }: { id: string; size?: number; className?: string }) {
  const { agentById } = useOrg();
  if (id === BOARD) return <BoardAvatar size={size} className={className} />;
  if (id === SYSTEM)
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-slate-500/15 text-slate-400 ring-1 ring-inset ring-slate-500/40", className)} style={{ width: size, height: size }}>
        <Cog size={size * 0.5} />
      </span>
    );
  return <AgentAvatar agent={agentById(id) ?? null} size={size} className={className} />;
}

/** Inline avatar + name for any participant id; links to the agent when it exists. */
export function Who({ id, size = 18, link = true, className }: { id: string; size?: number; link?: boolean; className?: string }) {
  const { agentById, nameOf, orgId } = useOrg();
  const agent = agentById(id);
  const inner = (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 align-middle", className)}>
      <Avatar id={id} size={size} />
      <span className={cn("truncate font-medium", id === BOARD && "text-amber-300")}>{nameOf(id)}</span>
    </span>
  );
  if (link && agent) {
    return (
      <Link to={`/o/${orgId}/agents/${agent.id}`} className="min-w-0 hover:underline">
        {inner}
      </Link>
    );
  }
  return inner;
}
