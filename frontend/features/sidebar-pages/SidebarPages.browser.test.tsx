import { RegistryContext } from "@effect/atom-react";
import {
  BearerConnectionCredential,
  BearerConnectionProfile,
  BearerConnectionRegistration,
  BearerConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { WorkflowCounts, WorkflowRunsSnapshot } from "@t3tools/contracts/workflow";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
// The app loads this on demand. Loading it here keeps that out of the test's time limit.
import "~/components/ChatView";
import { SidebarProvider } from "~/components/ui/sidebar";
import { environmentCatalog } from "~/connection/catalog";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentPresentations } from "~/state/presentation";
import { allEnvironmentShellsBootstrappedAtom } from "~/state/shell";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { render } from "../../../../test/render";
import { SidebarPages } from "./SidebarPages";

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

const workflows = page.getByRole("button", { name: /^Workflows/ });
const scheduledTasks = page.getByRole("button", { name: "Scheduled tasks" });
const sidebarToggle = page.getByRole("button", { name: "Toggle main sidebar" });
const laptop = EnvironmentId.make("laptop");

async function connectLaptop(stack: AsyncDisposableStack) {
  const connectionId = "bearer:laptop";
  stack.defer(async () => {
    await runAtomCommand(appAtomRegistry, environmentCatalog.remove, laptop);
  });
  await runAtomCommand(
    appAtomRegistry,
    environmentCatalog.register,
    new BearerConnectionRegistration({
      target: new BearerConnectionTarget({ environmentId: laptop, label: "Laptop", connectionId }),
      profile: new BearerConnectionProfile({
        connectionId,
        environmentId: laptop,
        label: "Laptop",
        httpBaseUrl: "http://laptop.test",
        wsBaseUrl: "ws://laptop.test",
      }),
      credential: new BearerConnectionCredential({ token: "token" }),
    }),
  );
}

it("counts what needs you on every machine and opens a machine that has something", async () => {
  await using stack = new AsyncDisposableStack();
  await page.viewport(1400, 900);
  const sendNeedsYou = new Map<EnvironmentId, (needsYou: number) => void>();
  stack.use(installFakeEnvironment([], { settings: { workflowsEnabled: true } }));
  stack.use(
    answerRpc(WS_METHODS.workflowsCounts, (_input, environmentId) =>
      Stream.callback<WorkflowCounts>((queue) =>
        Effect.sync(() => {
          const send = (needsYou: number) =>
            void Queue.offerUnsafe(queue, { needsYou, active: 5, total: 9 });
          sendNeedsYou.set(environmentId, send);
          send(1);
        }),
      ),
    ),
  );
  const { router } = stack.use(await openApp("/"));
  await expect.element(workflows).toHaveAccessibleName("Workflows 1 needs you");
  await connectLaptop(stack);
  await expect.element(workflows).toHaveAccessibleName("Workflows 2 need you");

  sendNeedsYou.get(ENVIRONMENT_ID)!(0);
  await expect.element(workflows).toHaveAccessibleName("Workflows 1 needs you");
  await workflows.click();
  expect(router.latestLocation.href).toBe("/workflows?env=laptop");

  sendNeedsYou.get(laptop)!(0);
  await expect.element(workflows).toHaveAccessibleName("Workflows");
});

it("leaves the sidebar open on Workflows, with one column while there is no room for two", async () => {
  using stack = new DisposableStack();
  stack.defer(() => localStorage.removeItem("chat_thread_sidebar_open"));
  stack.use(installFakeEnvironment([], { settings: { workflowsEnabled: true } }));
  const snapshot: WorkflowRunsSnapshot = {
    workflows: [{ name: "triage", version: 1, triggers: [] }],
    runs: [],
    questions: [
      {
        runId: "run",
        name: "next-step",
        request: { title: "What now?", choices: ["Fix it", "Wait", "Ask", "Close it"] },
        askedAt: "2026-01-01T00:00:00.000Z",
        thread: null,
      },
    ],
  };
  stack.use(
    answerRpc(WS_METHODS.workflowsSubscribe, () =>
      Stream.concat(Stream.succeed(snapshot), Stream.never),
    ),
  );
  await page.viewport(768, 400);
  await using _app = await openApp("/workflows?view=queue");
  const list = page.getByRole("region", { name: "Questions waiting on you" });
  const question = page.getByRole("region", { name: "The picked question" });
  const row = list.getByRole("option");
  await expect.element(row).toBeVisible();
  await expect.element(sidebarToggle).toHaveAttribute("aria-pressed", "true");
  await expect.element(question).not.toBeInTheDocument();
  expect(list.element().getBoundingClientRect().right).toBe(window.innerWidth);

  await row.click();
  await expect.element(list).not.toBeInTheDocument();
  await expect
    .element(question.getByRole("button", { name: /Close it/ }))
    .toBeInViewport({ ratio: 1 });

  await sidebarToggle.click();
  await expect.element(list).toBeVisible();
  await expect.element(question).toBeVisible();
});

const off = { entry: { enabled: true }, serverConfig: { settings: { workflowsEnabled: false } } };
const on = { entry: { enabled: true }, serverConfig: { settings: { workflowsEnabled: true } } };
const unknown = { entry: { enabled: true }, serverConfig: null };
const disabled = { ...on, entry: { enabled: false } };

it.each([
  { state: "machines are still loading", loaded: false, machines: [off], shown: true },
  { state: "one machine is still unknown", loaded: true, machines: [off, unknown], shown: true },
  { state: "one machine has it on", loaded: true, machines: [off, on], shown: true },
  { state: "no machine in use has it on", loaded: true, machines: [off, disabled], shown: false },
])("shows Workflows: $shown, when $state", async ({ loaded, machines, shown }) => {
  using stack = new DisposableStack();
  await page.viewport(1400, 900);
  const presentations = new Map(
    machines.map((machine, index) => [EnvironmentId.make(`machine-${index}`), machine]),
  );
  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(allEnvironmentShellsBootstrappedAtom, loaded, { skipInitialRun: true }),
      Atom.initialValue(environmentPresentations.presentationsAtom, presentations as never, {
        skipInitialRun: true,
      }),
    ],
  });
  stack.defer(() => registry.dispose());
  await using _screen = await render(
    <RegistryContext value={registry}>
      <SidebarProvider>
        <SidebarPages />
      </SidebarProvider>
    </RegistryContext>,
  );
  await expect.element(scheduledTasks).toBeVisible();
  expect(workflows.elements()).toHaveLength(shown ? 1 : 0);
});

it("hides the rows while you search", async () => {
  using _environment = installFakeEnvironment([]);
  await page.viewport(1400, 900);
  await using _app = await openApp("/");
  const search = page.getByRole("combobox", { name: "Search threads" });
  await expect.element(scheduledTasks).toBeVisible();
  await userEvent.fill(search, "spacing");
  await expect.element(scheduledTasks).not.toBeInTheDocument();
  await userEvent.clear(search);
  await expect.element(scheduledTasks).toBeVisible();
});

it("closes the sidebar on a phone and opens Scheduled tasks", async () => {
  using _environment = installFakeEnvironment([]);
  await page.viewport(390, 844);
  await using app = await openApp("/");
  await sidebarToggle.click();
  await scheduledTasks.click();
  expect(app.router.latestLocation.pathname).toBe("/settings/scheduled-tasks");
  await expect.element(page.getByRole("dialog", { name: "Threads" })).not.toBeInTheDocument();
});
