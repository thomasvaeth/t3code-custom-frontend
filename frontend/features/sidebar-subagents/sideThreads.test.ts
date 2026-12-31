import { threadKey } from "@t3tools/client-runtime/state/entities";
import { EMPTY_SHELL_STATE } from "@t3tools/client-runtime/state/shell";
import { createEnvironmentThreadShellAtoms } from "@t3tools/client-runtime/state/threads";
import { EnvironmentId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamily,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, expect, it, onTestFinished, vi } from "vite-plus/test";

import { environmentCatalog } from "~/connection/catalog";
import { environmentShell } from "~/state/shell";
import { environmentThreadShells, threadFamilies } from "~/state/threads";
import { makeThreadFixture } from "~/test-fixtures";
import { countSideThreads, sideThreadsAtom } from "./sideThreads";

const environmentId = EnvironmentId.make("local");
const ref = (id: string) => ({ environmentId, threadId: ThreadId.make(id) });

function shell(
  id: string,
  {
    parent = null,
    relationship = "subagent",
    root = "parent",
    minute = 0,
    ...rest
  }: {
    parent?: string | null;
    relationship?: "subagent" | "fork" | "side chat";
    root?: string;
    minute?: number;
  } & Partial<
    Pick<
      OrchestrationV2ThreadShell,
      | "title"
      | "status"
      | "archivedAt"
      | "lastVisitedAt"
      | "snoozedAt"
      | "snoozedUntil"
      | "runningSubagentCount"
      | "pendingRuntimeRequest"
    >
  > = {},
): OrchestrationV2ThreadShell {
  const at = DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, minute));
  return {
    ...makeThreadFixture({ ...ref(id), id: ThreadId.make(id), title: id }).source,
    lineage: {
      rootThreadId: ThreadId.make(root),
      parentThreadId: parent === null ? null : ThreadId.make(parent),
      relationshipToParent:
        parent === null ? null : relationship === "subagent" ? "subagent" : "fork",
      ...(relationship === "side chat" ? { sideChat: true } : {}),
    },
    latestRunId: RunId.make(`run-${id}`),
    status: "completed",
    createdAt: at,
    updatedAt: at,
    ...rest,
  };
}

/** T3 Code's own thread rows on top of a shell and a family read that the test controls. */
function setup(initial: {
  readonly listed: ReadonlyArray<OrchestrationV2ThreadShell>;
  /** Left out while the first read has no answer yet. */
  readonly family?: ReadonlyArray<OrchestrationV2ThreadShell>;
}) {
  const registry = AtomRegistry.make();
  const state = (
    threads: ReadonlyArray<OrchestrationV2ThreadShell>,
    removedAt: ReadonlyMap<ThreadId, number> = new Map(),
  ) => ({
    ...EMPTY_SHELL_STATE,
    status: "live" as const,
    generation: 1,
    removedAt,
    snapshot: Option.some({
      schemaVersion: 1 as const,
      snapshotSequence: 10,
      projects: [],
      threads,
      archivedThreads: [],
    }),
  });
  const shellAtom = Atom.make(state(initial.listed));
  const familyAtom = Atom.make<AsyncResult.AsyncResult<OrchestrationV2ThreadFamily, Error>>(
    initial.family === undefined
      ? AsyncResult.initial(true)
      : AsyncResult.success({ snapshotSequence: 10, threads: initial.family }),
  );
  const rows = createEnvironmentThreadShellAtoms({
    catalogValueAtom: environmentCatalog.catalogValueAtom,
    connectionPhaseAtom: () => Atom.make("connected" as const),
    snapshotAtom: () => Atom.make((get) => Option.getOrNull(get(shellAtom).snapshot)),
    shellStateAtom: () => shellAtom,
    threadFamilyAtom: () => familyAtom,
    hiddenThreadTagsAtom: () => Atom.make(null),
    threadGroupsEnabledAtom: () => Atom.make(false),
  });
  vi.spyOn(environmentShell, "stateValueAtom").mockReturnValue(shellAtom);
  vi.spyOn(threadFamilies, "familyAtom").mockReturnValue(familyAtom);
  vi.spyOn(environmentThreadShells, "descendantSubagentsAtom").mockImplementation(
    rows.descendantSubagentsAtom,
  );
  vi.spyOn(environmentThreadShells, "environmentThreadIndexAtom").mockImplementation(
    rows.environmentThreadIndexAtom,
  );
  vi.spyOn(environmentThreadShells, "sideChatsAtom").mockImplementation(rows.sideChatsAtom);
  vi.spyOn(environmentThreadShells, "quietThreadShellAtom").mockImplementation(
    rows.quietThreadShellAtom,
  );
  return {
    list: (
      threads: ReadonlyArray<OrchestrationV2ThreadShell>,
      removed: Record<string, number> = {},
    ) =>
      registry.set(
        shellAtom,
        state(
          threads,
          new Map(Object.entries(removed).map(([id, sequence]) => [ThreadId.make(id), sequence])),
        ),
      ),
    read: (result: AsyncResult.AsyncResult<OrchestrationV2ThreadFamily, Error>) =>
      registry.set(familyAtom, result),
    watch: (id: string) => {
      const atom = sideThreadsAtom(threadKey(ref(id)));
      registry.mount(atom);
      return () => registry.get(atom);
    },
  };
}

