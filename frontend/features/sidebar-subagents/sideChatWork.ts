import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadListWokeAt } from "@t3tools/client-runtime/state/thread-list";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";
import { n, part, plural, type useGT } from "gt-react";

import { useQuietThreadShell, useQuietThreadShells } from "~/state/entities";

/** The side chats of a thread that are at work. */
interface SideChatWork {
  readonly count: number;
  /** None of them is running. They wait for something they started, such as a subagent. */
  readonly waiting: boolean;
}

/** A thread in the sidebar, with the work of its side chats if its row shows that. */
type SidebarThread = EnvironmentThreadShell & { readonly sideChatWork?: SideChatWork };

/** Whether the row says something about the thread itself, such as Input or Done. */
function hasOwnStatus(thread: EnvironmentThreadShell) {
  return (
    resolveThreadListRowStatus(thread) !== "ready" ||
    hasUnseenCompletion(thread) ||
    // Counts a thread that is still snoozed as woken. Nothing in the thread changes when it wakes,
    // so the sidebar wouldn't ask again.
    resolveThreadListWokeAt(thread, { now: INDEFINITE_SNOOZE_UNTIL }) !== null
  );
}

/** One copy of each thread, so that its row doesn't render again when only other threads change. */
const copies = new WeakMap<EnvironmentThreadShell, SidebarThread>();

function withSideChatWork(
  thread: EnvironmentThreadShell,
  sideChatWork: SideChatWork | undefined,
): SidebarThread {
  if (!sideChatWork || hasOwnStatus(thread)) return thread;
  const last = copies.get(thread);
  if (last && Equal.equals(last.sideChatWork, sideChatWork)) return last;
  // T3 Code's own mark for a thread that only has work elsewhere. It puts the thread under Working.
  const copy = { ...thread, remoteWorking: true, sideChatWork };
  copies.set(thread, copy);
  return copy;
}

/**
 * Lets a thread that is done and read show as working while a side chat of it is at work. T3 Code
 * has the side chats among its sidebar's threads, although the sidebar doesn't list them.
 */
export function showSideChatWork(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  const work = new Map<string, SideChatWork>();
  for (const thread of threads) {
    const { sideChat, parentThreadId } = thread.lineage;
    if (!sideChat || parentThreadId === null || thread.archivedAt !== null) continue;
    const status = resolveThreadListStatus(thread);
    const waiting = status === "waiting";
    if (!waiting && status !== "working" && status !== "preparing") continue;
    const parentKey = scopedThreadKey(scopeThreadRef(thread.environmentId, parentThreadId));
    const others = work.get(parentKey);
    work.set(parentKey, {
      count: (others?.count ?? 0) + 1,
      waiting: waiting && (others?.waiting ?? true),
    });
  }
  if (work.size === 0) return threads;
  return threads.map((thread) =>
    withSideChatWork(
      thread,
      work.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))),
    ),
  );
}

/**
 * T3 Code's `useQuietThreadShells` with the work of side chats, for the sidebar. It reads the list
 * itself because React Compiler only caches the result in a hook that calls another hook.
 */
export function useThreadsWithSideChatWork(live: boolean) {
  const threads = useQuietThreadShells(live);
  return showSideChatWork(threads);
}

/** The same for one of those threads, because T3 Code's rows read their thread again. */
export function useThreadWithSideChatWork(listed: SidebarThread) {
  const thread = useQuietThreadShell(scopeThreadRef(listed.environmentId, listed.id));
  return thread && withSideChatWork(thread, listed.sideChatWork);
}

/** The status of a thread whose row shows the work of its side chats, or null for any other. */
export function sideChatStatus({ sideChatWork }: SidebarThread, gt: ReturnType<typeof useGT>) {
  if (!sideChatWork) return null;
  const { count, waiting } = sideChatWork;
  const label = gt`${plural({ count }, { one: part`Side chat`, other: part`${n} side chats` })}`;
  // The icons and colors of T3 Code's Waiting and Working.
  return waiting
    ? { label, icon: "waiting" as const, className: "text-muted-foreground" }
    : { label, icon: "working" as const, className: "text-info-foreground" };
}
