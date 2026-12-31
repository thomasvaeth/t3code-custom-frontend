import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  EMPTY_SHELL_STATE,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  OrchestrationV2ThreadFamily,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import Sidebar from "~/components/Sidebar";
import { SidebarProvider } from "~/components/ui/sidebar";
import { useComposerDraftStore } from "~/composerDraftStore";
import { environmentCatalog } from "~/connection/catalog";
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
import { threadFamilies } from "~/state/threads";
import { makeThreadFixture } from "~/test-fixtures";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import type { Project } from "~/types";
import { useUiStateStore } from "~/uiStateStore";
import { act, render } from "../../../../test/render";
import { useOpenLists } from "./openLists";

// These tests render T3 Code's real sidebar with the patches applied. It reads app-wide state that
// has no test provider, so they mock modules the way T3 Code's own Sidebar.browser.test.tsx does.
/* oxlint-disable t3code/no-mock-soup-in-tests -- T3 Code's sidebar has no other way to receive test state */
vi.mock("~/hooks/useThreadRouteTarget", { spy: true });
vi.mock("~/state/entities", { spy: true });
vi.mock("~/state/environments", { spy: true });
vi.mock("~/state/session", { spy: true });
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
        parentThreadId: typeof starter === "number" ? subagentId(starter) : ThreadId.make(starter),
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
    listThreads: (threads: ReadonlyArray<EnvironmentThreadShell>) => registry.set(listed, threads),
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

/** A side chat with an answer that came in after the user last looked at it. */
const UNREAD = {
  latestRunId: RunId.make("answer"),
  lastVisitedAt: DateTime.makeUnsafe("2025-12-31T00:00:00.000Z"),
} as const;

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
  await expect.poll(() => list.getByRole("button", { name: /, Done$/ }).elements()).toHaveLength(5);

  await list.getByRole("button", { name: "Show 2 more" }).click();
  await expect.poll(() => list.getByRole("button", { name: /, Done$/ }).elements()).toHaveLength(7);
  await list.getByRole("button", { name: "Show less" }).click();
  await expect.poll(() => list.getByRole("button", { name: /, Done$/ }).elements()).toHaveLength(5);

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
    sideChats: [
      { status: "running" },
      {},
      { ...UNREAD, status: "failed" },
      UNREAD,
      // The user has seen this failure.
      { ...UNREAD, status: "failed", lastVisitedAt: DateTime.makeUnsafe("2026-01-02T00:00:00Z") },
      {},
    ],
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
    "Question 2, Side chat · Failed",
    "Question 3, Side chat · Done · Unread",
    "Question 1, Side chat · Done",
    "Question 4, Side chat · Failed",
    "Question 5, Side chat · Done",
  ];
  const subagentRows = [0, 1, 2, 3, 4, 5].map((index) => `Task ${index}, Done`);
  expect(names()).toEqual([
    ...sideChatRows.slice(0, 5),
    ...subagentRows.slice(0, 5),
    "Show 3 more",
  ]);

  await list.getByRole("button", { name: "Show 3 more" }).click();
  await expect.poll(names).toEqual([...sideChatRows, ...subagentRows, "Show less"]);
  // A side chat that has nothing to say only has the icon of one.
  const icons = (name: string) =>
    list.getByRole("button", { name }).element().querySelectorAll("svg").length;
  expect(sideChatRows.map(icons)).toEqual([2, 1, 2, 2, 1, 1, 1]);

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

it("shows a thread under Working while its side chats work or wait, then that they are done", async () => {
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

  await act(() => listSideChats(UNREAD, UNREAD));
  await expect.element(row).toHaveAccessibleName(/^Thread 0, 2 side chats done,/);
  // T3 Code keeps a thread under Working for 2 seconds.
  await expect
    .poll(() => row.element().closest("li")!.dataset.sidebarSection, { timeout: 5000 })
    .toBe("active");
  await act(() => listSideChats({}, UNREAD));
  await expect.element(row).toHaveAccessibleName(/^Thread 0, Side chat done,/);
  await act(() => listSideChats({}, {}));
  await expect.element(row).not.toHaveAccessibleName(/side chat/i);
});

it("shows the unread answer of a snoozed side chat when the snooze ends", async () => {
  using stack = new DisposableStack();
  const snoozedUntil = DateTime.makeUnsafe("2026-01-02T00:00:00.000Z");
  using now = vi.spyOn(Date, "now").mockReturnValue(snoozedUntil.epochMilliseconds - 1);
  const { parent, sideChats, listThreads, sidebar } = setup(stack, 0, {
    sideChats: [
      { ...UNREAD, snoozedAt: DateTime.makeUnsafe("2026-01-01T12:00:00Z"), snoozedUntil },
    ],
  });
  listThreads([parent, presentThreadShell(parent.environmentId, sideChats[0]!)]);
  await using screen = await render(sidebar);
  const row = screen.getByRole("button", { name: /^Thread 0/ });
  await expect.element(row).not.toHaveAccessibleName(/side chat/i);

  now.mockReturnValue(snoozedUntil.epochMilliseconds);
  await expect.element(row).toHaveAccessibleName(/^Thread 0, Side chat done,/);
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
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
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