const summary = (sideThreads: ReturnType<ReturnType<ReturnType<typeof setup>["watch"]>>) =>
  sideThreads &&
  [...sideThreads.sideChats, ...sideThreads.subagents].map(
    ({ kind, title, status, request, result, depth }) =>
      `${"  ".repeat(depth)}${kind === "side-chat" ? "chat " : ""}${title}: ${request ?? result ?? status}`,
  );

afterEach(() => vi.restoreAllMocks());

it("lists finished subagents that T3 Code's thread list leaves out, running ones first", () => {
  const running = shell("running", { parent: "parent", status: "running", minute: 1 });
  const { watch } = setup({
    listed: [shell("parent"), running],
    family: [
      shell("parent"),
      running,
      shell("older", { parent: "parent", minute: 2, title: "Subagent: Older" }),
      shell("nested", { parent: "older", minute: 3, status: "failed" }),
      shell("newer", { parent: "parent", minute: 4 }),
      shell("fork", { parent: "parent", relationship: "fork" }),
      shell("of-fork", { parent: "fork" }),
    ],
  });

  expect(summary(watch("parent")())).toEqual([
    "running: running",
    "newer: completed",
    "Older: completed",
    "  nested: failed",
  ]);
  expect(summary(watch("fork")())).toEqual(["of-fork: completed"]);
  expect(summary(watch("newer")())).toEqual([]);
});

it("lists side chats first, each with the subagents it started", () => {
  const sideChat = (id: string, options: Parameters<typeof shell>[1]) =>
    shell(id, { parent: "parent", relationship: "side chat", ...options });
  const listed = [
    shell("parent"),
    shell("running", { parent: "parent", status: "running" }),
    sideChat("older", { minute: 1, title: "Subagent: is it one?" }),
    sideChat("newer", { minute: 2 }),
    sideChat("unread", { minute: 1, lastVisitedAt: DateTime.makeUnsafe(0) }),
    sideChat("waits", { minute: 0 }),
    shell("below-waits", { parent: "waits", status: "running" }),
    sideChat("of-other", { parent: "running" }),
    sideChat("archived", { archivedAt: DateTime.makeUnsafe(0) }),
  ];
  const { watch } = setup({
    listed,
    family: [...listed, shell("below-older", { parent: "older", status: "failed" })],
  });

  expect(summary(watch("parent")())).toEqual([
    "chat waits: completed",
    "  below-waits: running",
    "chat unread: done",
    "chat newer: completed",
    "chat Subagent: is it one?: completed",
    "  below-older: failed",
    "running: running",
  ]);
});

