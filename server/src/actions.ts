// The action protocol: at the end of every heartbeat an agent returns a JSON
// object { summary, actions[] }. Each action is checked against the org chart
// before it touches the database. Rejected actions are reported back to the
// agent in its next prompt (via the run history) instead of failing the run.

import type { Agent, AppliedAction, Task } from "../../shared/types.ts";
import { TASK_STATUSES } from "../../shared/types.ts";
import * as store from "./store.ts";
import { BOARD } from "./store.ts";
import { onTaskChanged, onComment, onMessage } from "./triggers.ts";

export const ACTION_TYPES = [
  "send_message",
  "comment_task",
  "update_task",
  "create_task",
  "update_agent",
  "hire_agent",
] as const;

const nullableString = { type: ["string", "null"] };

/** JSON Schema handed to `codex exec --output-schema` (strict structured-output compatible). */
export const RESULT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "actions"],
  properties: {
    summary: { type: "string", description: "One or two sentences: what you did this heartbeat." },
    actions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "to", "task", "title", "body", "status", "priority", "assignee", "agent", "name", "role", "personality", "instructions", "parent_task"],
        properties: {
          type: { type: "string", enum: [...ACTION_TYPES] },
          to: nullableString,
          task: nullableString,
          title: nullableString,
          body: nullableString,
          status: { type: ["string", "null"], enum: [...TASK_STATUSES, null] },
          priority: { type: ["string", "null"], enum: ["low", "medium", "high", "urgent", null] },
          assignee: nullableString,
          agent: nullableString,
          name: nullableString,
          role: nullableString,
          personality: nullableString,
          instructions: nullableString,
          parent_task: nullableString,
        },
      },
    },
  },
} as const;

export interface RawAction {
  type: string;
  to?: string | null;
  task?: string | null;
  title?: string | null;
  body?: string | null;
  status?: string | null;
  priority?: string | null;
  assignee?: string | null;
  agent?: string | null;
  name?: string | null;
  role?: string | null;
  personality?: string | null;
  instructions?: string | null;
  parent_task?: string | null;
}

export interface AgentResult {
  summary: string;
  actions: RawAction[];
}

export function parseResult(text: string): AgentResult {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("la réponse finale ne contient pas de JSON");
  const parsed = JSON.parse(trimmed.slice(start, end + 1));
  if (typeof parsed.summary !== "string" || !Array.isArray(parsed.actions)) throw new Error("JSON final mal formé (summary/actions)");
  return parsed as AgentResult;
}

const MAX_ACTIONS = 25;

// ---------- permission helpers ----------

function scopeIds(agent: Agent): Set<string> {
  return new Set([agent.id, ...store.subtreeOf(agent.id).map((a) => a.id)]);
}

/** Agents this agent may hand work to: itself, anyone below it, and its peers. */
function assignableIds(agent: Agent): Set<string> {
  const ids = scopeIds(agent);
  for (const p of store.contactsOf(agent).peers) ids.add(p);
  return ids;
}

function canEditTask(agent: Agent, task: Task): boolean {
  if (task.createdBy === agent.id) return true;
  return task.assigneeId !== null && scopeIds(agent).has(task.assigneeId);
}

function canSeeTask(agent: Agent, task: Task): boolean {
  if (canEditTask(agent, task)) return true;
  if (task.assigneeId === null) return true;
  const c = store.contactsOf(agent);
  return task.assigneeId === c.manager || c.peers.includes(task.assigneeId);
}

const label = (id: string) => (id === BOARD ? "le board" : store.findAgent(id)?.name ?? id);

// ---------- application ----------

export function applyActions(agent: Agent, actions: RawAction[]): AppliedAction[] {
  const out: AppliedAction[] = [];
  for (const [i, a] of actions.entries()) {
    if (i >= MAX_ACTIONS) {
      out.push({ type: a.type, ok: false, detail: `ignorée : plus de ${MAX_ACTIONS} actions` });
      continue;
    }
    try {
      out.push({ type: a.type, ok: true, detail: applyOne(store.getAgent(agent.id), a) });
    } catch (e) {
      out.push({ type: a.type, ok: false, detail: (e as Error).message });
    }
  }
  return out;
}

function need<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) throw new Error(`champ « ${what} » manquant`);
  return v;
}

function taskRef(agent: Agent, ref: string | null | undefined): Task {
  const t = store.resolveTaskRef(agent.orgId, need(ref, "task"));
  if (!t) throw new Error(`tâche « ${ref} » introuvable`);
  return t;
}

