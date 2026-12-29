import {
  type EnvironmentConnectionPhase,
  PrimaryConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { createEnvironmentThreadShellAtoms } from "@t3tools/client-runtime/state/threads";
import { EnvironmentId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "~/test-fixtures";
import { showSideChatWork } from "./sideChatWork";

const environmentId = EnvironmentId.make("local");
const at = (hour: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 1, hour));

/** A thread that finished at 9 and was opened at 10. */
function shell(
  id: string,
  overrides: Partial<OrchestrationV2ThreadShell> = {},
): OrchestrationV2ThreadShell {
  return {
    ...makeThreadFixture({ environmentId, id: ThreadId.make(id) }).source,
    latestRunId: RunId.make(`run-${id}`),
    status: "completed",
    updatedAt: at(9),
    lastVisitedAt: at(10),
    ...overrides,
  };
}

function startedFrom(
  parent: string,
  lineage: Pick<OrchestrationV2ThreadShell["lineage"], "relationshipToParent" | "sideChat">,
) {
  const parentThreadId = ThreadId.make(parent);
  return { lineage: { rootThreadId: parentThreadId, parentThreadId, ...lineage } };
}

const sideChat = (id: string, overrides: Partial<OrchestrationV2ThreadShell>, parent = "parent") =>
  shell(id, {
    ...startedFrom(parent, { relationshipToParent: "fork", sideChat: true }),
    ...overrides,
  });

const running = sideChat("running", { status: "running" });
const request = (kind: "command" | "user_input") => ({
  pendingRuntimeRequest: { id: RuntimeRequestId.make(kind), kind, createdAt: at(9) },
});

/** The side chat work in the row of "parent", from the list that T3 Code gives its sidebar. */
function workOfParent(
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
  connectionPhase: EnvironmentConnectionPhase = "connected",
) {
  const target = new PrimaryConnectionTarget({
    environmentId,
    label: "Local",
    httpBaseUrl: "https://example.test",
    wsBaseUrl: "wss://example.test",
  });
  const { quietThreadShellsAtom } = createEnvironmentThreadShellAtoms({
    catalogValueAtom: Atom.make({
      isReady: true,
      entries: new Map([[environmentId, { target, profile: Option.none(), enabled: true }]]),
    }),
    connectionPhaseAtom: () => Atom.make(connectionPhase),
    snapshotAtom: () =>
      Atom.make({
        schemaVersion: 1 as const,
        snapshotSequence: 1,
        projects: [],
        threads,
        archivedThreads: [],
      }),
    shellStateAtom: () => Atom.make({ status: "live" as const, removedAt: new Map() }),
    threadFamilyAtom: () => Atom.make(AsyncResult.initial()),
    hiddenThreadTagsAtom: () => Atom.make(null),
    threadGroupsEnabledAtom: () => Atom.make(false),
  });
  const parent = showSideChatWork(AtomRegistry.make().get(quietThreadShellsAtom)).find(
    ({ id }) => id === "parent",
  )!;
  return "sideChatWork" in parent ? parent.sideChatWork : null;
}

it("counts the side chats at work and tells when all of them only wait", () => {
  const parent = shell("parent");
  const waiting = sideChat("waiting", {
    pendingBackgroundTasks: [{ taskId: "task", kind: "subagent" }],
  });
  expect(workOfParent([parent, waiting])).toEqual({ count: 1, waiting: true });
  expect(
    workOfParent([parent, waiting, running, sideChat("preparing", { status: "preparing" })]),
  ).toEqual({ count: 3, waiting: false });

  for (const other of [
    sideChat("finished", {}),
    sideChat("archived", { status: "running", archivedAt: at(9) }),
    sideChat("of-other-thread", { status: "running" }, "other"),
    shell("fork", {
      ...startedFrom("parent", { relationshipToParent: "fork" }),
      status: "running",
    }),
  ]) {
    expect(workOfParent([parent, shell("other"), other]), other.id).toBeNull();
  }
  expect(workOfParent([parent, running], "offline")).toBeNull();
});

it("shows side chat work only for a thread with nothing else to show", () => {
  const work = { count: 1, waiting: false };
  for (const [state, overrides] of Object.entries({
    read: {},
    "failure that was opened": { status: "failed" },
    "opened after its snooze": { snoozedAt: at(7), snoozedUntil: at(8) },
  } satisfies Record<string, Partial<OrchestrationV2ThreadShell>>)) {
    expect(workOfParent([shell("parent", overrides), running]), state).toEqual(work);
  }
  for (const [state, overrides] of Object.entries({
    running: { status: "running" },
    unread: { updatedAt: at(11) },
    "failure nobody opened": { status: "failed", updatedAt: at(11) },
    "needs an answer": request("user_input"),
    "still snoozed": {
      snoozedAt: at(10),
      snoozedUntil: DateTime.makeUnsafe(INDEFINITE_SNOOZE_UNTIL),
    },
  } satisfies Record<string, Partial<OrchestrationV2ThreadShell>>)) {
    expect(workOfParent([shell("parent", overrides), running]), state).toBeNull();
  }
  // T3 Code shows the request of a side chat on its thread.
  const needsApproval = sideChat("needs-approval", { status: "running", ...request("command") });
  expect(workOfParent([shell("parent"), running, needsApproval])).toBeNull();
});

it("returns the same thread as before when only other threads changed", () => {
  const present = (thread: OrchestrationV2ThreadShell) => presentThreadShell(environmentId, thread);
  const threads = [present(shell("parent")), present(running)];
  const [before] = showSideChatWork(threads);
  expect(showSideChatWork([...threads, present(shell("other"))])[0]).toBe(before);
});
