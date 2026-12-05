import { Link } from "react-router";
import { MessageSquare } from "lucide-react";
import { timeAgo } from "../lib.ts";
import { useOrg } from "../org.tsx";
import type { Task } from "../types.ts";
import { AgentAvatar } from "./Participant.tsx";
import { PriorityChip, TaskStatusChip } from "./ui.tsx";

export function TaskRow({ task, showAssignee = true }: { task: Task; showAssignee?: boolean }) {
  const { orgId, agentById } = useOrg();
  const assignee = agentById(task.assigneeId);
  return (
    <Link to={`/o/${orgId}/taches/${task.id}`} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-hover/50">
      <span className="w-20 shrink-0 font-mono text-xs text-faint">{task.key}</span>
      <span className="min-w-0 flex-1 truncate text-sm">{task.title}</span>
      {!!task.commentCount && (
        <span className="hidden items-center gap-1 text-xs text-faint sm:flex">
          <MessageSquare size={12} /> {task.commentCount}
        </span>
      )}
      <span className="hidden sm:block">
        <PriorityChip priority={task.priority} />
      </span>
      <TaskStatusChip status={task.status} />
      {showAssignee && (
        <span className="hidden w-7 shrink-0 md:block" title={assignee?.name ?? "Non assignée"}>
          {assignee ? <AgentAvatar agent={assignee} size={24} /> : <span className="inline-block h-6 w-6 rounded-full border border-dashed border-line2" />}
        </span>
      )}
      <span className="hidden w-24 text-right text-xs text-faint lg:block">{timeAgo(task.updatedAt)}</span>
    </Link>
  );
}