it("follows a side chat while it answers, when it needs the user, and until its answer is read", () => {
  const parent = shell("parent");
  const sideChat = shell("chat", { parent: "parent", relationship: "side chat" });
  const { list, watch } = setup({ listed: [parent, sideChat], family: [parent, sideChat] });
  const sideThreads = watch("parent");
  expect(summary(sideThreads())).toEqual(["chat chat: completed"]);

  const running = { ...sideChat, status: "running" as const };
  list([parent, running]);
  expect(summary(sideThreads())).toEqual(["chat chat: running"]);

  for (const [kind, request] of [
    ["command", "approval"],
    ["user_input", "user_input"],
  ] as const) {
    const pendingRuntimeRequest = {
      id: RuntimeRequestId.make(kind),
      kind,
      createdAt: sideChat.createdAt,
    };
    list([parent, { ...running, pendingRuntimeRequest }]);
    expect(summary(sideThreads())).toEqual([`chat chat: ${request}`]);
  }

  const visited = (minute: number) => ({
    ...sideChat,
    lastVisitedAt: DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, minute)),
  });
  list([parent, visited(-1)]);
  expect(summary(sideThreads())).toEqual(["chat chat: done"]);
  list([parent, visited(1)]);
  expect(summary(sideThreads())).toEqual(["chat chat: completed"]);

  // T3 Code deletes one that was never used when its tab closes.
  list([parent], { chat: 11 });
  expect(summary(sideThreads())).toEqual([]);
});

it("marks the unread answer of a snoozed side chat when the snooze ends", () => {
  const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, minute));
  vi.useFakeTimers({ now: at(3).epochMilliseconds });
  onTestFinished(() => void vi.useRealTimers());
  const parent = shell("parent");
  const sideChat = shell("chat", {
    parent: "parent",
    relationship: "side chat",
    minute: 1,
    lastVisitedAt: at(0),
    snoozedAt: at(2),
    snoozedUntil: at(4),
  });
  const { watch } = setup({ listed: [parent, sideChat], family: [parent, sideChat] });
  const sideThreads = watch("parent");
  expect(summary(sideThreads())).toEqual(["chat chat: completed"]);
  vi.advanceTimersByTime(60_000);
  expect(summary(sideThreads())).toEqual(["chat chat: done"]);
});

it("counts the running subagents, also when they can't be listed or another one started them", () => {
  const parent = shell("parent", { runningSubagentCount: 4 });
  const { watch } = setup({
    listed: [parent],
    family: [
      parent,
      // It started one here and one on a linked machine.
      shell("working", { parent: "parent", status: "running", runningSubagentCount: 2 }),
      shell("below-working", { parent: "working", status: "running" }),
      // These have finished, but T3 Code counts them while they wait for the one they started.
      shell("waits-here", { parent: "parent", runningSubagentCount: 1 }),
      shell("below-waits-here", { parent: "waits-here", status: "running" }),
      shell("waits-elsewhere", { parent: "parent", runningSubagentCount: 1 }),
      shell("finished", { parent: "parent" }),
    ],
  });
  const sideThreads = watch("parent")()!;
  // Three of the listed ones, and one on a linked machine for "parent", "working" and
  // "waits-elsewhere" each.
  expect(countSideThreads(parent, sideThreads)).toEqual({
    sideChats: 0,
    subagents: 6,
    runningSubagents: 6,
  });
  // T3 Code's own count can arrive after the subagents it counts.
  expect(countSideThreads(shell("parent"), sideThreads).runningSubagents).toBe(5);
});

it("counts side chats apart from the subagents they started", () => {
  const parent = shell("parent");
  const listed = [
    parent,
    shell("chat", { parent: "parent", relationship: "side chat" }),
    // It started one here and one on a linked machine.
    shell("busy", {
      parent: "parent",
      relationship: "side chat",
      status: "running",
      runningSubagentCount: 2,
    }),
    shell("below-busy", { parent: "busy", status: "running" }),
    shell("finished", { parent: "parent" }),
  ];
  const { watch } = setup({ listed, family: listed });
  expect(countSideThreads(parent, watch("parent")()!)).toEqual({
    sideChats: 2,
    subagents: 2,
    runningSubagents: 2,
  });
});

