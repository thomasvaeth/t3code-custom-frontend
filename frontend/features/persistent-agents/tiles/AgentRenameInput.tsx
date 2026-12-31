import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { ThreadRenameInput } from "~/components/sidebar/SidebarThreadRow";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

/** Renames an agent in its tile, with the input and the messages of T3 Code's own thread rows. */
export function AgentRenameInput({
  thread,
  close,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly close: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const updateThread = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  // Kept from the start, so leaving the input unchanged can't undo a title set in the meantime.
  const [originalTitle] = useState(thread.title);
  const [title, setTitle] = useState(originalTitle);

  async function save() {
    close();
    const newTitle = title.trim();
    if (!newTitle) {
      toastManager.add({ type: "warning", title: gt`Thread title cannot be empty` });
      return;
    }
    if (newTitle === originalTitle) return;
    const result = await updateThread({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, title: newTitle },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to rename thread`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    }
  }

  return (
    <ThreadRenameInput
      title={title}
      onTitleChange={setTitle}
      onCommit={() => void save()}
      onCancel={close}
      className="w-full"
    />
  );
}
