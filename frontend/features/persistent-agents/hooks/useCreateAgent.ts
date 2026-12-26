import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { CommandId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import { newMessageId, newThreadId } from "~/lib/utils";
import { projectEnvironment } from "~/state/projects";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { agentPrefix } from "../agentName";
import { agentSetupMessage } from "../agentSetup";
import { type AvatarId, saveAvatar } from "../avatars/avatars";

export interface AgentDraft {
  readonly name: string;
  readonly job: string;
  readonly avatar: AvatarId;
  readonly environmentId: EnvironmentId;
  /** null gives the agent its own Scratch folder. */
  readonly projectId: ProjectId | null;
  readonly model: ModelSelection;
  readonly runtimeMode: RuntimeMode;
}

/**
 * Starts the agent's thread, pins it, and turns off automatic settling. If pinning or settling
 * fails, calling `createAgent` again finishes the existing thread instead of starting another.
 */
export function useCreateAgent({
  setBusy,
  onCreated,
}: {
  readonly setBusy: (busy: boolean) => void;
  readonly onCreated: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ScopedThreadRef | null>(null);
  // Blocks a second submit before React re-renders with the busy state.
  const inFlight = useRef(false);
  // T3 may have started the thread even when the request looked like it failed. Retrying an
  // unchanged draft reuses these IDs, so T3 recognizes the request and doesn't start a second agent.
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

  async function startThread({
    name,
    job,
    avatar,
    environmentId,
    projectId,
    model,
    runtimeMode,
  }: AgentDraft) {
    const ownFolder = projectId === null;
    let targetId = projectId;
    if (targetId === null) {
      const scratch = await openScratch({ environmentId, input: {} });
      if (scratch._tag !== "Success") throw squashAtomCommandFailure(scratch);
      targetId = scratch.value.id;
    }
    const agent = { name, job, ownFolder };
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
    return ref;
  }

  /** `draft` is null while the form is incomplete, which only matters before the thread exists. */
  async function createAgent(draft: AgentDraft | null) {
    if (inFlight.current || (!created && !draft)) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      let ref = created;
      if (!ref && draft) {
        ref = await startThread(draft);
        setCreated(ref);
      }
      if (!ref) return;
      const target = { environmentId: ref.environmentId, input: { threadId: ref.threadId } };
      const pin = await pinThread(target);
      if (pin._tag !== "Success") {
        setError(gt`The agent was created but could not be pinned. Retry to finish setup.`);
        return;
      }
      const settle = await setAutoSettle({ ...target, input: { ...target.input, enabled: false } });
      if (settle._tag !== "Success") {
        setError(gt`The agent is pinned. Retry to turn off automatic settling.`);
        return;
      }
      onCreated(ref);
    } catch (cause) {
      setError(thrownErrorMessage(cause, messages) ?? gt`Could not finish adding the agent.`);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return { createAgent, isCreated: created !== null, error, clearError: () => setError(null) };
}
