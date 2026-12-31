import { deadlineStore } from "@t3tools/client-runtime/clock";
import { arrayElementsEqual, parseThreadKey } from "@t3tools/client-runtime/state/entities";
import { selectEnvironmentQueryData } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  deriveThreadSubagentsOverview,
  isSubagentShellActive,
  normalizeSubagentStatus,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest, threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItemStatus,
} from "@t3tools/contracts/orchestrationV2";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";

import { environmentShell } from "~/state/shell";
import { environmentThreadShells, threadFamilies } from "~/state/threads";
import { sideChatResult } from "./sideChatWork";

/** T3 Code's word for a subagent or a side chat, which it opens next to the thread. */
export interface SideThread {
  readonly threadId: ThreadId;
  readonly kind: "side-chat" | "subagent";
  /** The thread it was started from. */
  readonly parentId: ThreadId;
  /** 0 for one started from the thread itself, 1 for a subagent one of those started, and so on. */
  readonly depth: number;
  readonly title: string;
  readonly status: OrchestrationV2TurnItemStatus;
  /** Queued, running, or waiting, as opposed to finished. */
  readonly active: boolean;
  /** T3 Code's own count of the running subagents it started itself. */
  readonly runningSubagentCount: number;
  /** What it needs from the user before it can go on. */
  readonly request: ReturnType<typeof subagentRequest>;
  /** How a side chat ended, while its thread's row can show that. */
  readonly result: ReturnType<typeof sideChatResult>;
}

/** What a thread's row lists. Each side chat or subagent is above the subagents it started. */
export interface SideThreads {
  /** Also has the subagents that side chats started. */
  readonly sideChats: ReadonlyArray<SideThread>;
  readonly subagents: ReadonlyArray<SideThread>;
}

type Shells = ReadonlyArray<OrchestrationV2ThreadShell>;
const NO_SHELLS: Shells = [];

/**
 * Every thread that shares the thread's root. T3 Code's own list leaves out subagents that finished
 * before this device connected, so they come from the read behind its Subagents panel. It keeps the
 * answer until it reconnects, or nothing has used it for a minute. `threadFamilies.mountAtom` would
 * put them in its list, but that rebuilds every list for each row that scrolls into view.
 */
const familyShellsAtom = Atom.family((threadKey: string) => {
  const { environmentId, threadId } = parseThreadKey(threadKey);
  return Atom.make((get): Shells => {
    const read = get(threadFamilies.familyAtom(environmentId, threadId));
    const family = selectEnvironmentQueryData(read);
    if (family === null) {
      // Reconnecting reads the family again. The rows from before stay until the answer is in, but
      // not once the read fails, since any of them may have been deleted in the meantime.
      return threadFamilyRead(read) === "pending"
        ? Option.getOrElse(get.self<Shells>(), () => NO_SHELLS)
        : NO_SHELLS;
    }
    const rootId = family.threads[0]?.lineage.rootThreadId;
    const listed = get(environmentThreadShells.environmentThreadIndexAtom(environmentId));
    const { removedAt } = get(environmentShell.stateValueAtom(environmentId));
    return [
      // T3 Code's own list hears about every change after the read.
      ...[...listed.values()].filter(({ lineage }) => lineage.rootThreadId === rootId),
      ...family.threads.filter(
        ({ id }) => !listed.has(id) && (removedAt.get(id) ?? -1) <= family.snapshotSequence,
      ),
    ];
  }).pipe(Atom.withEquality(arrayElementsEqual<OrchestrationV2ThreadShell>));
});

const anyActive = (sideThreads: ReadonlyArray<SideThread>) =>
  sideThreads.some(({ active }) => active);

function sideChat(shell: EnvironmentThreadShell, parentId: ThreadId): SideThread {
  return {
    threadId: shell.id,
    kind: "side-chat",
    parentId,
    depth: 0,
    title: shell.title,
    status: normalizeSubagentStatus(shell.source.activityRunStatus ?? shell.source.status),
    active: isSubagentShellActive(shell.source),
    runningSubagentCount: shell.runningSubagentCount ?? 0,
    request: shell.hasPendingApprovals
      ? "approval"
      : shell.hasPendingUserInput
        ? "user_input"
        : null,
    result: sideChatResult(shell, new Date().toISOString()),
  };
}

