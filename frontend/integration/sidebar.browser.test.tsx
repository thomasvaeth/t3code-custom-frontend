import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  EMPTY_SHELL_STATE,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type {
  OrchestrationV2ThreadFamily,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  THREAD_CONTEXT_DROP_EVENT,
  threadContextDropTargetProps,
} from "~/components/chat/threadContextDrag";
import Sidebar from "~/components/Sidebar";
import { SidebarProvider } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { environmentCatalog } from "~/connection/catalog";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { useThreadRouteRef, useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import appCss from "~/index.css?inline";
import { observeResize } from "~/lib/observeResize";
import { newThreadId } from "~/lib/utils";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import * as entities from "~/state/entities";
import * as environments from "~/state/environments";
import * as session from "~/state/session";
import { environmentShell } from "~/state/shell";
import { threadEnvironment, threadFamilies } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { makeThreadFixture } from "~/test-fixtures";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import type { Project } from "~/types";
import { useUiStateStore } from "~/uiStateStore";
import { act, render, stubGlobal } from "../../../test/render";
import { useOpenLists } from "../features/sidebar-subagents/openLists";

// These tests render T3 Code's real sidebar with the patch applied. It reads app-wide state that
// has no test provider, so they mock the same modules as T3 Code's own Sidebar.browser.test.tsx.
/* oxlint-disable t3code/no-mock-soup-in-tests -- T3 Code's sidebar has no other way to receive test state */
vi.mock("~/hooks/useHandleNewThread", { spy: true });
vi.mock("~/hooks/useThreadRouteTarget", { spy: true });
vi.mock("~/state/entities", { spy: true });
vi.mock("~/state/environments", { spy: true });
vi.mock("~/state/session", { spy: true });
vi.mock("~/state/use-orchestration-command", { spy: true });
vi.mock(import("~/state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+1", command: "thread.jump.1" },
    { key: "mod+2", command: "thread.jump.2" },
    { key: "mod+3", command: "thread.jump.3" },
    { key: "mod+shift+[", command: "thread.previous" },
  ]);
  return { ...(await original()), primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
vi.mock("~/components/sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));
/* oxlint-enable t3code/no-mock-soup-in-tests */

function project(id: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make("local"),
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

function threadShell(
  projectId: ProjectId,
  index: number,
  id = `thread-${index}`,
): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    id: ThreadId.make(id),
    projectId,
    title: `Thread ${index}`,
  });
}

function collapseSections(stack: DisposableStack, sections: ReadonlyArray<"agents" | "threads">) {
  for (const section of sections) {
    const key = `t3code:sidebar:${section}-expanded`;
    stack.defer(() => localStorage.removeItem(key));
    localStorage.setItem(key, "false");
  }
}

describe("collapsible sidebar headings", () => {
  it.each([
    { boringSidebarEnabled: false, section: "Threads", expandedKey: "threads-expanded" },
    { boringSidebarEnabled: true, section: "Projects", expandedKey: "projects-expanded" },
  ])("collapses $section independently", async (scenario) => {
    using stack = new DisposableStack();
    const settings = getClientSettings();
    const ui = useUiStateStore.getState();
    stack.defer(() => __setClientSettingsForTests(settings));
    stack.defer(() => useUiStateStore.setState(ui, true));
    const expandedKey = `t3code:sidebar:${scenario.expandedKey}`;
    const previous = localStorage.getItem(expandedKey);
    stack.defer(() =>
      previous === null
        ? localStorage.removeItem(expandedKey)
        : localStorage.setItem(expandedKey, previous),
    );
    localStorage.removeItem(expandedKey);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      boringSidebarEnabled: scenario.boringSidebarEnabled,
    });
    useUiStateStore.setState({
      sidebarProjectScopeKeys: [],
      sidebarExcludedEnvironmentIds: [],
      projectExpandedById: {},
    });

    const proj = project("section-project");
    const active = threadShell(proj.id, 0);
    const pinned = { ...threadShell(proj.id, 1), pinnedAt: proj.createdAt };
    const snoozed = {
      ...threadShell(proj.id, 2),
      snoozedAt: proj.createdAt,
      snoozedUntil: "2099-01-01T00:00:00.000Z",
    };
    stack
      .use(vi.spyOn(environments, "useConnectedEnvironmentIds"))
      .mockReturnValue([proj.environmentId]);
    vi.mocked(entities.useProjects).mockReturnValue([proj]);
    vi.mocked(entities.useQuietThreadShells).mockReturnValue([active, pinned, snoozed]);
    vi.mocked(entities.useServerConfigEnvironmentIds).mockReturnValue(
      new Set([proj.environmentId]),
    );
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    const toggle = screen.getByRole("button", { name: new RegExp(`^${scenario.section} `) });
    const folder = screen.getByTestId("sidebar-project-folder");
    const activeRow = screen.getByRole("button", { name: /^Thread 0/ });
    const pinnedRow = screen.getByRole("button", { name: /^Thread 1/ });
    const snoozedToggle = screen.getByTestId("sidebar-snoozed-shelf-toggle");

    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    if (scenario.boringSidebarEnabled) {
      await expect.element(folder).toBeVisible();
      const folderToggle = folder.getByRole("button", { name: /section-project/ }).first();
      if (folderToggle.element().getAttribute("aria-expanded") === "false") {
        await folderToggle.click();
      }
    }
    await expect.element(activeRow).toBeVisible();
    await expect.element(pinnedRow).toBeVisible();
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(activeRow).not.toBeInTheDocument();
    await expect.element(folder).not.toBeInTheDocument();
    if (scenario.boringSidebarEnabled) {
      await expect.element(pinnedRow).toBeVisible();
    } else {
      await expect.element(pinnedRow).not.toBeInTheDocument();
    }
    await expect.element(snoozedToggle).toBeVisible();
    expect(localStorage.getItem(expandedKey)).toBe("false");

    await toggle.click();
    await expect.element(activeRow).toBeVisible();
  });
});

