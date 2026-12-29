import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { pullRequestWatchTaskId } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "~/test-fixtures";
import { moveBlocker } from "./moveBlocker";

const { environmentId, source } = makeThreadFixture();
const pullRequest = { host: "github.com", repository: "acme/app", number: 7 };
const finished = { ...source, latestRunId: RunId.make("run"), status: "completed" as const };

it.each<{
  state: string;
  shell: Partial<OrchestrationV2ThreadShell>;
  blocker: string | null;
}>([
  { state: "was stopped", shell: { status: "interrupted" }, blocker: null },
  {
    state: "left a server running",
    shell: { pendingBackgroundTasks: [{ taskId: "server", kind: "command" }] },
    blocker: null,
  },
  {
    state: "watches a pull request",
    shell: {
      pendingBackgroundTasks: [
        { taskId: pullRequestWatchTaskId(pullRequest), kind: "monitor", awaited: true },
      ],
    },
    blocker: null,
  },
  {
    state: "was stopped with another message in line",
    shell: { status: "interrupted", handoffBlocked: true },
    blocker: "Available when the side chat finishes.",
  },
  {
    state: "waits for a command",
    shell: { pendingBackgroundTasks: [{ taskId: "tests", kind: "command", awaited: true }] },
    blocker: "Available when the side chat finishes.",
  },
  {
    state: "had its last turn undone",
    shell: { status: "rolled_back" },
    blocker: "Available after the next message.",
  },
])("knows whether a side chat that $state can move", ({ shell, blocker }) => {
  const sideChat = presentThreadShell(environmentId, { ...finished, ...shell });
  expect(moveBlocker(sideChat, String.raw as never)).toBe(blocker);
});
