import { Link } from "react-router";
import { Bot, CheckSquare, MessageSquare, PlayCircle, Settings, ShieldCheck, type LucideIcon } from "lucide-react";
import { actionLabel, timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Activity } from "../types.ts";
import { Avatar } from "./Participant.tsx";

const ENTITY_ICON: Record<Activity["entityType"], LucideIcon> = {
  agent: Bot,
  task: CheckSquare,
  message: MessageSquare,
  org: Settings,
  approval: ShieldCheck,
  run: PlayCircle,
};

export function activityLink(orgId: string, a: Activity): string | null {
  const b = `/o/${orgId}`;
  switch (a.entityType) {
    case "task":
      return `${b}/taches/${a.entityId}`;
    case "agent":
      return `${b}/agents/${a.entityId}`;
    case "run":
      return `${b}/runs/${a.entityId}`;
    case "message":
      return `${b}/messages`;
    case "approval":
      return `${b}/approbations`;
    case "org":
      return `${b}/parametres`;
  }
}

export function ActivityRow({ a }: { a: Activity }) {
  const { orgId, nameOf, resolveText } = useOrg();
  const Icon = ENTITY_ICON[a.entityType] ?? Bot;
  const link = a.action.endsWith(".deleted") ? null : activityLink(orgId, a);
  const body = (
    <div className="flex items-start gap-3 px-4 py-2.5 transition hover:bg-hover/50">
      <Avatar id={a.actorId} size={26} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="break-words">
          <span className="font-semibold">{nameOf(a.actorId)}</span> <span className="text-muted">{actionLabel(a.action)}</span>
        </div>
        {a.details && <div className="mt-0.5 break-words text-xs text-muted">{resolveText(a.details)}</div>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-[11px] text-faint">
        <span>{timeAgo(a.createdAt)}</span>
        <Icon size={12} />
      </div>
    </div>
  );
  return link ? <Link to={link}>{body}</Link> : body;
}
