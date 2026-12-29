import { RegistryContext } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { openCommandPalette } from "~/commandPaletteBus";
// The app loads this on demand. Loading it here keeps that out of the test's time limit.
import "~/components/ChatView";
import { ThreadWorkspaceDialogHost } from "~/components/chat/ThreadWorkspaceDialog";
import { defaultProjectIcon } from "~/components/settings/ProjectSettingsPanel.logic";
import { environmentProjects } from "~/state/projects";
import { threadWorkspaceDialogAtom } from "~/state/threadWorkspace";
import type { Project } from "~/types";
import { type FakeDriver, installFakeEnvironment } from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { render } from "../../../../test/render";
import { NoProjectIcon } from "./NoProjectIcon";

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

const laptop = EnvironmentId.make("laptop");
const noProject: Project = {
  id: ProjectId.make("no-project"),
  environmentId: EnvironmentId.make("server"),
  title: "No project",
  workspaceRoot: "/workspace/No project",
  isScratch: true,
  projectIcon: { kind: "emoji", emoji: "🧠" },
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
};

it.each([
  { place: "New thread picker", detail: { open: "new-thread-in" as const }, row: /^No project/ },
  { place: "command palette", detail: {}, row: /^New thread without a project/ },
])("shows the icon from project settings in the $place", async ({ detail, row }) => {
  using _environment = installFakeEnvironment([], {
    extraProjects: [noProject],
    scratchWorkspaceRoot: noProject.workspaceRoot,
  });
  await using _app = await openApp("/");
  openCommandPalette(detail);
  await expect.element(page.getByRole("option", { name: row }).getByText("🧠")).toBeVisible();
});

it("shows the icon from the thread's own machine when you move a thread", async () => {
  using stack = new DisposableStack();
  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(
        environmentProjects.projectsAtom,
        [
          noProject,
          { ...noProject, environmentId: laptop, projectIcon: { kind: "emoji", emoji: "🦊" } },
        ],
        { skipInitialRun: true },
      ),
      Atom.initialValue(threadWorkspaceDialogAtom, {
        id: 1,
        thread: scopeThreadRef(laptop, ThreadId.make("thread")),
        mode: "project",
      }),
    ],
  });
  stack.defer(() => registry.dispose());
  await using _screen = await render(
    <RegistryContext value={registry}>
      <ThreadWorkspaceDialogHost />
    </RegistryContext>,
  );
  await expect.element(page.getByRole("dialog").getByText("🦊")).toBeVisible();
});

it.each([
  { state: "only another machine has a No project", project: noProject },
  {
    state: "you haven't chosen one",
    project: { ...noProject, environmentId: laptop, ...defaultProjectIcon(noProject) },
  },
])("keeps T3 Code's icon while $state", async ({ project }) => {
  using stack = new DisposableStack();
  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(environmentProjects.projectsAtom, [project], { skipInitialRun: true }),
    ],
  });
  stack.defer(() => registry.dispose());
  await using screen = await render(
    <RegistryContext value={registry}>
      <NoProjectIcon environmentId={laptop} className="size-4" />
    </RegistryContext>,
  );
  // An icon drawn from the settings has its own color and size, inside a box with this class.
  expect(screen.container.querySelector(".lucide-message-square-dashed.size-4")).not.toBeNull();
});
