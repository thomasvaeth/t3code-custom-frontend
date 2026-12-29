import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useRouter } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { useClosedViewStore } from "~/closedViewStore";
import { movePreparingComposerImagesToThread } from "~/components/chat/preparingComposerImages";
import { toastManager } from "~/components/ui/toast";
import { composerTargetKey, useComposerDraftStore } from "~/composerDraftStore";
import { refreshArchivedThreadsForEnvironment } from "~/lib/archivedThreadsState";
import { newThreadId } from "~/lib/utils";
import { type ThreadSurface, useRightPanelStore } from "~/rightPanelStore";
import { readThreadShell, waitForThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { moveBlocker } from "./moveBlocker";

/** The side chats on their way, so that asking twice doesn't make two threads. */
const moving = new Set<string>();

/**
 * Makes a side chat a thread of its own. T3 Code has no command for that, so this forks the side
 * chat into a new thread and archives the original. `panelRef` is the thread that can have the side
 * chat open in its right panel.
 */
export function useMoveSideChat() {
  const gt = useGT();
  const messages = useMessages();
  const router = useRouter();
  const fork = useOrchestrationCommand(threadEnvironment.forkFromRun);
  const archive = useOrchestrationCommand(threadEnvironment.archive);
  const watchPullRequest = useOrchestrationCommand(threadEnvironment.watchPullRequest);
  const showError = (title: string, description: string) =>
    toastManager.add({ type: "error", title, description });

  async function move(sideChatRef: ScopedThreadRef, panelRef: ScopedThreadRef) {
    const { environmentId, threadId } = sideChatRef;
    const sideChat = readThreadShell(sideChatRef);
    // Checked here too, because the side chat can start working while its menu is open.
    if (!sideChat?.latestRun || moveBlocker(sideChat, gt) !== null) return;
    const { pathname } = router.latestLocation;
    const newRef = scopeThreadRef(environmentId, newThreadId());
    const forked = await fork({
      environmentId,
      input: {
        sourceThreadId: threadId,
        targetThreadId: newRef.threadId,
        runId: sideChat.latestRun.runId,
        title: sideChat.title,
      },
    });
    if (forked._tag !== "Success") {
      showError(gt`Could not move the side chat`, atomCommandFailureMessage(forked, messages));
      return;
    }
    if (!(await waitForThreadShell(newRef))) {
      showError(
        gt`Could not finish moving the side chat`,
        gt`The new thread was created, but it did not reach this client. The side chat is still in its thread.`,
      );
      return;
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
    // The side chat can have a new message by now. The new thread wouldn't have it, and archiving
    // would cancel it.
    const current = readThreadShell(sideChatRef);
    if (
      current?.latestRun?.runId !== sideChat.latestRun.runId ||
      moveBlocker(current, gt) !== null
    ) {
      showError(gt`Could not archive the side chat`, gt`It has new activity.`);
      return;
    }
    const archived = await archive({ environmentId, input: { threadId } });
    if (archived._tag !== "Success") {
      showError(gt`Could not archive the side chat`, atomCommandFailureMessage(archived, messages));
      return;
    }
    refreshArchivedThreadsForEnvironment(environmentId);
    // As when T3 Code deletes a side chat, so that reopening closed tabs doesn't bring this back.
    const surface: ThreadSurface = { id: `thread:${threadId}`, kind: "thread", threadId };
    useRightPanelStore.getState().closeSurface(panelRef, surface.id);
    useClosedViewStore.getState().forget({ kind: "panel-tab", threadRef: panelRef, surface });
    // Archiving ended the side chat's pull request watches, and a fork starts without them.
    for (const { host, repository, number, watch } of current.pullRequests) {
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
        showError(
          gt`Could not keep watching pull request #${{ number }}`,
          atomCommandFailureMessage(watched, messages),
        );
      }
    }
  }

  return async (sideChatRef: ScopedThreadRef, panelRef: ScopedThreadRef) => {
    const key = scopedThreadKey(sideChatRef);
    if (moving.has(key)) return;
    moving.add(key);
    await move(sideChatRef, panelRef).finally(() => moving.delete(key));
  };
}
