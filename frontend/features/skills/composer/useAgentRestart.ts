import { useAtom, useAtomValue } from "@effect/atom-react";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isPullRequestWatchTask } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Atom from "effect/reactivity/Atom";

import { useQuietThreadShell } from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { useEnvironmentQuery } from "~/state/query";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { skillsChangedAt } from "../machine/changeSkills";

/** The last change to the skills that a chat has restarted its agent for. */
const restartedFor = Atom.family((threadId: ThreadId | null) =>
  Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel(`t3code-skills:restarted-for:${threadId}`)),
);

/**
 * Restarts the agent in a chat that's older than the last change to the skills, for right before a
 * message is sent. Codex only reads which skills are off when it starts, and in a quiet chat,
 * Claude only looks for new links every 30 seconds. What the agent still runs would end too, so
 * the change waits for that.
 */
export function useAgentRestart({
  environmentId,
  threadId,
  agent,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly agent: ServerProvider | null;
}): () => void {
  const thread = useQuietThreadShell(threadId && { environmentId, threadId });
  const changedAt = useAtomValue(skillsChangedAt(environmentId));
  const [lastChange, setLastChange] = useAtom(restartedFor(threadId));
  const isBehind =
    (agent?.driver === "claudeAgent" || agent?.driver === "codex") &&
    thread !== null &&
    changedAt > Math.max(lastChange, Date.parse(thread.createdAt));
  const { data: found } = useEnvironmentQuery(
    isBehind ? previewEnvironment.discoveredServers({ environmentId, input: {} }) : null,
  );
  // A job that the agent detached, as with `nohup … &`, doesn't show up in any of these. It also ends
  // whenever T3 Code closes the agent by itself, like after a few quiet minutes.
  const isRunning =
    threadRuntimeIsActive(thread?.runtime) ||
    thread?.pendingBackgroundTasks.some((task) => !isPullRequestWatchTask(task)) ||
    found === null ||
    found.servers.some(({ agent }) => agent?.threadId === threadId);
  const stopSession = useAtomCommand(threadEnvironment.stopSession, { reportFailure: false });

  return async () => {
    if (!isBehind || isRunning) return;
    // Already now, or a second message that follows right away would end the first one's turn.
    setLastChange(changedAt);
    const stopped = await stopSession({ environmentId, input: { threadId: thread.id } });
    if (stopped._tag === "Failure") setLastChange(lastChange);
  };
}
