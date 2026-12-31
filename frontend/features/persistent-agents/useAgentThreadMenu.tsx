import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { pinnedAgentName } from "./agentName";
import { EditAgentDialog } from "./edit/EditAgentDialog";
import type { PersistentAgent } from "./sidebarThreads";
import { HandoffBriefDialog } from "./work-threads/HandoffBriefDialog";
import {
  type AgentHandoffMenuId,
  isAgentHandoffMenuId,
  useAgentHandoffs,
} from "./work-threads/useAgentHandoffs";

type AgentMenuId = "rename-agent" | "edit-agent" | AgentHandoffMenuId;

export function isAgentMenuId(id: string): id is AgentMenuId {
  return id === "rename-agent" || id === "edit-agent" || isAgentHandoffMenuId(id);
}

/** Adds this feature's actions to T3 Code's thread menu and shows what they open. */
export function useAgentThreadMenu(
  agents: readonly PersistentAgent[],
  canEditGroups: (environmentId: EnvironmentId) => boolean,
  environmentLabels: ReadonlyMap<EnvironmentId, string>,
  visibleTileKeys: readonly string[],
) {
  const gt = useGT();
  const handoffs = useAgentHandoffs(agents, canEditGroups, environmentLabels);
  const [editing, setEditing] = useState<EnvironmentThreadShell | null>(null);
  const [renamingRef, setRenamingRef] = useState<ScopedThreadRef | null>(null);
  const renamingKey = renamingRef && scopedThreadKey(renamingRef);
  const canRename = useEnvironmentScope(
    renamingRef?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  // End the rename once its tile or the access is gone, or the input returns later and takes focus.
  if (renamingKey && !(canRename && visibleTileKeys.includes(renamingKey))) setRenamingRef(null);

  function menuFor(thread: EnvironmentThreadShell) {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const readCanRename = () =>
      readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope);
    const handoff = handoffs.menuFor(thread);
    return {
      /** Returns one of T3 Code's menu items together with the actions that belong beside it. */
      withActions<T extends string>(item: ContextMenuItem<T>): ContextMenuItem<T | AgentMenuId>[] {
        if (item.id === "rename" && pinnedAgentName(thread)) {
          return [
            // T3 Code renames a thread in its row. An agent has a tile instead.
            visibleTileKeys.includes(scopedThreadKey(ref))
              ? { ...item, id: "rename-agent", disabled: !readCanRename() }
              : item,
            { id: "edit-agent", label: gt`Edit agent…` },
          ];
        }
        return handoff && item.id === "copy-thread" ? [...handoff.menuItems, item] : [item];
      },
      async run(id: AgentMenuId) {
        if (id === "edit-agent") return setEditing(thread);
        if (id !== "rename-agent") return handoff?.run(id);
        if (readCanRename()) return setRenamingRef(ref);
        // The access was lost while the menu was open. T3 Code says the same about its threads.
        toastManager.add({
          type: "error",
          title: gt`Thread action unavailable`,
          description: gt`This connection cannot change one or more selected threads.`,
        });
      },
    };
  }

  const { request, closeBrief, prepareBrief, sendBrief } = handoffs;
  return {
    menuFor,
    renaming: renamingKey ? { key: renamingKey, close: () => setRenamingRef(null) } : null,
    dialog: editing ? (
      <EditAgentDialog thread={editing} close={() => setEditing(null)} />
    ) : request ? (
      <HandoffBriefDialog
        request={request}
        close={closeBrief}
        prepare={prepareBrief}
        send={sendBrief}
      />
    ) : null,
  };
}
