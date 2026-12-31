import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import type { PersistentAgent } from "../sidebarThreads";

/** Thread keys and when their last unread reply came in. */
const repliesSchema = Schema.Record(Schema.String, Schema.String);
const NO_REPLIES: typeof repliesSchema.Type = {};

/**
 * Keys of the agents with a reply nobody has opened. T3 Code only looks at a thread's latest run,
 * so a later check that finds nothing or gets stopped would clear the mark of an unread report.
 * This device remembers the report until the thread is opened.
 */
export function useUnreadReplies(agents: readonly PersistentAgent[]): ReadonlySet<string> {
  const [saved, setSaved] = useLocalStorage(
    "t3code:persistent-agent-unread",
    NO_REPLIES,
    repliesSchema,
  );
  const unread: Record<string, string> = {};
  for (const { thread } of agents) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    // The sidebar's threads can also count as unread for a side chat, which isn't the agent's reply.
    const hasReply = hasUnseenCompletion({ ...thread, sideChatWork: undefined });
    const repliedAt =
      thread.latestRun?.status === "completed" && hasReply
        ? thread.latestRun.completedAt
        : saved[key];
    if (repliedAt && thread.lastVisitedAt && repliedAt > thread.lastVisitedAt) {
      unread[key] = repliedAt;
    }
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves replies on this device as T3 Code reports them
  useEffect(() => {
    if (Object.entries(unread).some(([key, repliedAt]) => saved[key] !== repliedAt)) {
      // Merged, because `agents` is incomplete until every machine’s threads have loaded.
      setSaved((current) => ({ ...current, ...unread }));
    }
  });
  return new Set(Object.keys(unread));
}
