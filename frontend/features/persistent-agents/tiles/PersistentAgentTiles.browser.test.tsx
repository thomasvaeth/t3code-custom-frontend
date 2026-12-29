import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { makeThreadFixture } from "~/test-fixtures";
import { render } from "../../../../../test/render";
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

it("keeps an unread report marked through later checks, until the agent is opened", async () => {
  using stack = new DisposableStack();
  stack.defer(() => localStorage.removeItem("t3code:persistent-agent-unread"));
  const inbox = makeThreadFixture({ id: ThreadId.make("inbox"), title: "Agent: Inbox" });
  const nine = "2026-01-05T09:00:00.000Z";
  const noon = "2026-01-05T12:00:00.000Z";
  const report = { status: "completed", at: "2026-01-05T10:00:00.000Z", quiet: false } as const;
  const nothingNew = { status: "completed", at: "2026-01-05T10:30:00.000Z", quiet: true } as const;
  const stopped = { status: "interrupted", at: "2026-01-05T11:00:00.000Z", quiet: false } as const;
  const show = (
    latest: typeof report | typeof nothingNew | typeof stopped,
    lastVisitedAt: string,
  ) =>
    render(
      <PersistentAgentTiles
        agents={[
          {
            name: "Inbox",
            workThreads: [],
            thread: {
              ...inbox,
              lastVisitedAt,
              latestRun: {
                runId: RunId.make(latest.at),
                status: latest.status,
                requestedAt: null,
                startedAt: null,
                completedAt: latest.at,
                assistantMessageId: null,
              },
              source: { ...inbox.source, latestRunQuiet: latest.quiet },
            },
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
  for (const latest of [report, nothingNew, stopped]) {
    await using unread = await show(latest, nine);
    const tile = unread.getByRole("button", { name: "Inbox · Done" });
    await expect.element(tile).toBeVisible();
    expect(tile.element().querySelector(".bg-current")).not.toBeNull();
  }
  await using opened = await show(stopped, noon);
  const tile = opened.getByRole("button", { name: "Inbox", exact: true });
  await expect.element(tile).toBeVisible();
  expect(tile.element().querySelector(".bg-current")).toBeNull();
});
