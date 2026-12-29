import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Command,
} from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { useClosedViewStore } from "~/closedViewStore";
// The app loads this on demand. Loading it here keeps that out of the test's time limit.
import "~/components/ChatView";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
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

/** Opens the app on a thread with a side chat next to it, and types a message there. */
async function openSideChat(
  stack: AsyncDisposableStack,
  name: string,
  {
    turns = 2,
    reject,
  }: { readonly turns?: number; readonly reject?: OrchestrationV2Command["type"] } = {},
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
  stack.use(
    installFakeEnvironment([parent, sideChat], {
      acceptCommands: true,
      holdCommand: ({ type }) => type === reject,
    }),
  );
  const { router } = stack.use(await openApp(`/${ENVIRONMENT_ID}/${parent.id}`));
  act(() => useRightPanelStore.getState().openThread(parentRef, sideChat.id));
  await userEvent.click(pane.getByTestId("composer-editor"));
  await cdp().send("Input.insertText", { text: "Not sent yet" });
  return {
    parent,
    sideChat,
    path: () => router.latestLocation.pathname,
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

const MOVE_COMMANDS = ["thread.fork", "thread.archive", "thread.pull-request.watch"];
const moveCommands = () => dispatchedCommands().filter(({ type }) => MOVE_COMMANDS.includes(type));
const newThreadId = () => {
  const fork = moveCommands()[0];
  if (fork?.type !== "thread.fork") throw new Error("The first command wasn't the fork");
  return fork.targetThreadId;
};

it.each(["header", "menu"] as const)("moves a side chat from its %s", async (place) => {
  await using stack = new AsyncDisposableStack();
  const { sideChat, path, openTab, openMenu } = await openSideChat(stack, `moved-from-${place}`);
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
    expect.objectContaining({ type: "thread.archive", threadId: sideChat.id }),
    expect.objectContaining({
      type: "thread.pull-request.watch",
      number: 8,
      watching: true,
      until: "merged",
    }),
  ]);
  expect(moveCommands().at(-1)).toMatchObject({ threadId: newThreadId() });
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
  await openSideChat(stack, "failed-fork", { reject: "thread.fork" });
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
  { reject: "thread.archive", title: "Could not archive the side chat", tabOpen: true },
  {
    reject: "thread.pull-request.watch",
    title: "Could not keep watching pull request #8",
    tabOpen: false,
  },
] as const)("opens the new thread even if $reject fails", async ({ reject, title, tabOpen }) => {
  await using stack = new AsyncDisposableStack();
  const { path, openTab } = await openSideChat(stack, reject, { reject });
  await headerButton.click();
  await expect.poll(() => moveCommands().at(-1)?.type).toBe(reject);
  await rejectPendingCommand("The disk is full.");
  await expect.element(page.getByText(title)).toBeVisible();
  await expect.element(page.getByText("The disk is full.")).toBeVisible();
  await expect.element(page.getByText("Not sent yet")).toBeVisible();
  expect(path()).toBe(`/${ENVIRONMENT_ID}/${newThreadId()}`);
  expect(openTab() !== null).toBe(tabOpen);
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