function applyOne(agent: Agent, a: RawAction): string {
  switch (a.type) {
    case "send_message": {
      const raw = need(a.to, "to").trim();
      const isBoard = /^(board|le board|conseil)$/i.test(raw);
      const target = isBoard ? BOARD : store.resolveAgentRef(agent.orgId, raw)?.id;
      if (!target) throw new Error(`destinataire « ${raw} » introuvable`);
      if (target === agent.id) throw new Error("impossible de s'écrire à soi-même");
      if (!store.canTalk(agent, target))
        throw new Error(`${label(target)} ne fait pas partie de vos contacts (manager, collègues directs, subordonnés directs)`);
      const m = store.sendMessage(agent.orgId, agent.id, target, need(a.body, "body"));
      onMessage(m);
      return `message envoyé ${target === BOARD ? "au board" : `à ${label(target)}`}`;
    }

    case "comment_task": {
      const t = taskRef(agent, a.task);
      if (!canSeeTask(agent, t)) throw new Error(`${t.key} n'est pas dans votre périmètre`);
      const c = store.addComment(t.id, agent.id, need(a.body, "body"));
      onComment(t, c);
      return `commentaire sur ${t.key}`;
    }

    case "update_task": {
      const t = taskRef(agent, a.task);
      if (!canEditTask(agent, t)) throw new Error(`vous ne pouvez modifier que vos tâches, celles de votre équipe ou celles que vous avez créées (${t.key})`);
      const patch: Record<string, unknown> = {};
      if (a.status) patch.status = a.status;
      if (a.priority) patch.priority = a.priority;
      if (a.title?.trim()) patch.title = a.title.trim();
      if (a.assignee) {
        const who = store.resolveAgentRef(agent.orgId, a.assignee);
        if (!who) throw new Error(`assigné « ${a.assignee} » introuvable`);
        if (!assignableIds(agent).has(who.id)) throw new Error(`vous ne pouvez pas assigner de travail à ${who.name}`);
        patch.assigneeId = who.id;
      }
      if (!Object.keys(patch).length && !a.body?.trim()) throw new Error("rien à modifier");
      const after = Object.keys(patch).length ? store.updateTask(t.id, patch, agent.id) : t;
      if (a.body?.trim()) store.addComment(t.id, agent.id, a.body);
      onTaskChanged(t, after, agent.id);
      return `${t.key} mise à jour`;
    }

    case "create_task": {
      let assigneeId: string | null = null;
      if (a.assignee) {
        const who = store.resolveAgentRef(agent.orgId, a.assignee);
        if (!who) throw new Error(`assigné « ${a.assignee} » introuvable`);
        if (!assignableIds(agent).has(who.id)) throw new Error(`vous ne pouvez pas assigner de travail à ${who.name}`);
        assigneeId = who.id;
      }
      let parentId: string | null = null;
      if (a.parent_task) {
        const p = taskRef(agent, a.parent_task);
        if (!canSeeTask(agent, p)) throw new Error(`${p.key} n'est pas dans votre périmètre`);
        parentId = p.id;
      }
      const t = store.createTask(
        agent.orgId,
        { title: need(a.title, "title"), description: a.body ?? "", priority: a.priority ?? "medium", assigneeId, parentId, status: a.status as any ?? undefined },
        agent.id,
      );
      onTaskChanged(null, t, agent.id);
      return `${t.key} créée${assigneeId ? ` et assignée à ${label(assigneeId)}` : ""}`;
    }

    case "update_agent": {
      const target = store.resolveAgentRef(agent.orgId, need(a.agent, "agent"));
      if (!target) throw new Error(`agent « ${a.agent} » introuvable`);
      if (!store.subtreeOf(agent.id).some((s) => s.id === target.id))
        throw new Error(`${target.name} n'est pas dans votre équipe : seul son manager peut modifier son profil`);
      const patch: Record<string, unknown> = {};
      if (a.name?.trim()) patch.name = a.name;
      if (a.role?.trim()) patch.role = a.role;
      if (a.personality?.trim()) patch.personality = a.personality;
      if (a.instructions?.trim()) patch.instructions = a.instructions;
      if (!Object.keys(patch).length) throw new Error("aucun champ de profil fourni (name, role, personality, instructions)");
      store.updateAgent(target.id, patch, agent.id);
      return `profil de ${target.name} mis à jour (${Object.keys(patch).join(", ")})`;
    }

    case "hire_agent": {
      if (!agent.canHire) throw new Error("vous n'avez pas le droit de recruter");
      const payload = {
        name: need(a.name, "name").trim(),
        role: need(a.role, "role").trim(),
        personality: a.personality ?? "",
        instructions: a.instructions ?? "",
        reportsTo: agent.id,
      };
      if (store.resolveAgentRef(agent.orgId, payload.name)) throw new Error(`un agent s'appelle déjà « ${payload.name} »`);
      const org = store.getOrg(agent.orgId);
      if (org.requireHireApproval) {
        store.createApproval(agent.orgId, agent.id, payload, a.body ?? "");
        return `demande de recrutement de ${payload.name} envoyée au board pour approbation`;
      }
      store.createAgent(agent.orgId, payload, agent.id);
      return `${payload.name} recruté(e) dans votre équipe`;
    }

    default:
      throw new Error(`type d'action inconnu « ${a.type} »`);
  }
}
