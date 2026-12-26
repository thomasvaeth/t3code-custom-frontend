import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroupName } from "@t3tools/client-runtime/state/thread-groups";
import { useGT } from "gt-react";

import { useSetThreadGroups } from "~/components/ThreadGroupDialog";
import { randomUUID } from "~/lib/utils";

export function useWorkThreadGroups() {
  const gt = useGT();
  const setGroups = useSetThreadGroups();
  return {
    setGroups,
    /** Creates the group if the thread has none. On failure, `setGroups` shows a toast and this returns null. */
    async ensureGroup(thread: EnvironmentThreadShell, name: string) {
      if (thread.group) return thread.group;
      const group = { id: randomUUID(), name: threadGroupName(name) ?? gt`Work threads` };
      const failed = await setGroups([{ thread, group }]);
      return failed.length === 0 ? group : null;
    },
  };
}
