import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { canForkFromRun } from "@t3tools/client-runtime/state/thread-workflows";
import {
  backgroundWorkHoldsCompletion,
  isPullRequestWatchTask,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import type { useGT } from "gt-react";

/** Says when a side chat can move to Threads, or null when it can now. */
export function moveBlocker(sideChat: EnvironmentThreadShell | null, gt: ReturnType<typeof useGT>) {
  if (!sideChat?.latestRun) return gt`Available after the first message.`;
  // Deleting the side chat cancels unfinished turns and messages in line, which set `handoffBlocked`,
  // and stops work that the agent waits for. Only pull request watches move along.
  const work = sideChat.pendingBackgroundTasks.filter((task) => !isPullRequestWatchTask(task));
  if (sideChat.source.handoffBlocked || backgroundWorkHoldsCompletion(work)) {
    return gt`Available when the side chat finishes.`;
  }
  // The last turn was undone. T3 Code can't fork from it, and doesn't list the one before it.
  return canForkFromRun(sideChat.latestRun) ? null : gt`Available after the next message.`;
}
