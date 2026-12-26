import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { CommandId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import { newMessageId, newThreadId } from "~/lib/utils";
import { readThreadShell } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { agentPrefix } from "../agentName";
import { type AvatarId, saveAvatar } from "../avatars/avatars";
import { type AgentSchedule, scheduledTaskTiming } from "./agentSchedule";
import { agentSetupMessage, scheduledCheckPrompt } from "./agentSetup";

export interface AgentDraft {
  readonly name: string;
  readonly job: string;
  readonly avatar: AvatarId;
  readonly environmentId: EnvironmentId;
  /** null gives the agent its own Scratch folder. */
  readonly projectId: ProjectId | null;
  readonly model: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  /** null when the agent only works when asked. */
  readonly schedule: AgentSchedule | null;
}

/** An agent whose thread exists, but whose setup failed before the end. */
export interface UnfinishedAgent {
  readonly ref: ScopedThreadRef;
  readonly check: ScheduledTaskUpsertInput | null;
}

/**
 * Starts the agent's thread, pins it, turns off auto-settle, and saves its schedule. If a step after
 * the first fails, calling `createAgent` again finishes the existing thread instead of starting
 * another.
 */
export function useCreateAgent({
  unfinished,
  setUnfinished,
  setBusy,
  onCreated,
}: {
  readonly unfinished: UnfinishedAgent | null;
  readonly setUnfinished: (agent: UnfinishedAgent | null) => void;
  readonly setBusy: (busy: boolean) => void;
  readonly onCreated: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [error, setError] = useState<string | null>(null);
  // Blocks a second submit before React re-renders with the busy state.
  const inFlight = useRef(false);
  // T3 Code may have started the thread even when the request looked like it failed. Retrying an
  // unchanged draft reuses these IDs, so T3 Code recognizes the request and doesn't start a second
  // agent.
  const attempted = useRef<{
    key: string;
    threadId: ReturnType<typeof newThreadId>;
    messageId: ReturnType<typeof newMessageId>;
    createdAt: string;
  } | null>(null);
  const openScratch = useOrchestrationCommand(projectEnvironment.openScratch, {
    reportFailure: false,
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const pinThread = useOrchestrationCommand(threadEnvironment.pin, { reportFailure: false });
  const setAutoSettle = useOrchestrationCommand(threadEnvironment.setAutoSettle, {
    reportFailure: false,
  });
  const saveSchedule = useOrchestrationCommand(serverEnvironment.upsertScheduledTask, {
    reportFailure: false,
  });
  const enableSchedule = useOrchestrationCommand(serverEnvironment.setScheduledTaskEnabled, {
    reportFailure: false,
  });

  async function startThread({
    name,
    job,
    avatar,
    environmentId,
    projectId,
    model,
    runtimeMode,
    schedule,
  }: AgentDraft): Promise<UnfinishedAgent> {
    const ownFolder = projectId === null;
    let targetId = projectId;
    if (targetId === null) {
      const scratch = await openScratch({ environmentId, input: {} });
      if (scratch._tag !== "Success") throw squashAtomCommandFailure(scratch);
      targetId = scratch.value.id;
    }
    const agent = { name, job, ownFolder, scheduled: schedule !== null };
    const key = JSON.stringify([environmentId, targetId, agent, model, runtimeMode]);
    if (attempted.current?.key !== key) {
      attempted.current = {
        key,
        threadId: newThreadId(),
        messageId: newMessageId(),
        createdAt: new Date().toISOString(),
      };
    }
    const { threadId, messageId, createdAt } = attempted.current;
    const text = agentSetupMessage({ ...agent, threadId });
    const defaults = {
      modelSelection: model,
      runtimeMode,
      interactionMode: "default" as const,
      createdAt,
    };
    const result = await startTurn({
      environmentId,
      input: {
        commandId: CommandId.make(`persistent-agent-create-${threadId}`),
        threadId,
        message: { messageId, role: "user", text, attachments: [] },
        ...defaults,
        bootstrap: {
          createThread: {
            projectId: targetId,
            title: agentPrefix + name,
            ...defaults,
            branch: null,
            worktreePath: null,
          },
        },
      },
    });
    if (result._tag !== "Success") throw squashAtomCommandFailure(result);
    const ref = scopeThreadRef(environmentId, threadId);
    saveAvatar(ref, avatar);
    if (!schedule) return { ref, check: null };
    // The checks need the full path, because the folder stays behind if the thread moves to a project.
    const folder =
      "projection" in result.value ? result.value.projection.thread.worktreePath : null;
    return {
      ref,
      check: {
        // T3 Code derives the task's ID from this one, so a retry updates the task instead of
        // adding another.
        commandId: CommandId.make(`persistent-agent-schedule-${threadId}`),
        title: gt`${name}: scheduled check`,
        prompt: scheduledCheckPrompt({ name, threadId, ownFolder, folder }),
        enabled: true,
        ...scheduledTaskTiming(schedule),
        projectId: targetId,
        threadId,
        threadMode: "fresh_session",
        workspaceStrategy: { type: "root" },
        modelSelection: model,
        runtimeMode,
        interactionMode: "default",
        creationSource: "web",
      },
    };
  }

  /** `draft` is null while the form is incomplete, which only matters before the thread exists. */
  async function createAgent(draft: AgentDraft | null) {
    if (inFlight.current || (!unfinished && !draft)) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let agent = unfinished;
    try {
      if (!agent && draft) agent = await startThread(draft);
      if (!agent) return;
      const { ref, check } = agent;
      const target = { environmentId: ref.environmentId, input: { threadId: ref.threadId } };
      const pin = await pinThread(target);
      if (pin._tag !== "Success") {
        setError(gt`The agent was created but could not be pinned. Retry to finish setup.`);
        return;
      }
      const settle = await setAutoSettle({ ...target, input: { ...target.input, enabled: false } });
      if (settle._tag !== "Success") {
        setError(
          gt`The agent is pinned, but auto-settle could not be turned off. Retry to finish setup.`,
        );
        return;
      }
      if (check) {
        // An unfinished agent may have moved to another project since.
        const projectId = readThreadShell(ref)?.projectId ?? check.projectId;
        const { environmentId, threadId } = ref;
        // The reply to an earlier save may have been lost. T3 Code detaches that schedule from its
        // thread if `projectId` is out of date, so a retry saves it paused and only turns on an
        // attached one.
        const input = { ...check, projectId, enabled: !unfinished };
        const saved = await saveSchedule({ environmentId, input });
        let task = saved._tag === "Success" ? saved.value.task : null;
        if (task?.threadId === threadId && !task.enabled) {
          const on = await enableSchedule({ environmentId, input: { id: task.id, enabled: true } });
          task = on._tag === "Success" ? on.value.task : null;
        }
        if (task?.threadId !== threadId) {
          setError(gt`The agent is ready, but its schedule isn’t. Retry to finish setup.`);
          return;
        }
      }
      agent = null;
      onCreated(ref);
    } catch (cause) {
      setError(thrownErrorMessage(cause, messages) ?? gt`Could not finish adding the agent.`);
    } finally {
      setUnfinished(agent);
      setBusy(false);
      inFlight.current = false;
    }
  }

  return { createAgent, error, clearError: () => setError(null) };
}