it("follows changes that arrive after the read", () => {
  const parent = shell("parent");
  const finished = shell("finished", { parent: "parent" });
  const nested = shell("nested", { parent: "finished" });
  const { list, watch } = setup({ listed: [parent], family: [parent, finished, nested] });
  const sideThreads = watch("parent");
  const before = sideThreads();
  expect(summary(before)).toEqual(["finished: completed", "  nested: completed"]);

  // Unrelated updates keep the same value, so the row doesn't render again.
  list([{ ...parent, title: "Renamed" }]);
  expect(sideThreads()).toBe(before);

  // The parent of this one is only in the read.
  list([parent, { ...nested, status: "running" }]);
  expect(summary(sideThreads())).toEqual(["finished: completed", "  nested: running"]);

  // Only one of these was removed after the read.
  list([parent], { finished: 9, nested: 11 });
  expect(summary(sideThreads())).toEqual(["finished: completed"]);

  // This one was in the archive during the read.
  list([parent, shell("restored", { parent: "finished" })], { nested: 11 });
  expect(summary(sideThreads())).toEqual(["finished: completed", "  restored: completed"]);

  list([parent, { ...finished, archivedAt: finished.updatedAt }]);
  expect(summary(sideThreads())).toEqual([]);
});

it("shows running ones before the first read, but can't tell yet how many there are", () => {
  const parent = shell("parent");
  const sideChat = shell("chat", { parent: "parent", relationship: "side chat" });
  const { list, read, watch } = setup({ listed: [parent] });
  const sideThreads = watch("parent");
  expect(sideThreads()).toBeNull();

  list([parent, shell("running", { parent: "parent", status: "running" })]);
  expect(summary(sideThreads())).toEqual(["running: running"]);
  list([parent, { ...sideChat, status: "running" }]);
  expect(summary(sideThreads())).toEqual(["chat chat: running"]);
  list([parent, sideChat, shell("below-chat", { parent: "chat", status: "running" })]);
  expect(summary(sideThreads())).toEqual(["chat chat: completed", "  below-chat: running"]);

  // Others may have finished before T3 Code connected.
  list([parent, shell("finished", { parent: "parent" }), sideChat]);
  expect(sideThreads()).toBeNull();

  list([parent, sideChat]);
  read(AsyncResult.fail(new Error("No answer")));
  expect(summary(sideThreads())).toEqual(["chat chat: completed"]);
  list([parent]);
  read(AsyncResult.success({ snapshotSequence: 20, threads: [parent] }));
  expect(summary(sideThreads())).toEqual([]);
});

it("keeps the finished ones while a new connection reads them again, unless the read fails", () => {
  const parent = shell("parent");
  const recent = shell("recent", { parent: "parent", minute: 1 });
  const family = [parent, recent, shell("older", { parent: "parent" })];
  const { read, watch } = setup({ listed: [parent, recent], family });
  const sideThreads = watch("parent");
  const before = sideThreads();
  expect(summary(before)).toHaveLength(2);

  read(AsyncResult.initial(true));
  expect(sideThreads()).toBe(before);

  // T3 Code's own list still has the one that finished while it was connected.
  read(AsyncResult.fail(new Error("No answer")));
  expect(summary(sideThreads())).toEqual(["recent: completed"]);

  // T3 Code reads it again on the next connection, or when the user opens the thread.
  read(
    AsyncResult.success({
      snapshotSequence: 20,
      threads: [...family, shell("newest", { parent: "parent", minute: 2 })],
    }),
  );
  expect(summary(sideThreads())).toEqual([
    "newest: completed",
    "recent: completed",
    "older: completed",
  ]);
});
