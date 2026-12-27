import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { CommandId, type MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ScheduledTask, ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import { useGT } from "gt-react";
import { useRef } from "react";

import { newMessageId } from "~/lib/utils";
import { readProject, readThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { pinnedAgentName } from "../agentName";
import { scheduleAddedMessage, scheduledCheckPrompt } from "../create/agentSetup";
import {
  type AgentSchedule,
  agentScheduledTask,
  scheduledTaskTiming,
} from "../schedule/agentSchedule";

/** Saves the schedule of the agent in `ref`. `task` is the schedule it has now, if any. */
export function useSaveAgentSchedule(ref: ScopedThreadRef, task: ScheduledTask | undefined) {
  const gt = useGT();
  const sentMessage = useRef<{ id: MessageId; text: string } | null>(null);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const saveTask = useOrchestrationCommand(serverEnvironment.upsertScheduledTask, {
    reportFailure: false,
  });
  const setTaskEnabled = useOrchestrationCommand(serverEnvironment.setScheduledTaskEnabled, {
    reportFailure: false,
  });
  const { environmentId, threadId } = ref;

  /** A retry repeats the message's IDs, so T3 Code can't deliver it twice. */
  async function sendMessage(thread: EnvironmentThreadShell, text: string) {
    if (sentMessage.current?.text !== text) sentMessage.current = { id: newMessageId(), text };
    const { id: messageId } = sentMessage.current;
    const sent = await startTurn({
      environmentId,
      input: {
        commandId: CommandId.make(`persistent-agent-schedule-added-${messageId}`),
        threadId,
        message: { messageId, role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        dispatchMode: "queue",
      },
    });
    if (sent._tag !== "Success") throw squashAtomCommandFailure(sent);
  }

  /** null pauses the schedule instead of deleting it, so turning it on again restores its times. */
  return async (schedule: AgentSchedule | null) => {
    if (!schedule) {
      if (!task) return;
      const input = { id: task.id, enabled: false };
      const paused = await setTaskEnabled({ environmentId, input });
      if (paused._tag !== "Success") throw squashAtomCommandFailure(paused);
      return;
    }
    const thread = readThreadShell(ref);
    const name = thread && pinnedAgentName(thread);
    if (!name) throw new Error(gt`The agent is no longer available.`);
    const { projectId, modelSelection, runtimeMode } = thread;
    let input: ScheduledTaskUpsertInput;
    if (task) {
      const timing = scheduledTaskTiming(schedule);
      input = { ...task, ...timing, requireExisting: true, enabled: true, projectId };
    } else {
      const project = readProject(scopeProjectRef(environmentId, projectId));
      const folder = project?.isScratch ? thread.worktreePath : null;
      const agent = { name, threadId, ownFolder: folder !== null, folder };
      // Sent before the schedule is saved, so the notes are ready for the first check.
      await sendMessage(thread, scheduleAddedMessage(agent));
      input = agentScheduledTask({
        title: gt`${name}: scheduled check`,
        prompt: scheduledCheckPrompt(agent),
        schedule,
        projectId,
        threadId,
        modelSelection,
        runtimeMode,
      });
    }
    const saved = await saveTask({ environmentId, input });
    if (saved._tag !== "Success") throw squashAtomCommandFailure(saved);
    // T3 Code detaches a schedule from its thread if the thread changed projects in the meantime.
    // Left on, its next check would start a new thread and keep the schedule there.
    if (saved.value.task.threadId !== threadId) {
      const input = { id: saved.value.task.id, enabled: false };
      const paused = await setTaskEnabled({ environmentId, input });
      throw new Error(
        paused._tag === "Success"
          ? gt`The agent moved to another project while its schedule was being saved, so the schedule was paused.`
          : gt`The agent moved to another project while its schedule was being saved. The schedule may still be running outside the agent’s thread. Turn it off in Settings → Scheduled tasks.`,
      );
    }
  };
}
