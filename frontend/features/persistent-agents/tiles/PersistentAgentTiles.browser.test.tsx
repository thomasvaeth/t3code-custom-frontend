import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { makeThreadFixture } from "~/test-fixtures";
import { render } from "../../../../../test/render";
import { showSideChatWork } from "../../sidebar-subagents/sideChatWork";
import { PersistentAgentTiles } from "./PersistentAgentTiles";

it("outlines only the active agent tile in the light theme", async () => {
  const design = makeThreadFixture({ id: ThreadId.make("design"), title: "Agent: Design" });
  const review = makeThreadFixture({ id: ThreadId.make("review"), title: "Agent: Review" });
  await using view = await render(
    <PersistentAgentTiles
      agents={[
        { name: "Design", thread: design, workThreads: [] },
        { name: "Review", thread: review, workThreads: [] },
      ]}
      activeThreadKey={scopedThreadKey(scopeThreadRef(design.environmentId, design.id))}
      expanded
      onToggle={() => {}}
      createButton={null}
      workThreadsAvailability={() => "ready"}
      onOpen={() => {}}
      onContextMenu={() => {}}
      onNewWorkThread={async () => {}}
    />,
  );
  const active = view.getByRole("button", { name: "Design", exact: true });
  const inactive = view.getByRole("button", { name: "Review", exact: true });
  await expect.element(active).toHaveAttribute("aria-current", "page");
  expect(getComputedStyle(active.element()).boxShadow).toContain("inset");
  expect(getComputedStyle(inactive.element()).boxShadow).not.toContain("inset");
  view.container.classList.add("dark");
  expect(getComputedStyle(active.element()).boxShadow).not.toContain("inset");
});

it("opens a work thread from an agent's popup and the agent from its tile", async () => {
  const agent = makeThreadFixture({ id: ThreadId.make("design"), title: "Agent: Design" });
  const work = makeThreadFixture({ id: ThreadId.make("spacing"), title: "Fix spacing" });
  const onOpen = vi.fn();
  await using view = await render(
    <PersistentAgentTiles
      agents={[{ name: "Design", thread: agent, workThreads: [work] }]}
      activeThreadKey={null}
      expanded
      onToggle={() => {}}
      createButton={null}
      workThreadsAvailability={() => "ready"}
      onOpen={onOpen}
      onContextMenu={() => {}}
      onNewWorkThread={async () => {}}
    />,
  );
  const tile = view.getByRole("button", { name: "Design", exact: true });
  await tile.hover();
  await page.getByRole("button", { name: "Fix spacing", exact: true }).click();
  await tile.click();
  expect(onOpen.mock.calls).toEqual([
    [scopeThreadRef(work.environmentId, work.id)],
    [scopeThreadRef(agent.environmentId, agent.id)],
  ]);
});

it("keeps an unread report marked through later checks and side chats, until the agent is opened", async () => {
  using stack = new DisposableStack();
  stack.defer(() => localStorage.removeItem("t3code:persistent-agent-unread"));
  const inbox = makeThreadFixture({ id: ThreadId.make("inbox"), title: "Agent: Inbox" });
  const sideChatAtWork = makeThreadFixture({
    id: ThreadId.make("side-chat"),
    remoteWorking: true,
    lineage: {
      rootThreadId: inbox.id,
      parentThreadId: inbox.id,
      relationshipToParent: "fork",
      sideChat: true,
    },
  });
  const at = (hour: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 5, hour));
  const report = { status: "completed", updatedAt: at(10) } as const;
  const nothingNew = { status: "completed", latestRunQuiet: true, updatedAt: at(11) } as const;
  const stopped = { status: "interrupted", updatedAt: at(12) } as const;
  const running = { status: "running", updatedAt: at(13) } as const;
  const sideChatDone = presentThreadShell(inbox.environmentId, {
    ...sideChatAtWork.source,
    ...report,
    latestRunId: RunId.make("answer"),
    lastVisitedAt: at(9),
  });
  const show = (
    latestRun: Partial<OrchestrationV2ThreadShell>,
    lastVisitedAt: DateTime.Utc,
    sideChats: ReadonlyArray<EnvironmentThreadShell>,
  ) =>
    render(
      <PersistentAgentTiles
        agents={[
          {
            name: "Inbox",
            workThreads: [],
            thread: showSideChatWork(
              [
                presentThreadShell(inbox.environmentId, {
                  ...inbox.source,
                  ...latestRun,
                  latestRunId: RunId.make("run"),
                  lastVisitedAt,
                }),
                ...sideChats,
              ],
              DateTime.formatIso(at(14)),
            )[0]!,
          },
        ]}
        activeThreadKey={null}
        expanded
        onToggle={() => {}}
        createButton={null}
        workThreadsAvailability={() => "ready"}
        onOpen={() => {}}
        onContextMenu={() => {}}
        onNewWorkThread={async () => {}}
      />,
    );
  for (const [label, latestRun, lastVisitedAt, sideChats] of [
    ["Inbox · Done", report, at(9), []],
    ["Inbox · Done", nothingNew, at(9), []],
    ["Inbox · Done", stopped, at(9), [sideChatAtWork]],
    ["Inbox · Working", running, at(9), []],
    ["Inbox · Side chat", stopped, at(14), [sideChatAtWork]],
    ["Inbox · Side chat done", nothingNew, at(10), [sideChatDone]],
    ["Inbox", stopped, at(14), []],
  ] as const) {
    await using screen = await show(latestRun, lastVisitedAt, sideChats);
    const tile = screen.getByRole("button", { name: label, exact: true });
    await expect.element(tile).toBeVisible();
    expect(tile.element().querySelectorAll(".bg-current")).toHaveLength(label === "Inbox" ? 0 : 1);
  }
});

it("puts a question mark in the dot of an agent that waits for an answer", async () => {
  const review = makeThreadFixture({
    id: ThreadId.make("review"),
    title: "Agent: Review",
    remoteWorking: true,
  });
  const design = makeThreadFixture({ id: ThreadId.make("design"), title: "Agent: Design" });
  const asking = presentThreadShell(design.environmentId, {
    ...design.source,
    pendingRuntimeRequest: {
      id: RuntimeRequestId.make("question"),
      kind: "user_input",
      createdAt: design.source.updatedAt,
    },
  });
  await using view = await render(
    <PersistentAgentTiles
      agents={[
        { name: "Review", thread: review, workThreads: [] },
        { name: "Design", thread: asking, workThreads: [] },
      ]}
      activeThreadKey={null}
      expanded
      onToggle={() => {}}
      createButton={null}
      workThreadsAvailability={() => "ready"}
      onOpen={() => {}}
      onContextMenu={() => {}}
      onNewWorkThread={async () => {}}
    />,
  );
  /** The kind of mark on a tile, and where it is within the tile. */
  const markOn = (name: string) => {
    const tile = view.getByRole("button", { name, exact: true }).element();
    const mark = tile.querySelector(".ring-sidebar")!;
    const box = mark.getBoundingClientRect();
    const { left, top } = tile.getBoundingClientRect();
    return [mark.tagName, [box.width, box.height, box.left - left, box.top - top].map(Math.round)];
  };
  await expect.element(view.getByRole("button", { name: "Design · Input" })).toBeVisible();
  const [dot, place] = markOn("Review · Working");
  expect(dot).toBe("SPAN");
  expect(markOn("Design · Input")).toEqual(["svg", place]);
});