describe("custom persistent agents", () => {
  function setup(
    stack: DisposableStack,
    {
      grouped = true,
      fromPanel = false,
      secondAgent = fromPanel,
      alreadyAssigned = false,
    }: {
      grouped?: boolean;
      fromPanel?: boolean;
      secondAgent?: boolean;
      alreadyAssigned?: boolean;
    } = {},
  ) {
    const settings = getClientSettings();
    const ui = useUiStateStore.getState();
    stack.defer(() => __setClientSettingsForTests(settings));
    stack.defer(() => useUiStateStore.setState(ui, true));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
    useUiStateStore.setState({ sidebarProjectScopeKeys: [], sidebarExcludedEnvironmentIds: [] });
    const home = project("agent-project");
    const workerProject = {
      ...project("worker-project"),
      environmentId: EnvironmentId.make("worker-host"),
    };
    const group = { id: "review-group", name: "Review" };
    const agent = makeThreadFixture({
      id: ThreadId.make("review-agent"),
      environmentId: home.environmentId,
      projectId: home.id,
      title: "Agent: Review",
      pinnedAt: home.createdAt,
      branch: "review-fixes",
      worktreePath: "/worktrees/review",
      group: grouped ? group : null,
    });
    const sourceGroup = { id: "spacing-group", name: "Spacing" };
    const sourceAgent = makeThreadFixture({
      id: ThreadId.make("spacing-agent"),
      environmentId: workerProject.environmentId,
      projectId: workerProject.id,
      title: "Agent: Spacing",
      pinnedAt: workerProject.createdAt,
      group: sourceGroup,
    });
    const worker = makeThreadFixture({
      id: ThreadId.make("work-thread"),
      environmentId: workerProject.environmentId,
      projectId: workerProject.id,
      title: "Fix spacing",
      worktreePath: "/worktrees/spacing",
      group: fromPanel ? sourceGroup : alreadyAssigned ? group : null,
    });
    const groupWrite = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const renameThread = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const startTurn = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const startDraft = vi.fn().mockResolvedValue(null);
    let currentWorker = worker;
    stack
      .use(vi.spyOn(environments, "useConnectedEnvironmentIds"))
      .mockReturnValue([home.environmentId, workerProject.environmentId]);
    stack.use(vi.spyOn(entities, "readEnvironmentThreadGroupsEnabled")).mockReturnValue(true);
    stack.use(vi.spyOn(session, "readEnvironmentScope")).mockReturnValue(true);
    stack.use(vi.spyOn(session, "useEnvironmentScope")).mockReturnValue(true);
    stack.use(vi.spyOn(entities, "useProjects")).mockReturnValue([home, workerProject]);
    stack
      .use(vi.spyOn(entities, "useQuietThreadShells"))
      .mockReturnValue(secondAgent ? [agent, sourceAgent, worker] : [agent, worker]);
    stack
      .use(vi.spyOn(entities, "readThreadShell"))
      .mockImplementation((ref) =>
        ref.environmentId === agent.environmentId && ref.threadId === agent.id
          ? agent
          : ref.environmentId === worker.environmentId && ref.threadId === worker.id
            ? currentWorker
            : null,
      );
    vi.mocked(useOrchestrationCommand).mockImplementation((command) => {
      if (command === threadEnvironment.setGroup) return groupWrite;
      if (command === threadEnvironment.updateMetadata) return renameThread;
      if (command === threadEnvironment.startTurn) return startTurn;
      return vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    });
    stack.defer(() => vi.mocked(useOrchestrationCommand).mockReset());
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: scopeProjectRef(home.environmentId, home.id),
      defaultProjectFallbackReady: true,
      handleNewThread: startDraft,
      routeDraftId: null,
      routeThreadRef: null,
    });
    stack.defer(() => vi.mocked(useHandleNewThread).mockReset());
    return {
      agent,
      worker,
      group,
      groupWrite,
      renameThread,
      startTurn,
      startDraft,
      home,
      workerProject,
      updateWorker: (thread: typeof worker) => {
        currentWorker = thread;
      },
    };
  }

  it.each([true, false])(
    "keeps agent tiles separate from pinned rows with Boring Sidebar set to %s",
    async (boringSidebarEnabled) => {
      using stack = new DisposableStack();
      const style = document.createElement("style");
      style.textContent = appCss;
      document.head.append(style);
      stack.defer(() => style.remove());
      const agentsExpandedKey = "t3code:sidebar:agents-expanded";
      localStorage.removeItem(agentsExpandedKey);
      stack.defer(() => localStorage.removeItem(agentsExpandedKey));
      const { agent, worker, home } = setup(stack);
      __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled });
      vi.mocked(entities.useQuietThreadShells).mockReturnValue([
        agent,
        { ...worker, pinnedAt: home.createdAt },
      ]);
      await using screen = await render(
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>,
      );

      const agents = screen.getByRole("region", { name: "Agents" });
      const tile = agents.getByRole("button", { name: "Review", exact: true });
      const addAgent = agents.getByRole("button", { name: "Add agent", exact: true });
      const toggle = agents
        .getByRole("heading")
        .getByRole("button", { name: "Agents (1)", exact: true });
      await expect.element(tile).toBeVisible();
      await expect.element(addAgent).toHaveAttribute("title", "Add agent");
      await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
      const addBounds = addAgent.element().getBoundingClientRect();
      const countBounds = toggle.getByText("1", { exact: true }).element().getBoundingClientRect();
      const chevronBounds = toggle.element().querySelector("svg")!.getBoundingClientRect();
      expect(addBounds.right).toBeLessThan(countBounds.left);
      expect(countBounds.right).toBeLessThan(chevronBounds.left);
      const threadsHeading = screen.getByRole("button", { name: "Threads (1)", exact: true });
      if (boringSidebarEnabled) {
        await expect.element(threadsHeading).not.toBeInTheDocument();
      } else {
        await expect.element(threadsHeading).toBeVisible();
        const threadsChevron = threadsHeading.element().querySelector("svg")!;
        expect(chevronBounds.right).toBeCloseTo(threadsChevron.getBoundingClientRect().right);
      }
      await expect.element(screen.getByRole("button", { name: /Fix spacing/ })).toBeVisible();
      await expect
        .element(screen.getByRole("button", { name: /Agent: Review/ }))
        .not.toBeInTheDocument();

      await toggle.click();
      await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
      await expect.element(tile).not.toBeInTheDocument();
      expect(localStorage.getItem(agentsExpandedKey)).toBe("false");
      await expect.element(addAgent).toBeEnabled();
      await toggle.click();
      await expect.element(tile).toBeVisible();
    },
  );

  it("keeps the open Agent or Thread visible while its section is collapsed", async () => {
    using stack = new DisposableStack();
    const { agent, worker, home, workerProject } = setup(stack, { secondAgent: true });
    for (const key of ["t3code:sidebar:agents-expanded", "t3code:sidebar:threads-expanded"]) {
      const previous = localStorage.getItem(key);
      stack.defer(() =>
        previous === null ? localStorage.removeItem(key) : localStorage.setItem(key, previous),
      );
      localStorage.removeItem(key);
    }
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: false });
    const pinned = { ...worker, pinnedAt: workerProject.createdAt };
    const regular = threadShell(home.id, 0);
    const threads = vi.mocked(entities.useQuietThreadShells)();
    vi.mocked(entities.useQuietThreadShells).mockReturnValue([
      ...threads.filter((thread) => thread !== worker),
      pinned,
      regular,
    ]);
    const openThread = (thread: EnvironmentThreadShell) =>
      vi.mocked(useThreadRouteTarget).mockReturnValue({
        kind: "server",
        threadRef: scopeThreadRef(thread.environmentId, thread.id),
      });
    stack.defer(() => vi.mocked(useThreadRouteTarget).mockRestore());
    openThread(agent);

    const routeReveal = { observedKey: null, pendingKey: null };
    const sidebar = () => (
      <SidebarProvider>
        <Sidebar routeReveal={routeReveal} />
      </SidebarProvider>
    );
    await using screen = await render(sidebar());
    const agentsToggle = screen.getByRole("button", { name: "Agents (2)", exact: true });
    const threadsToggle = screen.getByRole("button", { name: "Threads (2)", exact: true });
    const reviewTile = screen.getByRole("button", { name: "Review", exact: true });
    const spacingTile = screen.getByRole("button", { name: "Spacing", exact: true });
    const pinnedRow = screen.getByRole("button", { name: /^Fix spacing/ });
    const regularRow = screen.getByRole("button", { name: /^Thread 0/ });

    await expect.element(spacingTile).toBeVisible();
    await agentsToggle.click();
    await expect.element(agentsToggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(reviewTile).toHaveAttribute("aria-current", "page");
    await expect.element(spacingTile).not.toBeInTheDocument();

    openThread(pinned);
    await screen.rerender(sidebar());
    await expect.element(reviewTile).not.toBeInTheDocument();
    await expect.element(regularRow).toBeVisible();
    await threadsToggle.click();
    await expect.element(threadsToggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(pinnedRow).toBeVisible();
    await expect.element(regularRow).not.toBeInTheDocument();

    openThread(regular);
    await screen.rerender(sidebar());
    await expect.element(threadsToggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(regularRow).toBeVisible();
    await expect.element(pinnedRow).not.toBeInTheDocument();
    await threadsToggle.click();
    await expect.element(pinnedRow).toBeVisible();
  });

  it("keeps Agents and Threads that wait for the user while their section is collapsed", async () => {
    using stack = new DisposableStack();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const { agent, worker, home } = setup(stack, { secondAgent: true });
    collapseSections(stack, ["agents", "threads"]);
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: false });
    vi.mocked(useThreadRouteTarget).mockReturnValue({
      kind: "server",
      threadRef: scopeThreadRef(worker.environmentId, worker.id),
    });
    stack.defer(() => vi.mocked(useThreadRouteTarget).mockReset());
    const [pinned, quietPinned, active, quietActive] = [0, 1, 2, 3].map((index) => ({
      ...threadShell(home.id, index),
      pinnedAt: index < 2 ? home.createdAt : null,
    }));
    const [, quietAgent] = vi.mocked(entities.useQuietThreadShells)();
    vi.mocked(entities.useQuietThreadShells).mockReturnValue([
      { ...agent, hasPendingUserInput: true },
      { ...pinned!, hasPendingApprovals: true },
      { ...active!, hasPendingUserInput: true },
      quietAgent!,
      quietPinned!,
      quietActive!,
      worker,
    ]);
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const rows = screen.getByRole("button", { name: /Review|Spacing|Thread \d/i });
    await expect
      .poll(() => rows.elements().map((row) => row.ariaLabel))
      .toEqual([
        "Review · Input",
        "Thread 0, Approval, agent-project",
        "Thread 2, Input, agent-project",
        "Fix spacing, worker-project",
      ]);
    // Keyboard shortcuts count what shows.
    for (const [index, { environmentId, id }] of [agent, pinned!, active!].entries()) {
      await userEvent.keyboard(`{Control>}${index + 1}{/Control}`);
      await vi.waitFor(() =>
        expect(screen.router!.state.location.pathname).toBe(`/${environmentId}/${id}`),
      );
    }
  });

  it("ignores a press on a thread that the tile of a waiting agent just moved", async () => {
    using stack = new DisposableStack();
    const { agent, home } = setup(stack);
    collapseSections(stack, ["agents"]);
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: false });
    const threads = [0, 1].map((index) => threadShell(home.id, index));
    vi.mocked(entities.useQuietThreadShells).mockReturnValue([agent, ...threads]);
    // T3 Code ignores presses on a row for half a second after it moved.
    let now = 0;
    stack.use(vi.spyOn(performance, "now")).mockImplementation(() => now);
    const sidebar = () => (
      <>
        <style>{appCss}</style>
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>
      </>
    );
    await using screen = await render(sidebar());
    const [first, second] = threads.map(({ title }) =>
      screen.getByRole("button", { name: new RegExp(`^${title}\\b`) }),
    );
    await expect.element(first!).toBeVisible();
    const opened: string[] = [];
    stack.defer(
      screen.router!.subscribe("onBeforeNavigate", ({ toLocation }) =>
        opened.push(toLocation.pathname),
      ),
    );

    now += 1_000;
    vi.mocked(entities.useQuietThreadShells).mockReturnValue([
      { ...agent, hasPendingUserInput: true },
      ...threads,
    ]);
    await screen.rerender(sidebar());
    await expect.element(screen.getByRole("button", { name: /^Review\b/ })).toBeVisible();
    await first!.click();
    now += 1_000;
    await second!.click();
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(opened).toEqual([`/${home.environmentId}/${threads[1]!.id}`]);
  });

  it.each(["new group", "stale assignment", "filtered work thread"] as const)(
    "checks the real handoff menu and group write for %s",
    async (scenario) => {
      using stack = new DisposableStack();
      const fromPanel = scenario === "filtered work thread";
      const { agent, worker, group, groupWrite, renameThread, startTurn, home, updateWorker } =
        setup(stack, { grouped: scenario !== "new group", fromPanel });
      if (fromPanel) {
        useUiStateStore
          .getState()
          .setSidebarProjectScopeKeys([`${home.environmentId}:${home.workspaceRoot}`]);
      }
      using toast = vi.spyOn(toastManager, "add");
      const showContextMenu = vi.fn(async (items: readonly ContextMenuItem[]) => {
        const item = items.find((entry) => entry.label === "Move to agent")?.children?.[0];
        expect(item?.label).toBe("Review");
        if (scenario === "stale assignment") {
          updateWorker({ ...worker, group: { id: "newer", name: "Newer" } });
        }
        return item!.id;
      });
      using _bridge = stubGlobal("desktopBridge", {
        getClientPlatform: () => "win32",
        showContextMenu,
      });
      await using screen = await render(
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>,
      );
      if (fromPanel) {
        await expect
          .element(screen.getByRole("button", { name: /Fix spacing/ }))
          .not.toBeInTheDocument();
        await screen.getByRole("button", { name: "Spacing", exact: true }).hover();
        await page
          .getByRole("region", { name: "Spacing’s work threads" })
          .getByRole("button", { name: "Fix spacing", exact: true })
          .click({ button: "right" });
      } else {
        await screen.getByRole("button", { name: /Fix spacing/ }).click({ button: "right" });
      }
      await vi.waitFor(() => expect(showContextMenu).toHaveBeenCalledOnce());
      if (scenario === "stale assignment") {
        await vi.waitFor(() =>
          expect(toast).toHaveBeenCalledWith(expect.objectContaining({ type: "error" })),
        );
        expect(groupWrite).not.toHaveBeenCalled();
      } else if (scenario === "new group") {
        await vi.waitFor(() => expect(groupWrite).toHaveBeenCalledTimes(2));
        const newGroup = groupWrite.mock.calls[0]![0].input.group;
        expect(groupWrite).toHaveBeenNthCalledWith(1, {
          environmentId: agent.environmentId,
          input: {
            threadId: agent.id,
            group: { id: expect.any(String), name: "Review" },
            expectedGroup: null,
          },
        });
        expect(groupWrite).toHaveBeenNthCalledWith(2, {
          environmentId: worker.environmentId,
          input: { threadId: worker.id, group: newGroup, expectedGroup: null },
        });
      } else {
        await vi.waitFor(() =>
          expect(groupWrite).toHaveBeenCalledExactlyOnceWith({
            environmentId: worker.environmentId,
            input: { threadId: worker.id, group, expectedGroup: worker.group ?? null },
          }),
        );
      }
      expect(renameThread).not.toHaveBeenCalled();
      expect(startTurn).not.toHaveBeenCalled();
    },
  );

  it.each(["sent", "delivery retry", "assignment rejected", "already assigned"] as const)(
    "hands off a brief through the sidebar when %s",
    async (scenario) => {
      using stack = new DisposableStack();
      const style = document.createElement("style");
      style.textContent = appCss;
      document.head.append(style);
      stack.defer(() => style.remove());
      await page.viewport(920, 800);
      const { agent, worker, group, groupWrite, startTurn } = setup(stack, {
        alreadyAssigned: scenario === "already assigned",
        secondAgent: scenario === "sent",
      });
      if (scenario === "delivery retry") {
        startTurn.mockResolvedValueOnce(
          AsyncResult.failure(Cause.fail(new Error("Send interrupted"))),
        );
      }
      if (scenario === "assignment rejected") {
        groupWrite.mockResolvedValueOnce(
          AsyncResult.failure(Cause.fail(new Error("Group update rejected"))),
        );
      }
      const showContextMenu = vi.fn(
        async (items: readonly ContextMenuItem[]) =>
          items.find((item) => item.label === "Hand off with a brief")?.id ?? null,
      );
      using _bridge = stubGlobal("desktopBridge", {
        getClientPlatform: () => "win32",
        getLocalEnvironmentEnabled: () => true,
        getLocalEnvironmentBootstraps: () => [],
        showContextMenu,
      });
      await using screen = await render(
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>,
      );
      await screen.getByRole("button", { name: /Fix spacing/ }).click({ button: "right" });
      const dialog = page.getByRole("dialog", { name: "Hand off with a brief" });
      const submit = dialog.getByRole("button", { name: "Send brief" });
      const agentPicker = dialog.getByRole("combobox", { name: "Agent" });
      const brief = dialog.getByRole("textbox", { name: "Brief" });
      const instructions = "Review the findings and remove duplicate tests.";
      await expect.element(dialog.getByText(worker.title, { exact: true })).toBeVisible();
      await expect.element(submit).toBeDisabled();
      await brief.fill(instructions);
      if (scenario === "sent") {
        await expect.element(submit).toBeDisabled();
        await agentPicker.click();
        await page.getByRole("option", { name: /Review/ }).click();
      }
      expect(groupWrite).not.toHaveBeenCalled();
      expect(startTurn).not.toHaveBeenCalled();
      await submit.click();

      if (scenario === "assignment rejected") {
        await expect
          .element(dialog.getByRole("alert").getByText("Could not move the thread. Try again."))
          .toBeVisible();
        await expect.element(brief).toHaveValue(instructions);
        expect(startTurn).not.toHaveBeenCalled();
        return;
      }

      if (scenario === "delivery retry") {
        await expect
          .element(
            dialog
              .getByRole("alert")
              .getByText(
                "The agent has the thread, but T3 Code could not confirm delivery of the brief.",
              ),
          )
          .toBeVisible();
        await expect.element(brief).toHaveValue(instructions);
        await dialog.getByRole("button", { name: "Retry send" }).click();
      }
      await expect.element(dialog).not.toBeInTheDocument();
      if (scenario === "already assigned") {
        expect(groupWrite).not.toHaveBeenCalled();
      } else {
        expect(groupWrite).toHaveBeenCalledExactlyOnceWith({
          environmentId: worker.environmentId,
          input: { threadId: worker.id, group, expectedGroup: null },
        });
        expect(groupWrite).toHaveBeenCalledBefore(startTurn);
      }
      expect(startTurn).toHaveBeenCalledTimes(scenario === "delivery retry" ? 2 : 1);
      expect(startTurn).toHaveBeenNthCalledWith(1, {
        environmentId: agent.environmentId,
        input: {
          commandId: expect.any(String),
          threadId: agent.id,
          runtimeMode: agent.runtimeMode,
          interactionMode: agent.interactionMode,
          dispatchMode: "queue",
          message: {
            messageId: expect.any(String),
            role: "user",
            text: `[Fix spacing](t3-context://v1/thread/thread_work-thread)\n\n${instructions}`,
            attachments: [],
            context: {
              version: 1,
              records: [
                {
                  version: 1,
                  kind: "thread",
                  contextId: "thread_work-thread",
                  label: worker.title,
                  title: worker.title,
                  environmentId: worker.environmentId,
                  threadId: worker.id,
                },
              ],
            },
          },
        },
      });
      if (scenario === "delivery retry") {
        expect(startTurn.mock.calls[1]).toEqual(startTurn.mock.calls[0]);
      }
    },
  );

  it("includes a visible out-of-project agent in keyboard jumps and traversal", async () => {
    using stack = new DisposableStack();
    const { agent, worker, workerProject } = setup(stack);
    useUiStateStore
      .getState()
      .setSidebarProjectScopeKeys([
        `${workerProject.environmentId}:${workerProject.workspaceRoot}`,
      ]);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    vi.mocked(useThreadRouteTarget).mockReturnValue({
      kind: "server",
      threadRef: scopeThreadRef(worker.environmentId, worker.id),
    });
    stack.defer(() => vi.mocked(useThreadRouteTarget).mockReset());
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    await expect.element(screen.getByRole("button", { name: "Review", exact: true })).toBeVisible();
    await userEvent.keyboard("{Control>}{Shift>}{BracketLeft}{/Shift}{/Control}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toBe(`/${agent.environmentId}/${agent.id}`),
    );
    await userEvent.keyboard("{Control>}2{/Control}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toBe(`/${worker.environmentId}/${worker.id}`),
    );
    await userEvent.keyboard("{Control>}1{/Control}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toBe(`/${agent.environmentId}/${agent.id}`),
    );
  });

  it("excludes agent tiles from range selection and the bulk action menu", async () => {
    using stack = new DisposableStack();
    const { agent, worker } = setup(stack, { secondAgent: true });
    const selection = useThreadSelectionStore.getState();
    selection.clearSelection();
    stack.defer(selection.clearSelection);
    const agentRef = scopeThreadRef(agent.environmentId, agent.id);
    const agentKey = scopedThreadKey(agentRef);
    const workerKey = scopedThreadKey(scopeThreadRef(worker.environmentId, worker.id));
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: agentRef });
    stack.defer(() => vi.mocked(useThreadRouteTarget).mockReset());
    const showContextMenu = vi.fn(async (_items: readonly ContextMenuItem[]) => null);
    using _bridge = stubGlobal("desktopBridge", {
      getClientPlatform: () => "win32",
      showContextMenu,
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    await expect
      .element(screen.getByRole("button", { name: "Spacing", exact: true }))
      .toBeVisible();
    const workerRow = screen.getByRole("button", { name: /Fix spacing/ });
    await workerRow.click({ modifiers: ["Shift"] });
    expect(useThreadSelectionStore.getState().selectedThreadKeys).toEqual(new Set([workerKey]));

    // A thread can become an agent after it was selected as an ordinary row.
    await act(() =>
      useThreadSelectionStore.setState({
        selectedThreadKeys: new Set([agentKey, workerKey]),
        anchorThreadKey: workerKey,
      }),
    );
    await workerRow.click({ button: "right" });
    await vi.waitFor(() => expect(showContextMenu).toHaveBeenCalledOnce());
    expect(showContextMenu.mock.calls[0]![0].find((item) => item.id === "delete")?.label).toBe(
      "Delete (1)",
    );
  });

  it("preserves an agent dragged directly from thread search", async () => {
    using stack = new DisposableStack();
    const { agent } = setup(stack);
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    await page.viewport(1000, 700);
    await using screen = await render(
      <>
        <div style={{ width: 320 }}>
          <SidebarProvider>
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </SidebarProvider>
        </div>
        <div
          data-testid="agent-context-drop"
          className="fixed top-40 right-8 z-50 size-20"
          {...threadContextDropTargetProps()}
        />
      </>,
    );
    await screen.getByRole("combobox", { name: "Search threads" }).fill("Agent: Review");
    const result = screen.getByRole("option", { name: /Agent: Review/ });
    await expect.element(result).toBeVisible();
    const target = screen.getByTestId("agent-context-drop").element();
    const onDrop = vi.fn();
    target.addEventListener(THREAD_CONTEXT_DROP_EVENT, onDrop);
    stack.defer(() => target.removeEventListener(THREAD_CONTEXT_DROP_EVENT, onDrop));
    const from = result.element().getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const list = screen.getByRole("listbox", { name: "Thread search results" }).element();
    expect(to.left).toBeGreaterThan(list.getBoundingClientRect().right);
    const dispatch = (node: EventTarget, type: string, bounds: DOMRect) =>
      node.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerType: "mouse",
          pointerId: 1,
          clientX: bounds.left + bounds.width / 2,
          clientY: bounds.top + bounds.height / 2,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
        }),
      );
    // T3 Code cancels a drag when the window resizes, and the resize above can arrive late. Sending
    // the whole drag at once leaves no gap for it.
    await act(() => {
      dispatch(result.element(), "pointerdown", from);
      dispatch(document, "pointermove", to);
      dispatch(document, "pointerup", to);
    });
    expect(onDrop).toHaveBeenCalledOnce();
    expect(onDrop.mock.calls[0]![0].detail).toEqual([
      scopeThreadRef(agent.environmentId, agent.id),
    ]);
  });

  it("renames an agent from its tile with the normal thread editor", async () => {
    using stack = new DisposableStack();
    const { agent, renameThread } = setup(stack);
    using _bridge = stubGlobal("desktopBridge", {
      getClientPlatform: () => "win32",
      showContextMenu: async (items: readonly ContextMenuItem[]) => {
        const rename = items.find((item) => item.id === "rename");
        expect(rename?.disabled).toBe(false);
        return rename!.id;
      },
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const agents = screen.getByRole("region", { name: "Agents" });
    await agents.getByRole("button", { name: "Review", exact: true }).click({ button: "right" });
    const name = agents.getByRole("textbox", { name: "Thread title" });
    await name.fill("Agent: Code Review");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(renameThread).toHaveBeenCalledExactlyOnceWith({
        environmentId: agent.environmentId,
        input: { threadId: agent.id, title: "Agent: Code Review" },
      }),
    );
  });

  it("opens Edit agent from an agent's menu only", async () => {
    using stack = new DisposableStack();
    setup(stack);
    const showContextMenu = vi.fn(
      async (items: readonly ContextMenuItem[]) =>
        items.find((item) => item.label === "Edit agent…")?.id ?? null,
    );
    using _bridge = stubGlobal("desktopBridge", {
      getClientPlatform: () => "win32",
      showContextMenu,
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const dialog = page.getByRole("dialog", { name: "Edit agent" });
    await screen.getByRole("button", { name: /Fix spacing/ }).click({ button: "right" });
    await vi.waitFor(() => expect(showContextMenu).toHaveBeenCalledOnce());
    await expect.element(dialog).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Review", exact: true }).click({ button: "right" });
    await expect.element(dialog).toBeVisible();
    const labels = showContextMenu.mock.lastCall![0].map((item) => item.label);
    expect(labels.indexOf("Edit agent…")).toBe(labels.indexOf("Rename…") + 1);
  });

  it("starts a work thread draft in the agent's existing worktree", async () => {
    using stack = new DisposableStack();
    const { agent, group, startDraft } = setup(stack);
    const opened = Promise.withResolvers<null>();
    startDraft.mockReturnValueOnce(opened.promise);
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    await screen.getByRole("button", { name: "Review", exact: true }).hover();
    const newThread = page.getByRole("button", { name: "New thread under Review" });
    await newThread.click();
    await expect.element(newThread).toBeDisabled();
    expect(startDraft).toHaveBeenCalledExactlyOnceWith(
      scopeProjectRef(agent.environmentId, agent.projectId),
      {
        group,
        branch: agent.branch,
        worktreePath: agent.worktreePath,
        envMode: "worktree",
        startFromOrigin: false,
      },
    );
    opened.resolve(null);
    await expect.element(newThread).toBeEnabled();
  });
});

describe("subagents and side chats in the sidebar", () => {
  /**
   * A thread with subagents and side chats. T3 Code's own thread list has only the subagents that
   * are running, since the others finished before it connected.
   */
  function setup(
    stack: DisposableStack,
    count: number,
    {
      thread = {},
      running = [],
      startedBy = {},
      runningSubagentCounts = {},
      sideChats: sideChatShells = [],
      otherThreads = 0,
      listIsOpen = false,
    }: {
      thread?: Partial<EnvironmentThreadShell>;
      running?: ReadonlyArray<number>;
      /** Which subagent or side chat started which, for those the thread didn't start itself. */
      startedBy?: Readonly<Record<number, number | `side-chat-${number}`>>;
      /** T3 Code's own count for the subagents that started any. */
      runningSubagentCounts?: Readonly<Record<number, number>>;
      sideChats?: ReadonlyArray<Partial<OrchestrationV2ThreadShell>>;
      otherThreads?: number;
      listIsOpen?: boolean;
    } = {},
  ) {
    const settings = getClientSettings();
    const ui = useUiStateStore.getState();
    const panels = useRightPanelStore.getState();
    stack.defer(() => __setClientSettingsForTests(settings));
    stack.defer(() => useUiStateStore.setState(ui, true));
    stack.defer(() => useRightPanelStore.setState(panels, true));
    stack.defer(() => useOpenLists.setState({ lists: new Map() }));
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    useUiStateStore.setState({
      sidebarProjectScopeKeys: [],
      sidebarExcludedEnvironmentIds: [],
      projectExpandedById: {},
    });
    const proj = project("lineage-project");
    // T3 Code keeps a thread in Working for 2 seconds after it stops, so a test would wait for the
    // one before it if both used the same ID.
    const parent = { ...threadShell(proj.id, 0, newThreadId()), ...thread };
    const parentRef = scopeThreadRef(parent.environmentId, parent.id);
    if (listIsOpen) useOpenLists.getState().setList(threadKey(parentRef), "first");
    const others = Array.from({ length: otherThreads }, (_, index) =>
      threadShell(proj.id, index + 1),
    );
    const subagentId = (index: number) => ThreadId.make(`subagent-${index}`);
    const subagents = Array.from({ length: count }, (_, index) => {
      const { source } = makeThreadFixture({
        environmentId: parent.environmentId,
        id: subagentId(index),
        projectId: proj.id,
        title: `Subagent: Task ${index}`,
      });
      const starter = startedBy[index] ?? parent.id;
      return {
        ...source,
        status: running.includes(index) ? ("running" as const) : ("completed" as const),
        runningSubagentCount: runningSubagentCounts[index] ?? 0,
        lineage: {
          rootThreadId: parent.id,
          parentThreadId:
            typeof starter === "number" ? subagentId(starter) : ThreadId.make(starter),
          relationshipToParent: "subagent" as const,
        },
      };
    });
    const sideChats = sideChatShells.map((sideChat, index) => ({
      ...threadShell(proj.id, 0).source,
      id: ThreadId.make(`side-chat-${index}`),
      title: `Question ${index}`,
      status: "completed" as const,
      ...sideChat,
      lineage: {
        rootThreadId: parent.id,
        parentThreadId: parent.id,
        relationshipToParent: "fork" as const,
        sideChat: true,
      },
    }));
    stack
      .use(vi.spyOn(environments, "useConnectedEnvironmentIds"))
      .mockReturnValue([proj.environmentId]);
    stack.use(vi.spyOn(entities, "useProjects")).mockReturnValue([proj]);
    const listed = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([parent, ...others]);
    stack
      .use(vi.spyOn(entities, "useQuietThreadShells"))
      .mockImplementation(() => useAtomValue(listed));
    // Rows then show the threads above, which can have what T3 Code would work out itself.
    stack.use(vi.spyOn(entities, "useQuietThreadShell")).mockReturnValue(null);
    const shell = environmentShell.stateAtom(parent.environmentId);
    const catalog = environmentCatalog.catalogAtom;
    const family = Atom.make(
      AsyncResult.success({
        snapshotSequence: 1,
        threads: [parent.source, ...sideChats, ...subagents],
      }),
    );
    const unanswered = Atom.make(AsyncResult.initial<OrchestrationV2ThreadFamily>(true));
    const read = stack.use(vi.spyOn(threadFamilies, "familyAtom"));
    read.mockImplementation((_, threadId) => (threadId === parent.id ? family : unanswered));
    let listsFinished = false;
    const listFinished = Atom.make((get) => {
      listsFinished = true;
      get.addFinalizer(() => (listsFinished = false));
      return null;
    });
    const nothing = Atom.make(null);
    stack
      .use(vi.spyOn(threadFamilies, "mountAtom"))
      .mockImplementation((_, threadId) => (threadId === parent.id ? listFinished : nothing));
    const registry = AtomRegistry.make({
      initialValues: [
        Atom.initialValue(
          shell,
          AsyncResult.success({
            ...EMPTY_SHELL_STATE,
            status: "live",
            generation: 1,
            snapshot: Option.some({
              schemaVersion: 1,
              snapshotSequence: 1,
              projects: [],
              threads: [
                ...[parent, ...others].map(({ source }) => source),
                ...sideChats,
                ...running.map((index) => subagents[index]!),
              ],
              archivedThreads: [],
            }),
          }),
          { skipInitialRun: true },
        ),
        // Otherwise T3 Code finds that it doesn't know this environment and hides its side chats.
        Atom.initialValue(catalog, AsyncResult.success({ isReady: false, entries: new Map() }), {
          skipInitialRun: true,
        }),
      ],
    });
    stack.defer(() => registry.dispose());
    registry.mount(catalog);
    registry.mount(shell);
    registry.mount(family);
    registry.mount(listed);
    return {
      parent,
      parentRef,
      others,
      subagents,
      sideChats,
      /** T3 Code's read of the threads that finished before it connected. */
      read,
      /** Resolves once T3 Code has noticed that a thread is on the screen, so it has a count. */
      countIsRead: ({ environmentId, id } = parent) =>
        vi.waitFor(() => expect(read).toHaveBeenCalledWith(environmentId, id)),
      /** Whether T3 Code's own list has the finished subagents too. */
      listsFinished: () => listsFinished,
      /** The answer of a new read, as after reconnecting. */
      readAgain: (threads: ReadonlyArray<OrchestrationV2ThreadShell>) =>
        registry.set(family, AsyncResult.success({ snapshotSequence: 2, threads: [...threads] })),
      listThreads: (threads: ReadonlyArray<EnvironmentThreadShell>) =>
        registry.set(listed, threads),
      sidebar: (
        <RegistryContext value={registry}>
          <SidebarProvider>
            {/* As high as the window, as in T3 Code, so that long thread lists scroll. */}
            <div className="flex h-svh flex-col">
              <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
            </div>
          </SidebarProvider>
        </RegistryContext>
      ),
    };
  }

  /** T3 Code only lets threads be dragged on a server that it knows can reorder them. */
  function allowDragging(stack: DisposableStack, { environmentId }: EnvironmentThreadShell) {
    stack.use(vi.spyOn(session, "useEnvironmentScope")).mockReturnValue(true);
    stack
      .use(vi.spyOn(entities, "useServerConfigEnvironmentIds"))
      .mockReturnValue(new Set([environmentId]));
  }

  /** Presses an element. The pointer events it returns are sent that far below the press. */
  function press(pressed: Element) {
    const { left, top } = pressed.getBoundingClientRect();
    const send = (target: EventTarget, type: string, moved: number) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          buttons: 1,
          clientX: left,
          clientY: top + moved,
        }),
      );
    send(pressed, "pointerdown", 0);
    return {
      // T3 Code cancels the moves that drag a row.
      drags: (moved: number) => !send(document, "pointermove", moved),
      release(moved: number) {
        send(document, "pointerup", moved);
        // A browser sends a click next. T3 Code ignores the one after a drag, and only that one.
        document.body.click();
      },
    };
  }

  it("keeps the count of finished subagents and lists them on click", async () => {
    using stack = new DisposableStack();
    const { parent, parentRef, subagents, listsFinished, sidebar } = setup(stack, 7);
    vi.mocked(useThreadRouteRef).mockReturnValue(parentRef);
    stack.defer(() => vi.mocked(useThreadRouteRef).mockReset());
    await using screen = await render(sidebar);
    const count = screen.getByRole("button", { name: "7 subagents", exact: true });
    const list = screen.getByRole("list", { name: `Subagents and side chats of ${parent.title}` });
    const pathname = () => screen.router!.state.location.pathname;

    await expect.element(count).toHaveAttribute("aria-expanded", "false");
    expect(count.element().querySelector("svg.lucide-bot")).not.toBeNull();
    await expect.element(list).not.toBeInTheDocument();
    expect(listsFinished()).toBe(false);
    await count.click();
    await expect.element(count).toHaveAttribute("aria-expanded", "true");
    expect(count.element().getAttribute("aria-controls")).toBe(list.element().id);
    expect(pathname()).toBe("/");
    // T3 Code marks the thread of an open subagent, which it can only find in its own list.
    expect(listsFinished()).toBe(true);
    await expect
      .poll(() => list.getByRole("button", { name: /, Done$/ }).elements())
      .toHaveLength(5);

    await list.getByRole("button", { name: "Show 2 more" }).click();
    await expect
      .poll(() => list.getByRole("button", { name: /, Done$/ }).elements())
      .toHaveLength(7);
    await list.getByRole("button", { name: "Show less" }).click();
    await expect
      .poll(() => list.getByRole("button", { name: /, Done$/ }).elements())
      .toHaveLength(5);

    // By default, T3 Code opens subagents in the side panel of a thread.
    const subagent = list.getByRole("button", { name: "Task 1, Done" });
    await subagent.click();
    await vi.waitFor(() => expect(pathname()).toBe(`/${parent.environmentId}/${parent.id}`));
    const { byThreadKey, close } = useRightPanelStore.getState();
    expect(selectActiveRightPanelSurface(byThreadKey, parentRef)).toMatchObject({
      kind: "thread",
      threadId: subagents[1]!.id,
    });
    await expect.element(subagent).toHaveAttribute("aria-current", "true");
    await act(() => close(parentRef));
    await expect.element(subagent).not.toHaveAttribute("aria-current");

    await count.click();
    await expect.element(list).not.toBeInTheDocument();
    await vi.waitFor(() => expect(listsFinished()).toBe(false));
  });

  it("reaches the list with the arrow keys and opens a subagent on the main screen", async () => {
    using stack = new DisposableStack();
    const { parent, subagents, sidebar } = setup(stack, 2);
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sideThreadOpenTarget: "main" });
    vi.mocked(useThreadRouteRef).mockReturnValue(
      scopeThreadRef(parent.environmentId, subagents[1]!.id),
    );
    stack.defer(() => vi.mocked(useThreadRouteRef).mockReset());
    await using screen = await render(sidebar);
    const row = screen.getByRole("button", { name: /^Thread 0/ });
    const first = screen.getByRole("button", { name: "Task 0, Done" });
    const second = screen.getByRole("button", { name: "Task 1, Done" });

    await screen.getByRole("button", { name: "2 subagents", exact: true }).click();
    await expect.element(second).toHaveAttribute("aria-current", "page");
    await expect.element(first).not.toHaveAttribute("aria-current");

    row.element().focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(first).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(second).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(row).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}{Enter}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toBe(
        `/${parent.environmentId}/${subagents[0]!.id}`,
      ),
    );
  });

  it("lists side chats above the subagents and opens them the same way", async () => {
    using stack = new DisposableStack();
    const { parent, parentRef, sideChats, sidebar } = setup(stack, 7, {
      startedBy: { 6: "side-chat-0" },
      sideChats: [{ status: "running" }, {}, { status: "failed" }, {}, {}, {}],
    });
    vi.mocked(useThreadRouteRef).mockReturnValue(parentRef);
    stack.defer(() => vi.mocked(useThreadRouteRef).mockReset());
    await using screen = await render(sidebar);
    const count = screen.getByRole("button", { name: "7 subagents, 6 side chats", exact: true });
    const list = screen.getByRole("list", { name: `Subagents and side chats of ${parent.title}` });
    const names = () =>
      list
        .getByRole("button")
        .elements()
        .map((row) => row.getAttribute("aria-label") ?? row.textContent);
    await expect.element(count).toHaveTextContent("76");

    await count.click();
    await expect.element(list).toBeVisible();
    const sideChatRows = [
      "Question 0, Side chat · Running",
      "Task 6, Done",
      "Question 1, Side chat · Done",
      "Question 2, Side chat · Failed",
      "Question 3, Side chat · Done",
      "Question 4, Side chat · Done",
      "Question 5, Side chat · Done",
    ];
    const subagentRows = [0, 1, 2, 3, 4, 5].map((index) => `Task ${index}, Done`);
    expect(names()).toEqual([
      ...sideChatRows.slice(0, 5),
      ...subagentRows.slice(0, 5),
      "Show 3 more",
    ]);
    // A side chat that has nothing to say only has the icon of one.
    const icons = (name: string) =>
      list.getByRole("button", { name }).element().querySelectorAll("svg").length;
    expect(sideChatRows.slice(0, 5).map(icons)).toEqual([2, 1, 1, 2, 1]);

    await list.getByRole("button", { name: "Show 3 more" }).click();
    await expect.poll(names).toEqual([...sideChatRows, ...subagentRows, "Show less"]);

    const sideChat = list.getByRole("button", { name: /^Question 1/ });
    await sideChat.click();
    await expect.element(sideChat).toHaveAttribute("aria-current", "true");
    expect(
      selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, parentRef),
    ).toMatchObject({ kind: "thread", threadId: sideChats[1]!.id });
  });

  it("counts and lists the side chats of a thread without subagents", async () => {
    using stack = new DisposableStack();
    const { sidebar } = setup(stack, 0, { sideChats: [{}, {}] });
    await using screen = await render(sidebar);
    const count = screen.getByRole("button", { name: "2 side chats", exact: true });
    await expect.element(count).toHaveTextContent("2");
    await count.click();
    await expect.element(screen.getByRole("button", { name: /^Question 1/ })).toBeVisible();
  });

  it("shows a thread under Working while its side chats work or wait", async () => {
    using stack = new DisposableStack();
    localStorage.setItem("t3code:sidebar:working-expanded", "true");
    stack.defer(() => localStorage.removeItem("t3code:sidebar:working-expanded"));
    const { parent, sideChats, listThreads, sidebar } = setup(stack, 0, { sideChats: [{}, {}] });
    // As in T3 Code, the row reads its thread again, without what the sidebar added to it.
    vi.mocked(entities.useQuietThreadShell).mockReturnValue(parent);
    const listSideChats = (...states: ReadonlyArray<Partial<OrchestrationV2ThreadShell>>) =>
      listThreads([
        parent,
        ...states.map((state, index) =>
          presentThreadShell(parent.environmentId, {
            ...sideChats[index]!,
            latestRunId: RunId.make(`run-${index}`),
            ...state,
          }),
        ),
      ]);
    const waiting = { pendingBackgroundTasks: [{ taskId: "task", kind: "subagent" }] } as const;
    listSideChats({ status: "running" }, waiting);
    await using screen = await render(sidebar);
    const row = screen.getByRole("button", { name: /^Thread 0/ });
    await expect.element(row).toHaveAccessibleName(/^Thread 0, 2 side chats,/);
    expect(row.element().querySelector("svg.lucide-circle-dashed")).not.toBeNull();
    expect(row.element().closest("li")!.dataset.sidebarSection).toBe("working");

    await act(() => listSideChats({}, waiting));
    await expect.element(row).toHaveAccessibleName(/^Thread 0, Side chat,/);
    expect(row.element().querySelector("svg.lucide-circle-dot-dashed")).not.toBeNull();
  });

  it.each([
    { rows: "without the item", settings: { sidebarRowLayout: { hidden: ["subagents"] } } },
    { rows: "in a project folder", settings: { boringSidebarEnabled: true } },
    {
      rows: "on the settled shelf",
      thread: { settledOverride: "settled", settledAt: "2026-01-01T00:00:00.000Z" } as const,
    },
  ])("hides the count and an open list on rows $rows", async ({ settings, thread = {} }) => {
    using stack = new DisposableStack();
    const { sidebar } = setup(stack, 2, { thread, sideChats: [{}], listIsOpen: true });
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, ...settings });
    localStorage.setItem("t3code:sidebar:settled-expanded", "true");
    stack.defer(() => localStorage.removeItem("t3code:sidebar:settled-expanded"));
    await using screen = await render(sidebar);
    await expect.element(screen.getByRole("button", { name: /^Thread 0/ })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /subagent|side chat/i }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole("list", { name: /Subagents/ })).not.toBeInTheDocument();
  });

  it("counts running subagents of subagents and those on a linked machine", async () => {
    using stack = new DisposableStack();
    const { sidebar } = setup(stack, 5, {
      // Task 0, Task 2 while it waits for Task 3, and two on a linked machine.
      thread: { runningSubagentCount: 4 },
      running: [0, 1, 3],
      startedBy: { 1: 0, 3: 2 },
      // Task 0 started Task 1 and one on a linked machine.
      runningSubagentCounts: { 0: 2, 2: 1 },
    });
    await using screen = await render(sidebar);
    const count = screen.getByRole("button", { name: "6 running subagents", exact: true });
    await expect.element(count).toHaveTextContent("6");
    expect(count.element().querySelector("svg.lucide-circle-dashed")).not.toBeNull();

    await count.click();
    await expect.element(screen.getByRole("button", { name: "Task 0, Running" })).toBeVisible();
  });

  it("drags a thread by its row but not by its subagents", async () => {
    using stack = new DisposableStack();
    const { parent, sidebar } = setup(stack, 1, { listIsOpen: true });
    allowDragging(stack, parent);
    await using screen = await render(sidebar);
    const subagent = screen.getByRole("button", { name: "Task 0, Done" });
    await expect.element(subagent).toBeVisible();

    const startsDrag = (pressed: Element) => {
      const { drags, release } = press(pressed);
      const dragged = drags(30);
      release(30);
      return dragged;
    };
    expect(startsDrag(subagent.element())).toBe(false);
    expect(startsDrag(screen.getByRole("button", { name: /^Thread 0/ }).element())).toBe(true);
  });

  /**
   * Takes a picture of the whole page, because vitest can't picture one element if T3 Code opens its
   * hover card meanwhile. What it returns reads the colors from a point on the screen straight down.
   */
  async function takePicture() {
    const png = await page.screenshot({ save: false, animations: "disabled" });
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${png}`)).blob(),
    );
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    canvas.drawImage(image, 0, 0);
    const { left, top } = document.body.getBoundingClientRect();
    return (x: number, from: number, to = from + 1) => {
      const { data } = canvas.getImageData(x - left, from - top, 1, to - from);
      return Array.from({ length: to - from }, (_, y) => data.slice(y * 4, y * 4 + 3));
    };
  }
  /** Allows for the rounding when a see-through color is drawn in another way. */
  const differsFrom = (color: Uint8ClampedArray) => (other: Uint8ClampedArray) =>
    color.some((value, index) => Math.abs(value - other[index]!) > 1);
  const startOf = (element: Element) => Math.round(element.getBoundingClientRect().left);
  const middleOf = (element: Element) => {
    const { top, height } = element.getBoundingClientRect();
    return Math.round(top + height / 2);
  };
  /** Leaves room next to the sidebar, where T3 Code opens its card about the thread in use. */
  async function renderInTheme(theme: string, sidebar: ReactNode) {
    await page.viewport(900, 700);
    return render(
      <>
        <style>{appCss}</style>
        <div data-app-sidebar className={`w-72 bg-sidebar ${theme}`}>
          {sidebar}
        </div>
      </>,
    );
  }

  it.each([
    { theme: "light", rows: "a card", thread: {} },
    {
      theme: "dark",
      rows: "a working row in a colored group",
      thread: {
        remoteWorking: true,
        group: {
          id: "g",
          name: "Group",
          icon: { kind: "lucide", name: "palette", color: "violet" } as const,
        },
      },
    },
  ])("draws the background of $rows around its open list in $theme", async ({ theme, thread }) => {
    using stack = new DisposableStack();
    const { parent, parentRef, others, subagents, listThreads, sidebar } = setup(stack, 2, {
      thread,
      otherThreads: 1,
    });
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarThreadGroupTint: true });
    const threads = [parent, { ...others[0]!, ...thread }];
    listThreads(threads);
    stack.defer(() => useThreadSelectionStore.getState().clearSelection());
    stack.defer(() => useComposerDraftStore.getState().setPrompt(parentRef, ""));
    let openThread: ScopedThreadRef | null = null;
    let openSubagent: ScopedThreadRef | null = null;
    vi.mocked(useThreadRouteTarget).mockImplementation(
      () => openThread && { kind: "server", threadRef: openThread },
    );
    vi.mocked(useThreadRouteRef).mockImplementation(() => openSubagent ?? openThread);
    stack.defer(() => vi.mocked(useThreadRouteTarget).mockReset());
    stack.defer(() => vi.mocked(useThreadRouteRef).mockReset());
    await using screen = await renderInTheme(theme, sidebar);
    const row = screen.getByRole("button", { name: /^Thread 0/ });
    const other = screen.getByRole("button", { name: /^Thread 1/ });
    const list = screen.getByRole("list", { name: `Subagents and side chats of ${parent.title}` });
    const setList = (open: boolean) =>
      act(() => useOpenLists.getState().setList(threadKey(parentRef), open ? "first" : null));
    await expect.element(row).toBeVisible();

    const looks = {
      "under the pointer": () => row.hover(),
      "with a draft, under the pointer": () =>
        act(() => useComposerDraftStore.getState().setPrompt(parentRef, "Draft")),
      "with a draft": () => other.hover(),
      selected: () => row.click({ modifiers: ["ControlOrMeta"] }),
      open: () => {
        openThread = parentRef;
        return act(() => listThreads([...threads]));
      },
    };
    const start = startOf(row.element());
    for (const [name, change] of Object.entries(looks)) {
      await change();
      const [closed] = (await takePicture())(start + 3, middleOf(row.element()));
      await setList(true);
      const colors = await takePicture();
      const listMiddle = middleOf(list.element());
      const down = colors(start + 3, middleOf(row.element()), listMiddle);
      expect(down.filter(differsFrom(closed!)), name).toEqual([]);
      // The sidebar shows next to it.
      expect(colors(start - 3, listMiddle).filter(differsFrom(closed!)), name).toHaveLength(1);
      await setList(false);
    }

    // T3 Code also draws a thread as open while one of its subagents is.
    openSubagent = scopeThreadRef(parent.environmentId, subagents[1]!.id);
    await setList(true);
    const [first, second] = [0, 1].map((index) => list.getByRole("button").nth(index));
    await first!.hover();
    const colors = await takePicture();
    const shades = [
      colors(start + 3, middleOf(list.element())),
      ...[first!, second!].map((line) =>
        colors(startOf(line.element()) + 3, middleOf(line.element())),
      ),
    ].map(String);
    expect(new Set(shades).size, shades.join(" / ")).toBe(3);
  });

  it("draws a line to everything in the list from what started it", async () => {
    using stack = new DisposableStack();
    const { parent, parentRef, sidebar } = setup(stack, 8, {
      running: [0, 1, 2, 3, 4, 5, 6, 7],
      startedBy: { 1: 0, 2: 1, 3: 2, 4: 3, 6: 5, 7: 5 },
      sideChats: [{}],
    });
    useOpenLists.getState().setList(threadKey(parentRef), "all");
    await using screen = await renderInTheme("light", sidebar);
    const list = screen.getByRole("list", { name: `Subagents and side chats of ${parent.title}` });
    await expect.element(list).toBeVisible();
    const colors = await takePicture();
    const { left, top } = list.element().getBoundingClientRect();
    const isDrawn = differsFrom(colors(left - 3, top)[0]!);
    const rows = list.getByRole("button").elements();
    const starts = [...new Set(rows.map(startOf))];

    /** The lines in front of a row, such as "│├" for one that goes past it and one that has it. */
    const linesOf = (row: Element) => {
      const { top, bottom } = row.getBoundingClientRect();
      const lines = starts.filter((start) => start <= startOf(row));
      return lines.map((start) => {
        const line = colors(start - 10, top, bottom);
        const goesOn = isDrawn(line[0]!) && !line.some(differsFrom(line[0]!));
        const ends = line.slice(0, 9).every(isDrawn) && !line.slice(16).some(isDrawn);
        const branches = colors(start - 4, top, bottom).some(isDrawn);
        const none = !line.some(isDrawn);
        return (goesOn ? "│├" : ends ? "?└" : none ? " ?" : "??")[branches ? 1 : 0];
      });
    };
    expect(rows.map((row) => `${linesOf(row).join("")} ${row.textContent}`)).toEqual([
      "├ Question 0",
      "├ Task 0",
      "│└ Task 1",
      "│ └ Task 2",
      "│  └ Task 3",
      "│   └ Task 4",
      "├ Task 5",
      "│├ Task 6",
      "│└ Task 7",
      "└ Show less",
    ]);
  });

  it("keeps room for the titles of subagents many levels down", async () => {
    using stack = new DisposableStack();
    const levels = Array.from({ length: 16 }, (_, index) => index);
    const { parentRef, sidebar } = setup(stack, levels.length, {
      startedBy: Object.fromEntries(levels.slice(1).map((index) => [index, index - 1])),
    });
    useOpenLists.getState().setList(threadKey(parentRef), "all");
    await using screen = await renderInTheme("light", sidebar);
    const rows = screen.getByRole("button", { name: /^Task/ });
    await expect.poll(() => rows.elements()).toHaveLength(levels.length);
    const starts = rows.elements().map((row) => row.getBoundingClientRect().left);
    expect(starts).toEqual([...new Set(starts)].toSorted((left, right) => left - right));
    const { width } = rows.last().element().getBoundingClientRect();
    expect(width).toBeGreaterThan(80);
  });

  it.each(["light", "dark"])("keeps the look of a row with keyboard focus in %s", async (theme) => {
    using stack = new DisposableStack();
    const { parent, parentRef, sidebar } = setup(stack, 2);
    await using screen = await renderInTheme(theme, sidebar);
    const row = screen.getByRole("button", { name: /^Thread 0/ });
    const list = screen.getByRole("list", { name: `Subagents and side chats of ${parent.title}` });
    await row.hover();
    const start = startOf(row.element());
    const lookAt = async (element: Element) => {
      const colors = await takePicture();
      return {
        edge: colors(start + 1, middleOf(row.element())),
        inside: colors(start + 3, middleOf(element)),
      };
    };
    const unfocused = await lookAt(row.element());
    await userEvent.keyboard("{Shift}");
    row.element().focus();
    const focused = await lookAt(row.element());
    expect(focused.edge).not.toEqual(unfocused.edge);

    await act(() => useOpenLists.getState().setList(threadKey(parentRef), "first"));
    expect(await lookAt(list.element())).toEqual(focused);
  });

  it("reads the subagents only of threads near the screen or with an open list", async () => {
    using stack = new DisposableStack();
    const setUp = setup(stack, 2, { otherThreads: 60 });
    const { parent, others, subagents, read, countIsRead, readAgain, sidebar } = setUp;
    const last = others.at(-1)!;
    await using screen = await render(
      <>
        <style>{appCss}</style>
        {sidebar}
      </>,
    );
    const count = screen.getByRole("button", { name: /subagent/ });
    await expect.element(count).toHaveTextContent("2");
    const lastRow = screen.getByRole("button", { name: new RegExp(`^${last.title}\\b`) });
    await expect.element(lastRow).toBeInTheDocument();
    expect(read).not.toHaveBeenCalledWith(last.environmentId, last.id);

    lastRow.element().scrollIntoView();
    await countIsRead(last);
    // The first row is out of view now, so it only keeps its count.
    await act(() => readAgain([parent.source, subagents[0]!]));
    await expect.element(count).toHaveTextContent("2");
    // This click doesn't scroll back to it.
    await act(() => (count.element() as HTMLElement).click());
    await expect.element(count).toHaveTextContent("1");
  });

  /** Resolves when T3 Code has heard about every new size, which it does before each paint. */
  const sizesReported = () =>
    new Promise<void>((resolve) => {
      const stop = observeResize(document.body, () => {
        stop();
        resolve();
      });
    });

  it("doesn't slide the rows below one that changed height earlier", async () => {
    using stack = new DisposableStack();
    const setUp = setup(stack, 2, { otherThreads: 4 });
    const { parent, others, subagents, countIsRead, readAgain, listThreads, sidebar } = setUp;
    listThreads([]);
    readAgain([parent.source]);
    await using screen = await render(sidebar);
    await act(() => listThreads([parent, ...others]));
    const count = screen.getByRole("button", { name: /^\d subagents$/ });
    const next = screen.getByRole("button", { name: /^Thread 1\b/ });
    await expect.element(next).toBeVisible();
    await countIsRead();
    const nextRow = next.element().closest("li")!;
    const animate = stack.use(vi.spyOn(Element.prototype, "animate"));
    const changes = {
      "the count appears": () => act(() => readAgain([parent.source, ...subagents])),
      "the list opens": () => count.click(),
      "the list closes": () => count.click(),
    };
    for (const [index, [name, change]] of Object.entries(changes).entries()) {
      const { offsetTop } = nextRow;
      await change();
      await sizesReported();
      expect(nextRow.offsetTop, name).not.toBe(offsetTop);
      animate.mockClear();
      // Only the last thread leaves now, so the one below the subagents stays where it is.
      const listed = others.slice(0, -1 - index);
      await act(() => listThreads([parent, ...listed]));
      const animated = animate.mock.contexts.map((row) => (row as Element).textContent);
      expect(animated, name).toContainEqual(expect.stringContaining(others[listed.length]!.title));
      expect(animated, name).not.toContainEqual(expect.stringContaining(others[0]!.title));
    }
  });

  it("lets rows finish sliding when a count appears above them", async () => {
    using stack = new DisposableStack();
    const setUp = setup(stack, 1, { otherThreads: 2 });
    const { parent, others, subagents, countIsRead, readAgain, listThreads, sidebar } = setUp;
    readAgain([parent.source]);
    await using screen = await render(sidebar);
    const last = screen.getByRole("button", { name: /^Thread 2\b/ });
    await expect.element(last).toBeVisible();
    await countIsRead();
    const row = last.element().closest("li")!;
    const shownAt = () => row.getBoundingClientRect().top;
    const before = { shownAt: shownAt(), offsetTop: row.offsetTop };

    // Rows stay where their slide starts, which is where they were shown before.
    const { animate } = Element.prototype;
    stack.use(vi.spyOn(Element.prototype, "animate")).mockImplementation(function (
      this: Element,
      ...options
    ) {
      const animation = animate.apply(this, options);
      animation.pause();
      return animation;
    });
    await act(() => listThreads([parent, others[1]!]));
    await act(() => readAgain([parent.source, ...subagents]));
    await sizesReported();
    await expect.element(screen.getByRole("button", { name: "1 subagent" })).toBeVisible();
    expect(row.offsetTop).toBeLessThan(before.offsetTop - 10);
    expect(Math.abs(shownAt() - before.shownAt)).toBeLessThan(2);
  });

  it("doesn't slide rows that a drag is moving when a count appears", async () => {
    using stack = new DisposableStack();
    const { parent, subagents, countIsRead, readAgain, sidebar } = setup(stack, 1, {
      otherThreads: 2,
    });
    allowDragging(stack, parent);
    readAgain([parent.source]);
    await using screen = await render(sidebar);
    const [passed, dragged] = [1, 2].map((index) =>
      screen.getByRole("button", { name: new RegExp(`^Thread ${index}\\b`) }),
    );
    await expect.element(dragged!).toBeVisible();
    await countIsRead();

    const { drags, release } = press(dragged!.element());
    const row = passed!.element().closest("li")!;
    const { offsetTop } = row;
    // Thread 1 makes room with a CSS transition, which shouldn't end before the count appears.
    await vi.waitFor(() => {
      drags(-row.offsetHeight);
      expect(row.getAnimations()).not.toHaveLength(0);
    });
    for (const transition of row.getAnimations()) transition.pause();
    const animate = stack.use(vi.spyOn(Element.prototype, "animate"));
    await act(() => readAgain([parent.source, ...subagents]));
    await sizesReported();
    expect(row.offsetTop).toBeGreaterThan(offsetTop);
    expect(animate).not.toHaveBeenCalled();
    release(-row.offsetHeight);
  });

  it("ignores a press on a row that a growing or shrinking list just moved", async () => {
    using stack = new DisposableStack();
    const { parent, others, subagents, readAgain, listThreads, sidebar } = setup(stack, 3, {
      otherThreads: 3,
      listIsOpen: true,
    });
    listThreads([parent, ...others.slice(0, 2)]);
    readAgain([parent.source, subagents[0]!]);
    // T3 Code ignores presses on a row for half a second after it moved.
    let now = 0;
    stack.use(vi.spyOn(performance, "now")).mockImplementation(() => now);
    await using screen = await render(
      <>
        <style>{appCss}</style>
        {sidebar}
      </>,
    );
    const rows = others.map(({ title }) =>
      screen.getByRole("button", { name: new RegExp(`^${title}\\b`) }),
    );
    const opens = (index: number) =>
      vi.waitFor(() =>
        expect(screen.router!.state.location.pathname).toBe(
          `/${parent.environmentId}/${others[index]!.id}`,
        ),
      );
    await expect.element(rows[0]!).toBeVisible();

    // A closed sidebar can stay mounted, and showing it again moves no rows.
    now += 1_000;
    screen.container.hidden = true;
    await sizesReported();
    screen.container.hidden = false;
    await rows[0]!.click();
    await opens(0);

    for (const listed of [subagents, subagents.slice(0, 1)]) {
      now += 1_000;
      await act(() => readAgain([parent.source, ...listed]));
      await sizesReported();
      // It moves at once instead of sliding over the list.
      expect(rows[1]!.element().closest("li")!.getAnimations()).toHaveLength(0);
      await rows[1]!.click();
      await opens(0);
    }
    now += 1_000;
    await rows[1]!.click();
    await opens(1);

    // What's above the list can move all rows together, also right after a thread arrived.
    now += 1_000;
    await act(() => {
      flushSync(() => listThreads([parent, ...others]));
      rows[0]!.element().closest("ul")!.style.marginTop = "100px";
    });
    await sizesReported();
    await rows[0]!.click();
    await opens(0);
  });

  it("ignores a press on a subagent that a new thread just moved", async () => {
    using stack = new DisposableStack();
    const { parent, parentRef, others, listThreads, sidebar } = setup(stack, 7, {
      otherThreads: 1,
      listIsOpen: true,
    });
    listThreads([parent]);
    let now = 0;
    stack.use(vi.spyOn(performance, "now")).mockImplementation(() => now);
    await using screen = await renderInTheme("light", sidebar);
    const subagent = screen.getByRole("button", { name: "Task 0, Done" });
    const opened = () =>
      selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, parentRef);
    await expect.element(subagent).toBeVisible();

    now += 1_000;
    await act(() => listThreads([{ ...others[0]!, pinnedAt: parent.createdAt }, parent]));
    await subagent.click();
    expect(opened()).toBeNull();
    now += 1_000;
    await subagent.click();
    expect(opened()).not.toBeNull();
  });

  it("has the same icon on T3 Code's own count of running subagents", async () => {
    using stack = new DisposableStack();
    // Only one on a linked machine, so there is nothing to list.
    const { countIsRead, sidebar } = setup(stack, 0, { thread: { runningSubagentCount: 1 } });
    await using screen = await render(sidebar);
    const count = screen.getByRole("img", { name: "1 subagent running" });
    await expect.element(count).toHaveTextContent("1");
    await countIsRead();
    expect(count.element().querySelector("svg.lucide-circle-dashed")).not.toBeNull();
  });
});
