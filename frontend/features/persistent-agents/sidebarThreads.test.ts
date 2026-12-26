import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "~/test-fixtures";
import { resolvePersistentAgentThreads } from "./sidebarThreads";

it("requires an individual pin even when a thread is in a pinned group", () => {
  const now = "2026-01-02T00:00:00.000Z";
  const group = { id: "design", name: "Design" };
  const pinned = makeThreadFixture({
    id: ThreadId.make("design"),
    title: "Agent: Design",
    pinnedAt: now,
    group,
  });
  const unpinned = makeThreadFixture({
    id: ThreadId.make("review"),
    title: "Agent: Review",
    pinnedAt: null,
    group,
  });
  const listedThreads = [pinned, unpinned];
  const { pinnedThreads } = partitionThreadList({ threads: listedThreads, now });
  const sidebar = resolvePersistentAgentThreads({
    listedThreads,
    pinnedThreads,
    scopedProjectKeys: null,
    delegatedUnderParent: new Set(),
    orderedThreadKeys: [],
  });

  expect(sidebar.agents.map(({ thread }) => thread.id)).toEqual([pinned.id]);
  expect(sidebar.pinnedThreads.map(({ id }) => id)).toEqual([unpinned.id]);
});

it("hides a moved agent's old tile even when its continuation is outside the project filter", () => {
  const now = "2026-01-02T00:00:00.000Z";
  const continuation = makeThreadFixture({
    id: ThreadId.make("continued"),
    environmentId: EnvironmentId.make("linked"),
    projectId: ProjectId.make("destination"),
    title: "Design review",
  });
  const old = makeThreadFixture({
    id: ThreadId.make("departed"),
    title: "Agent: Design",
    pinnedAt: now,
    handoff: {
      state: "departed",
      handoffId: "move-design",
      environmentId: continuation.environmentId,
      threadId: continuation.id,
      label: "Linked",
    },
  });
  const listedThreads = [old, continuation];
  const scopedProjectKeys = new Set([`${old.environmentId}:${old.projectId}`]);
  const { pinnedThreads } = partitionThreadList({ threads: listedThreads, scopedProjectKeys, now });
  expect(pinnedThreads.map(({ id }) => id)).toEqual([old.id]);
  const sidebar = resolvePersistentAgentThreads({
    listedThreads,
    pinnedThreads,
    scopedProjectKeys,
    delegatedUnderParent: new Set(),
    orderedThreadKeys: [],
  });

  expect(sidebar.agents).toEqual([]);
});
