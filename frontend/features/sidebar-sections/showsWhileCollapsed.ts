import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";

/**
 * Whether a thread still shows while its heading is collapsed. The open one does, and so does any
 * that waits for the user, such as one with a question card.
 */
export function showsWhileCollapsed(thread: EnvironmentThreadShell, openThreadKey: string | null) {
  return (
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) === openThreadKey ||
    resolveThreadRequest(thread) !== null
  );
}
