import {
  type EnvironmentConnectionPhase,
  PrimaryConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveProjectFolderDot } from "@t3tools/client-runtime/state/thread-list";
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
const now = DateTime.formatIso(at(13));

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
const done = sideChat("done", { updatedAt: at(11) });
const failure = { status: "failed", updatedAt: at(11) } as const;
const failed = sideChat("failed", failure);
const limited = sideChat("limited", { ...failure, lastErrorClass: "usage_limit" });
const request = (kind: "command" | "user_input") => ({
  pendingRuntimeRequest: { id: RuntimeRequestId.make(kind), kind, createdAt: at(9) },
});

/** The thread "parent" as its row gets it, from the list that T3 Code gives its sidebar. */
function showParent(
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
  return showSideChatWork(AtomRegistry.make().get(quietThreadShellsAtom), now).find(
    ({ id }) => id === "parent",
  )!;
}

function workOfParent(...input: Parameters<typeof showParent>) {
  const parent = showParent(...input);
  return "sideChatWork" in parent ? parent.sideChatWork : null;
}

it("counts the side chats at work and tells when all of them only wait", () => {
  const parent = shell("parent");
  const waiting = sideChat("waiting", {
    pendingBackgroundTasks: [{ taskId: "task", kind: "subagent" }],
  });
  expect(workOfParent([parent, waiting])).toEqual({ status: "waiting", count: 1 });
  expect(
    workOfParent([parent, waiting, running, sideChat("preparing", { status: "preparing" })]),
  ).toEqual({ status: "working", count: 3 });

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

it("shows how side chats ended until they are opened or put away, before the work of others", () => {
  const parent = shell("parent");
  const doneToo = sideChat("done-too", { updatedAt: at(12) });
  expect(workOfParent([parent, running, done, doneToo])).toEqual({ status: "done", count: 2 });
  expect(workOfParent([parent, done, limited])).toEqual({ status: "limited", count: 1 });
  expect(workOfParent([parent, done, limited, failed])).toEqual({ status: "failed", count: 1 });

  const settled = { settledOverride: "settled", settledAt: at(12) } as const;
  const snoozed = { snoozedAt: at(12), snoozedUntil: at(14) } as const;
  for (const [state, overrides] of Object.entries({
    opened: {},
    "failure that was opened": { status: "failed" },
    settled: { ...settled, updatedAt: at(11) },
    snoozed: { ...snoozed, updatedAt: at(11) },
    "snoozed while it ran": { ...snoozed, status: "running" },
    stopped: { status: "interrupted", updatedAt: at(11) },
    "check that found nothing": { latestRunQuiet: true, updatedAt: at(11) },
  } satisfies Record<string, Partial<OrchestrationV2ThreadShell>>)) {
    expect(workOfParent([parent, sideChat("other", overrides)]), state).toBeNull();
  }
  // One that was settled while it ran is still running.
  const settledEarly = sideChat("settled-early", { ...settled, status: "running" });
  expect(workOfParent([parent, settledEarly])).toEqual({ status: "working", count: 1 });
  const woken = sideChat("woken", { ...snoozed, snoozedUntil: at(13), updatedAt: at(11) });
  expect(workOfParent([parent, woken])).toEqual({ status: "done", count: 1 });
});

it("marks the thread's project in T3 Code while that is collapsed", () => {
  // The thread's own failure was opened, so T3 Code has nothing to show for it.
  const parent = shell("parent", { status: "failed" });
  for (const [ofSideChat, dot] of [
    [sideChat("opened", {}), null],
    [running, "working"],
    [done, "unread"],
    [failed, "failed"],
    [limited, "attention"],
  ] as const) {
    expect(resolveProjectFolderDot([showParent([parent, ofSideChat])]), ofSideChat.id).toBe(dot);
  }
});

it("shows side chat work only for a thread with nothing else to show", () => {
  const work = { status: "done", count: 1 };
  for (const [state, overrides] of Object.entries({
    read: {},
    "failure that was opened": { status: "failed" },
    "opened after its snooze": { snoozedAt: at(7), snoozedUntil: at(8) },
  } satisfies Record<string, Partial<OrchestrationV2ThreadShell>>)) {
    expect(workOfParent([shell("parent", overrides), running, done]), state).toEqual(work);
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
    expect(workOfParent([shell("parent", overrides), running, done]), state).toBeNull();
  }
  // T3 Code shows the request of a side chat on its thread.
  const needsApproval = sideChat("needs-approval", { status: "running", ...request("command") });
  expect(workOfParent([shell("parent"), running, done, needsApproval])).toBeNull();
});

it("returns the same thread as before when only other threads changed", () => {
  const present = (thread: OrchestrationV2ThreadShell) => presentThreadShell(environmentId, thread);
  const threads = [present(shell("parent")), present(running)];
  const [before] = showSideChatWork(threads, now);
  expect(showSideChatWork([...threads, present(shell("other"))], now)[0]).toBe(before);
});
