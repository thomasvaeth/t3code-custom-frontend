import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import type { NewThreadHandler } from "~/hooks/useHandleNewThread";
import { readThreadShell } from "~/state/entities";
import type { PersistentAgent } from "../sidebarThreads";
import { useWorkThreadGroups } from "./useWorkThreadGroups";

export function useNewWorkThread(openDraft: NewThreadHandler) {
  const gt = useGT();
  const { ensureGroup } = useWorkThreadGroups();
  return async (agent: PersistentAgent) => {
    try {
      const thread = readThreadShell(scopeThreadRef(agent.thread.environmentId, agent.thread.id));
      if (!thread || thread.archivedAt !== null) return;
      const group = await ensureGroup(thread, agent.name);
      if (!group) return;

      await openDraft(scopeProjectRef(thread.environmentId, thread.projectId), {
        group,
        branch: thread.branch,
        worktreePath: thread.worktreePath,
        envMode: thread.worktreePath ? "worktree" : "local",
        startFromOrigin: false,
      });
    } catch {
      toastManager.add({ type: "error", title: gt`Could not open a work thread` });
    }
  };
}
