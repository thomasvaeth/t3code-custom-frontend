import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { useState } from "react";

import { pinnedAgentName } from "./agentName";
import { EditAgentDialog } from "./edit/EditAgentDialog";
import type { PersistentAgent } from "./sidebarThreads";
import { HandoffBriefDialog } from "./work-threads/HandoffBriefDialog";
import {
  type AgentHandoffMenuId,
  isAgentHandoffMenuId,
  useAgentHandoffs,
} from "./work-threads/useAgentHandoffs";

type AgentMenuId = "edit-agent" | AgentHandoffMenuId;

export function isAgentMenuId(id: string): id is AgentMenuId {
  return id === "edit-agent" || isAgentHandoffMenuId(id);
}

/** Adds this feature's actions to T3 Code's thread menu and renders the dialogs they open. */
export function useAgentThreadMenu(
  agents: readonly PersistentAgent[],
  canEditGroups: (environmentId: EnvironmentId) => boolean,
  environmentLabels: ReadonlyMap<EnvironmentId, string>,
) {
  const gt = useGT();
  const handoffs = useAgentHandoffs(agents, canEditGroups, environmentLabels);
  const [editing, setEditing] = useState<EnvironmentThreadShell | null>(null);

  function menuFor(thread: EnvironmentThreadShell) {
    const handoff = handoffs.menuFor(thread);
    return {
      /** Returns one of T3 Code's menu items together with the actions that belong beside it. */
      withActions<T extends string>(item: ContextMenuItem<T>): ContextMenuItem<T | AgentMenuId>[] {
        if (item.id === "rename" && pinnedAgentName(thread)) {
          return [item, { id: "edit-agent", label: gt`Edit agent…` }];
        }
        return handoff && item.id === "copy-thread" ? [...handoff.menuItems, item] : [item];
      },
      async run(id: AgentMenuId) {
        if (id === "edit-agent") setEditing(thread);
        else await handoff?.run(id);
      },
    };
  }

  const { request, closeBrief, prepareBrief, sendBrief } = handoffs;
  return {
    menuFor,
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
