import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EventId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Command,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { ScheduledTaskError } from "@t3tools/contracts/scheduledTask";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { useClosedViewStore } from "~/closedViewStore";
import { useComposerDraftStore } from "~/composerDraftStore";
// The app loads this on demand. Loading it here keeps that out of the test's time limit.
import "~/components/ChatView";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentThreadDetails } from "~/state/threads";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  pushThreadEvent,
  rejectPendingCommand,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { act } from "../../../../test/render";

/* oxlint-disable t3code/no-mock-soup-in-tests -- the socket is the only fake layer, as in T3 Code's own app tests */
vi.mock(
  "../../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);
/* oxlint-enable t3code/no-mock-soup-in-tests */

const pane = page.getByTestId("side-thread-pane");
const headerButton = pane.getByRole("button", { name: "Move to Threads" });
const menuItem = page.getByRole("menuitem", { name: "Move to Threads" });

const AT = "2026-10-05T00:00:00.000Z";
const pullRequest = {
  host: "github.com",
  repository: "acme/app",
  url: "https://github.com/acme/app/pull/7",
  source: "agent",
  linkedAt: AT,
  snapshot: null,
  stack: null,
} as const;
const watch = {
  startedAt: AT,
  headSha: null,
  failedChecks: [],
  passed: false,
  passedChecks: [],
  remarksThrough: AT,
  remarkIds: [],
  conflicting: false,
  wakes: 0,
  until: "merged",
} as const;

/** One task for each of these side chats. The app keeps this list from one test to the next. */
const scheduledTasks = ["moved-from-header", "moved-from-menu", "stuck-task"].map((name) => ({
  id: name,
  title: "Morning check",
  threadId: `${name}-side-chat`,
}));

/** Opens the app on a thread with a side chat next to it, and types a message there. */
async function openSideChat(
  stack: AsyncDisposableStack,
  name: string,
  {
    turns = 2,
    holdCommand = () => false,
  }: {
    readonly turns?: number;
    readonly holdCommand?: (command: OrchestrationV2Command) => boolean;
  } = {},
) {
  await page.viewport(1400, 900);
  const parent = threadWithHistory(name, 1);
  const sideChat = {
    ...threadWithHistory(`${name}-side-chat`, turns),
    sideChatOf: parent.id,
    pullRequests: [
      { ...pullRequest, number: 7 },
      { ...pullRequest, number: 8, watch },
    ],
  };
  const parentRef = scopeThreadRef(ENVIRONMENT_ID, parent.id);
  stack.use(installFakeEnvironment([parent, sideChat], { acceptCommands: true, holdCommand }));
  stack.use(
    answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
      Stream.succeed({ tasks: scheduledTasks }).pipe(Stream.concat(Stream.never)),
    ),
  );
  const savedTasks: unknown[] = [];
  stack.use(
    answerRpc(WS_METHODS.scheduledTasksUpsert, (task) => {
      savedTasks.push(task);
      return Effect.succeed({ task });
    }),
  );
  const { router } = stack.use(await openApp(`/${ENVIRONMENT_ID}/${parent.id}`));
  act(() => useRightPanelStore.getState().openThread(parentRef, sideChat.id));
  await userEvent.click(pane.getByTestId("composer-editor"));
  await cdp().send("Input.insertText", { text: "Not sent yet" });
  return {
    parent,
    sideChat,
    savedTasks,
    path: () => router.latestLocation.pathname,
    goBack: () => act(() => router.history.back()),
    openTab: () =>
      selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, parentRef),
    openMenu: async () => {
      await page.getByRole("button", { name: "1 side chat", exact: true }).click();
      await page
        .getByRole("list", { name: `Subagents and side chats of ${parent.title}` })
        .getByRole("button", { name: new RegExp(`^${sideChat.title}, Side chat`) })
        .click({ button: "right" });
    },
  };
}

const MOVE_COMMANDS = ["thread.fork", "thread.delete", "thread.pull-request.watch"];
const moveCommands = () => dispatchedCommands().filter(({ type }) => MOVE_COMMANDS.includes(type));
const newThreadId = () => {
  const fork = moveCommands()[0];
  if (fork?.type !== "thread.fork") throw new Error("The first command wasn't the fork");
  return fork.targetThreadId;
};

