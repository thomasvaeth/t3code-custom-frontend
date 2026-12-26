import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  filterVisibleThreadListThreads,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";

import { pinnedAgentName } from "./agentName";

/**
 * What an agent's machine allows for work threads. `disabled` means Thread groups is off there,
 * `readOnly` means existing work threads show but you can't start one now, and `ready` allows both.
 */
export type CrewAvailability = "disabled" | "readOnly" | "ready";

export interface PersistentAgent {
  readonly name: string;
  readonly thread: EnvironmentThreadShell;
  /** Threads in the agent's group that aren't agents themselves, most recently updated first. */
  readonly crew: readonly EnvironmentThreadShell[];
}

const NO_AGENT_THREADS: ReadonlyMap<string, EnvironmentThreadShell> = new Map();

export function resolvePersistentAgentThreads({
  listedThreads,
  pinnedThreads,
  scopedProjectKeys,
  delegatedUnderParent,
  orderedThreadKeys,
}: {
  readonly listedThreads: readonly EnvironmentThreadShell[];
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly orderedThreadKeys: readonly string[];
}) {
  const keyOf = (thread: EnvironmentThreadShell) =>
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const noAgents = {
    agents: [],
    agentThreadsByKey: NO_AGENT_THREADS,
    pinnedThreads,
    orderedThreadKeys,
  };

  // Check moved copies against all visible threads, including continuations that aren't agents.
  const unscopedThreads =
    scopedProjectKeys === null
      ? null
      : filterVisibleThreadListThreads(listedThreads, { delegatedUnderParent });
  const agentCandidates =
    unscopedThreads !== null
      ? partitionThreadList({
          threads: unscopedThreads.filter(pinnedAgentName),
          now: new Date().toISOString(),
        }).pinnedThreads
      : pinnedThreads;
  const agents = agentCandidates.flatMap((thread) => {
    const name = pinnedAgentName(thread);
    return name ? [{ name, thread }] : [];
  });

  if (agents.length === 0) return noAgents;

  const agentThreadsByKey = new Map(agents.map(({ thread }) => [keyOf(thread), thread]));
  const crews = new Map<string, EnvironmentThreadShell[]>();
  for (const { thread } of agents) {
    if (thread.group) crews.set(thread.group.id, []);
  }
  if (crews.size > 0) {
    for (const member of unscopedThreads ??
      filterVisibleThreadListThreads(listedThreads, { delegatedUnderParent })) {
      // A pinned agent keeps its own tile even if it shares a group with another agent.
      if (member.group && member.deletedAt === null && !agentThreadsByKey.has(keyOf(member))) {
        crews.get(member.group.id)?.push(member);
      }
    }
    for (const crew of crews.values()) {
      crew.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
  }
  return {
    agents: agents.map(({ name, thread }): PersistentAgent => ({
      name,
      thread,
      crew: (thread.group ? crews.get(thread.group.id) : undefined) ?? [],
    })),
    agentThreadsByKey,
    pinnedThreads: pinnedThreads.filter((thread) => !agentThreadsByKey.has(keyOf(thread))),
    orderedThreadKeys: orderedThreadKeys.filter((key) => !agentThreadsByKey.has(key)),
  };
}
