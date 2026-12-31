import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadListWokeAt } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";
import { n, part, plural, select, type useGT } from "gt-react";

import { useSnoozeWakeClock } from "~/components/Sidebar.logic";
import { useQuietThreadShell, useQuietThreadShells } from "~/state/entities";

/**
 * Results come first, because they can be acted on now and a running side chat can't. T3 Code has
 * limited before failed, but a limit can last for hours and would hide the failure until then.
 */
const STATUSES = ["failed", "limited", "done", "working", "waiting"] as const;
type SideChatStatus = (typeof STATUSES)[number];

/** What a thread's row shows for its side chats. */
interface SideChatWork {
  /**
   * The first of `STATUSES` that any of them has. One that waits isn't running itself, but something
   * it started is, such as a subagent.
   */
  readonly status: SideChatStatus;
  /** How many have that status. The ones that wait count as working if another one is. */
  readonly count: number;
}

/**
 * A thread in the sidebar, with the work of its side chats if its row shows that. The patch lets T3
 * Code's `threadStatus.ts` read a result here, so that a collapsed group or project shows it too.
 */
type SidebarThread = EnvironmentThreadShell & { readonly sideChatWork?: SideChatWork };

/** Whether the row says something about the thread itself, such as Input or Done. */
function hasOwnStatus(thread: EnvironmentThreadShell) {
  return (
    resolveThreadListRowStatus(thread) !== "ready" ||
    hasUnseenCompletion(thread) ||
    // Counts a thread that is still snoozed as woken, because its row then says when it wakes.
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
  const { status } = sideChatWork;
  // T3 Code's own mark for a thread that only has work elsewhere. It puts the thread under Working.
  const remoteWorking = status === "working" || status === "waiting";
  const copy = { ...thread, remoteWorking, sideChatWork };
  copies.set(thread, copy);
  return copy;
}

/**
 * Which of `STATUSES` T3 Code would show for a side chat if it had a row. Null for any other, such as
 * a request, which T3 Code already shows on the thread.
 */
function sideChatRowStatus(sideChat: EnvironmentThreadShell, now: string): SideChatStatus | null {
  // T3 Code puts a snoozed thread away until it wakes, even while it runs.
  if (effectiveSnoozed(sideChat, { now })) return null;
  const status = resolveThreadListRowStatus(sideChat);
  if (status === "working" || status === "waiting") return status;
  if (status === "preparing") return "working";
  // Settling a side chat puts its result away, but doesn't stop it.
  if (sideChat.settledOverride === "settled") return null;
  if (status === "failed" || status === "limited") return status;
  return status === "ready" && hasUnseenCompletion(sideChat) ? "done" : null;
}

/** How a side chat ended, for as long as its thread's row can show that. */
export function sideChatResult(sideChat: EnvironmentThreadShell, now: string) {
  const status = sideChatRowStatus(sideChat, now);
  return status === "working" || status === "waiting" ? null : status;
}

function combine(statuses: ReadonlyArray<SideChatStatus>): SideChatWork | undefined {
  const status = STATUSES.find((candidate) => statuses.includes(candidate));
  if (!status) return undefined;
  const counted = status === "working" ? [status, "waiting"] : [status];
  return { status, count: statuses.filter((other) => counted.includes(other)).length };
}

/**
 * Lets a thread that is done and read show that a side chat of it is at work, and then how it ended.
 * T3 Code has the side chats among its sidebar's threads, although the sidebar doesn't list them.
 */
export function showSideChatWork(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  now: string,
): ReadonlyArray<EnvironmentThreadShell> {
  const work = new Map<string, SideChatStatus[]>();
  for (const thread of threads) {
    const { sideChat, parentThreadId } = thread.lineage;
    if (!sideChat || parentThreadId === null || thread.archivedAt !== null) continue;
    const status = sideChatRowStatus(thread, now);
    if (status === null) continue;
    const parentKey = scopedThreadKey(scopeThreadRef(thread.environmentId, parentThreadId));
    const others = work.get(parentKey);
    if (others) others.push(status);
    else work.set(parentKey, [status]);
  }
  if (work.size === 0) return threads;
  return threads.map((thread) =>
    withSideChatWork(
      thread,
      combine(work.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))) ?? []),
    ),
  );
}

/**
 * T3 Code's `useQuietThreadShells` with the work of side chats, for the sidebar. It reads the list
 * itself because React Compiler only caches the result in a hook that calls another hook.
 */
export function useThreadsWithSideChatWork(live: boolean) {
  const threads = useQuietThreadShells(live);
  // A side chat itself doesn't change when its snooze ends.
  const wakeClock = useSnoozeWakeClock(threads);
  return showSideChatWork(threads, new Date(wakeClock).toISOString());
}

/** The same for one of those threads, because T3 Code's rows read their thread again. */
export function useThreadWithSideChatWork(listed: SidebarThread) {
  const thread = useQuietThreadShell(scopeThreadRef(listed.environmentId, listed.id));
  return thread && withSideChatWork(thread, listed.sideChatWork);
}

/** The icons and colors that T3 Code has for these statuses. */
const LOOKS = {
  failed: { icon: "failed", className: "text-error-foreground" },
  limited: { icon: "failed", className: "text-warning-foreground" },
  done: { icon: "done", className: "text-success-foreground" },
  working: { icon: "working", className: "text-info-foreground" },
  waiting: { icon: "waiting", className: "text-muted-foreground" },
} as const;

/** The status of a thread whose row shows the work of its side chats, or null for any other. */
export function sideChatStatus({ sideChatWork }: SidebarThread, gt: ReturnType<typeof useGT>) {
  if (!sideChatWork) return null;
  const { status, count } = sideChatWork;
  const label = gt`${select(
    { status },
    {
      failed: part`${plural({ count }, { one: part`Side chat failed`, other: part`${n} side chats failed` })}`,
      limited: part`${plural({ count }, { one: part`Side chat limited`, other: part`${n} side chats limited` })}`,
      done: part`${plural({ count }, { one: part`Side chat done`, other: part`${n} side chats done` })}`,
      other: part`${plural({ count }, { one: part`Side chat`, other: part`${n} side chats` })}`,
    },
  )}`;
  return { label, ...LOOKS[status] };
}
