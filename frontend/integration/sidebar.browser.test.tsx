import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  THREAD_CONTEXT_DROP_EVENT,
  threadContextDropTargetProps,
} from "~/components/chat/threadContextDrag";
import Sidebar from "~/components/Sidebar";
import { SidebarProvider } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { dismissContextMenu } from "~/contextMenuFallback";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import appCss from "~/index.css?inline";
import * as entities from "~/state/entities";
import * as environments from "~/state/environments";
import * as session from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { makeThreadFixture } from "~/test-fixtures";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import type { Project } from "~/types";
import { useUiStateStore } from "~/uiStateStore";
import { act, render } from "../../../test/render";

// These tests render T3 Code's real sidebar with the patches applied. It reads app-wide state that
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

function menuItem(name: string) {
  return page.getByRole("menuitem", { name, exact: true });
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
    // The menu isn't part of the rendered sidebar, so it would stay open for the next test.
    stack.defer(() => dismissContextMenu());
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
        // T3 Code renames a thread in its row, and this thread has none.
        await expect.element(menuItem("Rename…")).toBeDisabled();
      } else {
        await screen.getByRole("button", { name: /Fix spacing/ }).click({ button: "right" });
      }
      await menuItem("Move to agent").click();
      if (scenario === "stale assignment") {
        updateWorker({ ...worker, group: { id: "newer", name: "Newer" } });
      }
      await menuItem("Review").click();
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
      await using screen = await render(
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>,
      );
      await screen.getByRole("button", { name: /Fix spacing/ }).click({ button: "right" });
      await menuItem("Hand off with a brief").click();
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
    await expect.element(menuItem("Delete (1)")).toBeVisible();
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

  it.each([
    "saved",
    "saved by clicking away",
    "rejected",
    "left empty",
    "left unchanged",
    "canceled",
  ] as const)(
    "renames an agent in its tile like a thread in its row when the new title is %s",
    async (scenario) => {
      using stack = new DisposableStack();
      const { agent, renameThread } = setup(stack);
      if (scenario === "rejected") {
        renameThread.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Offline"))));
      }
      using toast = vi.spyOn(toastManager, "add");
      await using screen = await render(
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>,
      );
      const agents = screen.getByRole("region", { name: "Agents" });
      const tile = agents.getByRole("button", { name: "Review", exact: true });
      await tile.click({ button: "right" });
      await menuItem("Rename…").click();
      const title = agents.getByRole("textbox", { name: "Thread title" });
      await expect.element(title).toHaveFocus();
      if (scenario === "left empty") await title.fill(" ");
      else if (scenario !== "left unchanged") await title.fill("Agent: Code Review ");
      if (scenario === "saved by clicking away") {
        await screen.getByRole("combobox", { name: "Search threads" }).click();
      } else {
        await userEvent.keyboard(scenario === "canceled" ? "{Escape}" : "{Enter}");
      }
      await expect.element(tile).toBeVisible();

      if (scenario.startsWith("saved") || scenario === "rejected") {
        expect(renameThread).toHaveBeenCalledExactlyOnceWith({
          environmentId: agent.environmentId,
          input: { threadId: agent.id, title: "Agent: Code Review" },
        });
      } else {
        expect(renameThread).not.toHaveBeenCalled();
      }
      const messages = toast.mock.calls.map(([{ type, title, description }]) => [
        type,
        title,
        description,
      ]);
      expect(messages).toEqual(
        scenario === "rejected"
          ? [["error", "Failed to rename thread", "Offline"]]
          : scenario === "left empty"
            ? [["warning", "Thread title cannot be empty", undefined]]
            : [],
      );
    },
  );

  it.each(["the agent is gone", "the connection lost access"] as const)(
    "ends a rename for good once %s",
    async (scenario) => {
      using stack = new DisposableStack();
      const { agent, worker, renameThread } = setup(stack);
      const routeReveal = { observedKey: null, pendingKey: null };
      const sidebar = () => (
        <SidebarProvider>
          <Sidebar routeReveal={routeReveal} />
        </SidebarProvider>
      );
      await using screen = await render(sidebar());
      const tile = screen.getByRole("button", { name: "Review", exact: true });
      const title = screen.getByRole("textbox", { name: "Thread title" });
      await tile.click({ button: "right" });
      await menuItem("Rename…").click();
      await title.fill("Agent: Code Review");

      const canRename = (yes: boolean) =>
        scenario === "the agent is gone"
          ? vi
              .mocked(entities.useQuietThreadShells)
              .mockReturnValue(yes ? [agent, worker] : [worker])
          : vi.mocked(session.useEnvironmentScope).mockReturnValue(yes);
      canRename(false);
      await screen.rerender(sidebar());
      await expect.element(title).not.toBeInTheDocument();
      canRename(true);
      await screen.rerender(sidebar());
      await expect.element(tile).toBeVisible();
      expect(renameThread).not.toHaveBeenCalled();
    },
  );

  it.each(["found by search", "on a read-only connection"] as const)(
    "turns off Rename… for an agent %s",
    async (scenario) => {
      using stack = new DisposableStack();
      setup(stack);
      await using screen = await render(
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>,
      );
      if (scenario === "found by search") {
        await screen.getByRole("combobox", { name: "Search threads" }).fill("Agent: Review");
        await screen.getByRole("option", { name: /Agent: Review/ }).click({ button: "right" });
      } else {
        vi.mocked(session.readEnvironmentScope).mockReturnValue(false);
        await screen
          .getByRole("button", { name: "Review", exact: true })
          .click({ button: "right" });
      }
      await expect.element(menuItem("Rename…")).toBeDisabled();
    },
  );

  it("says why Rename… does nothing once the connection loses access", async () => {
    using stack = new DisposableStack();
    setup(stack);
    using toast = vi.spyOn(toastManager, "add");
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const tile = screen.getByRole("button", { name: "Review", exact: true });
    await tile.click({ button: "right" });
    await expect.element(menuItem("Rename…")).toBeEnabled();
    vi.mocked(session.readEnvironmentScope).mockReturnValue(false);
    await menuItem("Rename…").click();
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: "error", title: "Thread action unavailable" }),
      ),
    );
    await expect.element(tile).toBeVisible();
  });

  it("opens Edit agent from an agent's menu only", async () => {
    using stack = new DisposableStack();
    setup(stack);
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const rename = menuItem("Rename…");
    const editAgent = menuItem("Edit agent…");
    await screen.getByRole("button", { name: /Fix spacing/ }).click({ button: "right" });
    await expect.element(rename).toBeVisible();
    await expect.element(editAgent).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Review", exact: true }).click({ button: "right" });
    await expect.element(editAgent).toBeVisible();
    expect(rename.element().nextElementSibling).toBe(editAgent.element());
    await editAgent.click();
    await expect.element(page.getByRole("dialog", { name: "Edit agent" })).toBeVisible();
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