/**
 * A thread's side chats and its subagents at every depth, finished or not. Those that are running
 * or have a running one below them come first, then the side chats with a result that the thread's
 * row can show, then the most recent. Null until T3 Code has read the finished subagents, unless
 * anything is running.
 */
export const sideThreadsAtom = Atom.family((threadKey: string) => {
  const ref = parseThreadKey(threadKey);
  return Atom.make((get): SideThreads | null => {
    const sideChatShells = get(environmentThreadShells.sideChatsAtom(ref)).flatMap(({ id }) => {
      // T3 Code's list of side chats stays the same when one of them starts or finishes.
      const shell = get(environmentThreadShells.quietThreadShellAtom({ ...ref, threadId: id }));
      return shell?.archivedAt === null ? shell : [];
    });
    for (const { snoozedUntil } of sideChatShells) {
      if (!snoozedUntil) continue;
      // The side chat itself doesn't change when its snooze ends.
      const wake = deadlineStore(Date.parse(snoozedUntil));
      get.addFinalizer(wake.subscribe(() => get.refreshSelf()));
    }
    const family = get(familyShellsAtom(threadKey));
    const shells = [ref.threadId, ...sideChatShells.map(({ id }) => id)]
      .flatMap((threadId) =>
        get(environmentThreadShells.descendantSubagentsAtom({ ...ref, threadId })),
      )
      .concat(family)
      .filter((shell) => shell.archivedAt === null);
    const subagentsOf = (currentThreadId: ThreadId, firstDepth: number) =>
      deriveThreadSubagentsOverview({ currentThreadId, projection: null, shells }).rows.flatMap(
        ({ childShell, parentThreadId, depth, status, active }): SideThread | [] =>
          childShell === null
            ? []
            : {
                threadId: childShell.id,
                kind: "subagent",
                parentId: parentThreadId,
                depth: firstDepth + depth,
                title: formatSubagentDisplayTitle(childShell.title),
                status,
                active,
                runningSubagentCount: childShell.runningSubagentCount ?? 0,
                request: subagentRequest(childShell),
                result: null,
              },
      );
    const sideChats = sideChatShells
      .map((shell) => {
        const row = sideChat(shell, ref.threadId);
        return {
          hasResult: row.result !== null,
          updatedAt: shell.updatedAt,
          rows: [row, ...subagentsOf(shell.id, 1)],
        };
      })
      .toSorted(
        (left, right) =>
          Number(anyActive(right.rows)) - Number(anyActive(left.rows)) ||
          Number(right.hasResult) - Number(left.hasResult) ||
          right.updatedAt.localeCompare(left.updatedAt),
      )
      .flatMap(({ rows }) => rows);
    const subagents = subagentsOf(ref.threadId, 0);
    const read = get(threadFamilies.familyAtom(ref.environmentId, ref.threadId));
    const isFirstRead = family.length === 0 && threadFamilyRead(read) === "pending";
    return isFirstRead && !anyActive(sideChats) && !anyActive(subagents)
      ? null
      : { sideChats, subagents };
  }).pipe(Atom.withEquality(Equal.equals));
});

/** How many of each kind there are, and how many subagents run, including any not listed. */
export function countSideThreads(
  thread: Pick<OrchestrationV2ThreadShell, "id" | "runningSubagentCount">,
  { sideChats, subagents }: SideThreads,
) {
  const all = [...sideChats, ...subagents];
  const listed = all.filter(({ kind }) => kind === "subagent");
  // T3 Code counts the ones a thread started itself, also while they only wait for their own. Any
  // others in its count aren't listed as running, such as those on a linked machine.
  const counted = listed.filter((subagent) => subagent.active || subagent.runningSubagentCount > 0);
  const unlisted = (threadId: ThreadId, count: number) =>
    Math.max(count - counted.filter(({ parentId }) => parentId === threadId).length, 0);
  return {
    sideChats: all.length - listed.length,
    subagents: listed.length,
    runningSubagents: all.reduce(
      (running, { threadId, kind, active, runningSubagentCount }) =>
        running +
        (kind === "subagent" && active ? 1 : 0) +
        unlisted(threadId, runningSubagentCount),
      unlisted(thread.id, thread.runningSubagentCount ?? 0),
    ),
  };
}
