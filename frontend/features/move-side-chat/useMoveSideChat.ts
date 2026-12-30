import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useRouter } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { useGT, useMessages } from "gt-react";

import { useClosedViewStore } from "~/closedViewStore";
import { movePreparingComposerImagesToThread } from "~/components/chat/preparingComposerImages";
import { toastManager } from "~/components/ui/toast";
import {
  composerDraftHasUserContent,
  composerTargetKey,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { newThreadId } from "~/lib/utils";
import { type ThreadSurface, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell, waitForThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { moveBlocker } from "./moveBlocker";

/** The side chats on their way, so that asking twice doesn't make two threads. */
const moving = new Set<string>();

/** Why a move stopped. This shows when the move has ended, so nothing can follow an error. */
const failed = (title: string, description: string) =>
  ({ type: "error", title, description }) as const;

/** The scheduled tasks that post in a thread, or null when the list does not arrive. */
const readScheduledTasks = ({ environmentId, threadId }: ScopedThreadRef) =>
  Effect.runPromise(
    AtomRegistry.getResult(
      appAtomRegistry,
      serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
    ).pipe(
      Effect.map(({ tasks }) => tasks.filter((task) => task.threadId === threadId)),
      Effect.timeout("5 seconds"),
      Effect.orElseSucceed(() => null),
    ),
  );

/**
 * Makes a side chat a thread of its own. T3 Code has no command for that, so this forks the side
 * chat into a new thread and deletes the original. T3 Code keeps the messages that the fork shows.
 * `panelRef` is the thread that can have the side chat open in its right panel.
 */
export function useMoveSideChat() {
  const gt = useGT();
  const messages = useMessages();
  const router = useRouter();
  const fork = useOrchestrationCommand(threadEnvironment.forkFromRun);
  const saveTask = useOrchestrationCommand(serverEnvironment.upsertScheduledTask);
  const deleteThread = useOrchestrationCommand(threadEnvironment.delete);
  const watchPullRequest = useOrchestrationCommand(threadEnvironment.watchPullRequest);

  async function move(sideChatRef: ScopedThreadRef, panelRef: ScopedThreadRef) {
    const { environmentId, threadId } = sideChatRef;
    const sideChat = readThreadShell(sideChatRef);
    // Checked here too, because the side chat can start working while its menu is open.
    if (!sideChat?.latestRun || moveBlocker(sideChat, gt) !== null) return;
    const { runId } = sideChat.latestRun;
    const { pathname } = router.latestLocation;
    const newRef = scopeThreadRef(environmentId, newThreadId());
    const forked = await fork({
      environmentId,
      input: {
        sourceThreadId: threadId,
        targetThreadId: newRef.threadId,
        runId,
        title: sideChat.title,
      },
    });
    if (forked._tag !== "Success") {
      return failed(gt`Could not move the side chat`, atomCommandFailureMessage(forked, messages));
    }
    if (!(await waitForThreadShell(newRef))) {
      return failed(
        gt`Could not finish moving the side chat`,
        gt`The new thread was created, but it did not reach this client. The side chat is still in its thread.`,
      );
    }
    // An unsent message moves along, with any images that T3 Code is still preparing.
    useComposerDraftStore.getState().moveComposerContent(sideChatRef, newRef);
    movePreparingComposerImagesToThread(composerTargetKey(sideChatRef), newRef);
    if (router.latestLocation.pathname === pathname) {
      // This never finishes if a page with unsaved changes keeps the user there, so don't wait.
      void router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(newRef),
      });
    }
    // Deleting a thread also deletes the scheduled tasks that post in it.
    const tasks = await readScheduledTasks(sideChatRef);
    if (!tasks) {
      return failed(gt`Could not delete the side chat`, gt`Its scheduled tasks did not load.`);
    }
    for (const task of tasks) {
      const saved = await saveTask({
        environmentId,
        input: { ...task, threadId: newRef.threadId, requireExisting: true },
      });
      if (saved._tag !== "Success") {
        return failed(
          gt`Could not move the scheduled task "${{ title: task.title }}"`,
          atomCommandFailureMessage(saved, messages),
        );
      }
    }
    // The side chat can get a new message, sent or not, which the new thread wouldn't have.
    const hasNewActivity = () => {
      const current = readThreadShell(sideChatRef);
      return (
        current?.latestRun?.runId !== runId ||
        moveBlocker(current, gt) !== null ||
        composerDraftHasUserContent(useComposerDraftStore.getState().getComposerDraft(sideChatRef))
      );
    };
    const newActivity = failed(gt`Could not delete the side chat`, gt`It has new activity.`);
    // Checked before the watches too, because two threads shouldn't watch one pull request.
    if (hasNewActivity()) return newActivity;
    // A fork starts without pull request watches, and deleting the side chat ends the ones it has.
    const { pullRequests } = readThreadShell(sideChatRef) ?? sideChat;
    for (const { host, repository, number, watch } of pullRequests) {
      if (!watch) continue;
      const watched = await watchPullRequest({
        environmentId,
        input: {
          threadId: newRef.threadId,
          host,
          repository,
          number,
          watching: true,
          until: watch.until,
        },
      });
      if (watched._tag !== "Success") {
        return failed(
          gt`Could not watch pull request #${{ number }} in the new thread`,
          atomCommandFailureMessage(watched, messages),
        );
      }
    }
    if (hasNewActivity()) return newActivity;
    const deleted = await deleteThread({ environmentId, input: { threadId } });
    if (deleted._tag !== "Success") {
      return failed(
        gt`Could not delete the side chat`,
        atomCommandFailureMessage(deleted, messages),
      );
    }
    // As when T3 Code deletes a side chat, so that reopening closed tabs doesn't bring this back.
    const surface: ThreadSurface = { id: `thread:${threadId}`, kind: "thread", threadId };
    useRightPanelStore.getState().closeSurface(panelRef, surface.id);
    useClosedViewStore.getState().forget({ kind: "panel-tab", threadRef: panelRef, surface });
  }

  return async (sideChatRef: ScopedThreadRef, panelRef: ScopedThreadRef) => {
    const key = scopedThreadKey(sideChatRef);
    if (moving.has(key)) return;
    moving.add(key);
    const failure = await move(sideChatRef, panelRef).finally(() => moving.delete(key));
    if (failure) toastManager.add(failure);
  };
}