it.each(["header", "menu"] as const)("moves a side chat from its %s", async (place) => {
  await using stack = new AsyncDisposableStack();
  const { sideChat, savedTasks, path, openTab, openMenu } = await openSideChat(
    stack,
    `moved-from-${place}`,
  );
  if (place === "menu") {
    await openMenu();
    await menuItem.click();
  } else {
    await expect.element(headerButton).toBeEnabled();
    const button = headerButton.element() as HTMLButtonElement;
    // A double-click must not make a second thread.
    button.click();
    button.click();
  }

  await expect.poll(moveCommands).toEqual([
    expect.objectContaining({
      type: "thread.fork",
      sourceThreadId: sideChat.id,
      sourcePoint: { type: "run", runId: sideChat.runs.at(-1)!.id },
      title: sideChat.title,
    }),
    expect.objectContaining({
      type: "thread.pull-request.watch",
      number: 8,
      watching: true,
      until: "merged",
    }),
    expect.objectContaining({ type: "thread.delete", threadId: sideChat.id }),
  ]);
  expect(moveCommands()[1]).toMatchObject({ threadId: newThreadId() });
  const task = scheduledTasks.find(({ threadId }) => threadId === sideChat.id);
  expect(savedTasks).toEqual([{ ...task, threadId: newThreadId(), requireExisting: true }]);
  await expect.poll(path).toBe(`/${ENVIRONMENT_ID}/${newThreadId()}`);
  await expect.element(pane).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("textbox", { name: `Message ${sideChat.title}`, exact: true }))
    .toHaveTextContent("Not sent yet");
  // The tab is closed, and T3 Code has no closed tab that it could reopen.
  await expect.poll(openTab).toBeNull();
  expect(useClosedViewStore.getState().entries).toEqual([]);
});

it("says why a fork failed and lets you try again", async () => {
  await using stack = new AsyncDisposableStack();
  await openSideChat(stack, "failed-fork", { holdCommand: ({ type }) => type === "thread.fork" });
  await headerButton.click();
  await expect.poll(moveCommands).toHaveLength(1);
  await rejectPendingCommand("The disk is full.");
  await expect.element(page.getByText("Could not move the side chat")).toBeVisible();
  await expect.element(page.getByText("The disk is full.")).toBeVisible();
  await expect.element(pane.getByText("Not sent yet")).toBeVisible();
  await headerButton.click();
  await expect.poll(moveCommands).toHaveLength(2);
});

it.each([
  {
    reject: "thread.pull-request.watch",
    title: "Could not watch pull request #8 in the new thread",
  },
  { reject: "thread.delete", title: "Could not delete the side chat" },
] as const)("keeps both threads if $reject fails", async ({ reject, title }) => {
  await using stack = new AsyncDisposableStack();
  const { path, goBack } = await openSideChat(stack, reject, {
    holdCommand: ({ type }) => type === reject,
  });
  await headerButton.click();
  await expect.poll(() => moveCommands().at(-1)?.type).toBe(reject);
  const { length } = moveCommands();
  await rejectPendingCommand("The disk is full.");
  await expect.element(page.getByText(title)).toBeVisible();
  await expect.element(page.getByText("The disk is full.")).toBeVisible();
  await expect.element(page.getByText("Not sent yet")).toBeVisible();
  expect(path()).toBe(`/${ENVIRONMENT_ID}/${newThreadId()}`);
  // The next command is the fork of a second move, so the first one is over and deleted nothing.
  goBack();
  await headerButton.click();
  await expect.poll(() => moveCommands()[length]?.type).toBe("thread.fork");
});

it("keeps a side chat whose scheduled task can't move", async () => {
  await using stack = new AsyncDisposableStack();
  const { openTab } = await openSideChat(stack, "stuck-task");
  const error = new ScheduledTaskError({ message: "The disk is full." });
  stack.use(answerRpc(WS_METHODS.scheduledTasksUpsert, () => Effect.fail(error)));
  await headerButton.click();
  await expect
    .element(page.getByText('Could not move the scheduled task "Morning check"'))
    .toBeVisible();
  await expect.element(page.getByText("The disk is full.")).toBeVisible();
  expect(moveCommands().map(({ type }) => type)).toEqual(["thread.fork"]);
  expect(openTab()).not.toBeNull();
});

