import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { CommandId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { isListedThreadLineage, sameThreadGroup } from "@t3tools/contracts/orchestrationV2";
import {
  formatComposerContextReference,
  threadContextRecord,
} from "@t3tools/shared/composerContextReferences";
import { useGT } from "gt-react";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { newMessageId } from "~/lib/utils";
import { readThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { pinnedAgentName } from "../agentName";
import type { PersistentAgent } from "../sidebarThreads";
import { useWorkThreadGroups } from "./useWorkThreadGroups";

type AgentHandoffMenuId = "agent-handoff" | "agent-handoff-brief" | `agent-handoff:${string}`;

interface HandoffDestination {
  readonly ref: ScopedThreadRef;
  readonly label: string;
  readonly detail: string | undefined;
}

export interface HandoffBriefRequest {
  readonly thread: EnvironmentThreadShell;
  readonly destinations: readonly HandoffDestination[];
}

/**
 * A brief whose work thread is already assigned to the agent. Retrying the same object repeats its
 * command and message IDs, so T3 Code can't deliver the brief twice.
 */
export interface PreparedHandoffBrief {
  readonly environmentId: EnvironmentId;
  readonly input: StartThreadTurnInput;
}

export function isAgentHandoffMenuId(id: string): id is AgentHandoffMenuId {
  return id === "agent-handoff" || id === "agent-handoff-brief" || id.startsWith("agent-handoff:");
}

function isGroupable(thread: EnvironmentThreadShell) {
  return (
    thread.archivedAt === null &&
    thread.deletedAt === null &&
    thread.delegatedFrom == null &&
    thread.workflowRun == null &&
    isListedThreadLineage(thread.lineage)
  );
}

export function useAgentHandoffs(
  agents: readonly PersistentAgent[],
  canEditGroups: (environmentId: EnvironmentId) => boolean,
  environmentLabels: ReadonlyMap<EnvironmentId, string>,
) {
  const gt = useGT();
  const { ensureGroup, setGroups } = useWorkThreadGroups();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [request, setRequest] = useState<HandoffBriefRequest | null>(null);

  function readAgent(ref: ScopedThreadRef) {
    const home = readThreadShell(ref);
    const name = home && pinnedAgentName(home);
    return home && isGroupable(home) && name && canEditGroups(home.environmentId)
      ? { home, name }
      : null;
  }

  /** Returns null when a group update failed, after `setGroups` has shown a toast. */
  async function assignThread(thread: EnvironmentThreadShell, destination: ScopedThreadRef) {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const current = readThreadShell(ref);
    const agent = readAgent(destination);
    // Both threads can change while the menu or dialog is open, so check them again. If the work
    // thread's group changed, continue only when it's already in this agent's group.
    if (
      !current ||
      !isGroupable(current) ||
      pinnedAgentName(current) ||
      !canEditGroups(current.environmentId) ||
      !agent ||
      (!sameThreadGroup(current.group, thread.group) &&
        (!agent.home.group || agent.home.group.id !== current.group?.id))
    ) {
      throw new Error(gt`Thread or agent changed. Open the menu and try again.`);
    }
    const { home, name } = agent;
    const group = await ensureGroup(home, name);
    if (!group) return null;
    if (current.group?.id !== group.id) {
      const failed = await setGroups([{ thread: current, group }]);
      if (failed.length > 0) return null;
    }
    return { home, name, sourceRef: ref, sourceTitle: current.title };
  }

  async function prepareBrief(
    thread: EnvironmentThreadShell,
    destination: ScopedThreadRef,
    brief: string,
  ): Promise<PreparedHandoffBrief> {
    const assigned = await assignThread(thread, destination);
    if (!assigned) throw new Error(gt`Could not assign the work thread. Try again.`);
    const { home, sourceRef, sourceTitle } = assigned;
    const reference = threadContextRecord(sourceRef, sourceTitle);
    const messageId = newMessageId();
    return {
      environmentId: destination.environmentId,
      input: {
        commandId: CommandId.make(`persistent-agent-handoff-${messageId}`),
        threadId: destination.threadId,
        message: {
          messageId,
          role: "user",
          text: `${formatComposerContextReference(reference)}\n\n${brief.trim()}`,
          attachments: [],
          context: { version: 1, records: [reference] },
        },
        runtimeMode: home.runtimeMode,
        interactionMode: home.interactionMode,
        dispatchMode: "queue",
      },
    };
  }

  async function sendBrief(handoff: PreparedHandoffBrief) {
    const destination = scopeThreadRef(handoff.environmentId, handoff.input.threadId);
    const agent = readAgent(destination);
    if (!agent) throw new Error(gt`The receiving agent is no longer available.`);
    const result = await startTurn(handoff);
    if (result._tag !== "Success") throw squashAtomCommandFailure(result);
    toastManager.add({ type: "success", title: gt`Brief sent to ${agent.name}` });
  }

  function menuFor(thread: EnvironmentThreadShell) {
    if (!isGroupable(thread) || pinnedAgentName(thread) || !canEditGroups(thread.environmentId))
      return null;

    const destinations = agents.flatMap(({ thread: home, name }) => {
      if (!isGroupable(home) || !canEditGroups(home.environmentId)) {
        return [];
      }
      const ref = scopeThreadRef(home.environmentId, home.id);
      const detail = environmentLabels.get(home.environmentId);
      return [{ ref, label: name, detail, groupId: home.group?.id }];
    });
    if (destinations.length === 0) return null;

    const moveChoices = destinations.filter(
      ({ groupId }) => !groupId || groupId !== thread.group?.id,
    );
    const menuItems: ContextMenuItem<AgentHandoffMenuId>[] = [];
    if (moveChoices.length > 0) {
      menuItems.push({
        id: "agent-handoff",
        label: gt`Move to agent`,
        children: moveChoices.map(({ ref, label, detail }) => ({
          id: `agent-handoff:${scopedThreadKey(ref)}`,
          label,
          ...(detail ? { detail } : {}),
        })),
      });
    }
    menuItems.push({ id: "agent-handoff-brief", label: gt`Hand off with a brief` });
    return {
      menuItems,
      async run(id: AgentHandoffMenuId) {
        if (id === "agent-handoff-brief") {
          setRequest({ thread, destinations });
          return;
        }
        const destination = moveChoices.find(
          ({ ref }) => id === `agent-handoff:${scopedThreadKey(ref)}`,
        );
        if (!destination) return;
        try {
          const assigned = await assignThread(thread, destination.ref);
          if (assigned) toastManager.add({ type: "success", title: gt`Moved to ${assigned.name}` });
        } catch (error) {
          toastManager.add({
            type: "error",
            title:
              error instanceof Error ? error.message : gt`Could not move the thread to an agent`,
          });
        }
      },
    };
  }

  return { menuFor, request, closeBrief: () => setRequest(null), prepareBrief, sendBrief };
}