it("keeps a side chat with text that was typed during the move", async () => {
  await using stack = new AsyncDisposableStack();
  const sideChatRef = scopeThreadRef(ENVIRONMENT_ID, ThreadId.make("late-text-side-chat"));
  const { openTab } = await openSideChat(stack, "late-text", {
    // Starting the watch is the last step before the delete.
    holdCommand: ({ type }) => {
      if (type === "thread.pull-request.watch") {
        useComposerDraftStore.getState().setPrompt(sideChatRef, "One more thing");
      }
      return false;
    },
  });
  await headerButton.click();
  await expect.element(page.getByText("It has new activity.")).toBeVisible();
  expect(moveCommands().at(-1)?.type).toBe("thread.pull-request.watch");
  expect(openTab()).not.toBeNull();
});

it("keeps a side chat that starts working again during the move", async () => {
  await using stack = new AsyncDisposableStack();
  const { parent, sideChat, openTab } = await openSideChat(stack, "busy-again");
  const sent: OrchestrationV2Command["type"][] = [];
  stack.use(
    answerRpc(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, (command: OrchestrationV2Command) => {
      sent.push(command.type);
      if (command.type === "thread.fork") {
        const { runs } = threadWithHistory(sideChat.id, sideChat.runs.length + 1);
        const newThread = { ...threadWithHistory("busy-again-new", 0), id: command.targetThreadId };
        stack.use(installFakeEnvironment([parent, { ...sideChat, runs }, newThread]));
      }
      return Effect.succeed({ sequence: 1 });
    }),
  );
  await headerButton.click();
  await expect.element(page.getByText("It has new activity.")).toBeVisible();
  expect(sent.filter((type) => MOVE_COMMANDS.includes(type))).toEqual(["thread.fork"]);
  expect(openTab()).toMatchObject({ threadId: sideChat.id });
});

it("only opens a side chat without messages, and says why it can't move", async () => {
  await using stack = new AsyncDisposableStack();
  const { sideChat, path, openMenu } = await openSideChat(stack, "empty", { turns: 0 });
  await expect.element(headerButton).toHaveAttribute("aria-disabled", "true");
  await headerButton.hover();
  await expect.element(page.getByText("Available after the first message.")).toBeVisible();
  await openMenu();
  await expect.element(menuItem).toBeDisabled();
  // This menu replaces T3 Code's own, so its items have to work here too.
  await page.getByRole("menuitem", { name: "Open in main view" }).click();
  await expect.poll(path).toBe(`/${ENVIRONMENT_ID}/${sideChat.id}`);
});

it("says that a thread was a side chat, and leaves the lines of other forks alone", async () => {
  await using stack = new AsyncDisposableStack();
  const parent = threadWithHistory("line-parent", 1);
  const sideChat = { ...threadWithHistory("line-side-chat", 1), sideChatOf: parent.id };
  const history = threadWithHistory("line-moved", 1);
  const forkOf = ({ id, runs }: FakeThread) =>
    ({
      ...history.items[0]!,
      id: TurnItemId.make(`fork-of-${id}`),
      type: "fork",
      source: { type: "run", threadId: id, runId: runs[0]!.id },
      targetThreadId: history.id,
    }) as OrchestrationV2TurnItem;
  // The second line is what a fork of the moved thread adds.
  const items = [forkOf(sideChat), ...history.items, forkOf(threadWithHistory("line-deleted", 1))];
  const moved = { ...history, items };
  stack.use(installFakeEnvironment([parent, moved]));
  stack.use(await openApp(`/${ENVIRONMENT_ID}/${moved.id}`));
  const lines = () => [
    page.getByText("Moved from side chat").elements().length,
    page.getByRole("button", { name: "Open source conversation" }).elements().length,
  ];
  await expect.poll(lines).toEqual([0, 2]);

  const { thread } = appAtomRegistry.get(
    environmentThreadDetails.quietThreadAtom(scopeThreadRef(ENVIRONMENT_ID, moved.id)),
  )!.projection;
  pushThreadEvent({
    id: EventId.make("was-a-side-chat"),
    type: "thread.metadata-updated",
    threadId: moved.id,
    occurredAt: thread.createdAt,
    payload: {
      ...thread,
      updatedAt: thread.createdAt,
      lastVisitedAt: null,
      lineage: { ...thread.lineage, sideChatContextThreadId: parent.id },
    },
  });
  await expect.poll(lines).toEqual([1, 1]);
  // T3 Code can also fork a side chat, which stays then.
  stack.use(installFakeEnvironment([parent, sideChat, moved]));
  await expect.poll(lines).toEqual([0, 2]);
});
