import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import * as entities from "~/state/entities";
import * as environments from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import * as commands from "~/state/use-orchestration-command";
import type { Project } from "~/types";
import { render } from "../../../../../test/render";
import { CreatePersistentAgent } from "./CreatePersistentAgent";

/* oxlint-disable t3code/no-mock-soup-in-tests -- the dialog reads server state that has no test provider */
vi.mock("~/state/entities", { spy: true });
vi.mock("~/state/environments", { spy: true });
vi.mock("~/state/use-orchestration-command", { spy: true });
// The test brings its own roles, because the real ones are placeholders that will change.
vi.mock("./agentRoles", async () => {
  const { DEFAULT_AGENT_SCHEDULE } = await import("../schedule/agentSchedule");
  return {
    AGENT_ROLES: [
      {
        name: "Watcher",
        job: "Watch the build.",
        schedule: { ...DEFAULT_AGENT_SCHEDULE, from: "08:00" },
      },
      { name: "Helper", job: "Help with the docs.", schedule: null },
    ],
  };
});
/* oxlint-enable t3code/no-mock-soup-in-tests */

const createdAt = "2026-01-01T00:00:00.000Z";
const home: Project = {
  id: ProjectId.make("agent-project"),
  environmentId: EnvironmentId.make("local"),
  title: "agent-project",
  workspaceRoot: "/projects/agent-project",
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt,
  updatedAt: createdAt,
  scripts: [],
};
const instanceId = ProviderInstanceId.make("codex");
const codex = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  status: "ready",
  auth: { status: "authenticated" },
  version: null,
  checkedAt: createdAt,
  models: [
    { slug: "default-model", name: "Default model", isCustom: false, capabilities: {} },
    // Codex's own default, unlike the one chosen for the machine.
    {
      slug: "review-model",
      name: "Review model",
      isCustom: false,
      isDefault: true,
      capabilities: {},
    },
  ],
  slashCommands: [],
  skills: [],
} as const;
const claude = {
  ...codex,
  instanceId: ProviderInstanceId.make("claudeAgent"),
  driver: ProviderDriverKind.make("claudeAgent"),
  models: [{ slug: "claude-opus-5-6", name: "Opus 5.6", isCustom: false, capabilities: {} }],
};
const schedules = { scheduledTaskThreadModes: true, scheduledTaskGateScripts: true };
const isScheduledTask = Schema.is(ScheduledTaskUpsertInput);

const laptop = { capabilities: schedules, platform: { os: "darwin" } };

/** Opens the dialog on the laptop with a name and job filled in. `desktop` adds a second machine. */
async function openDialog({
  desktop,
  providers = [codex],
}: { desktop?: object; providers?: ReadonlyArray<typeof codex | typeof claude> } = {}) {
  const machines = [{ id: home.environmentId, label: "Laptop", environment: laptop as object }];
  if (desktop) {
    machines.push({
      id: EnvironmentId.make("desktop"),
      label: "Desktop",
      environment: desktop,
    });
  }
  await using stack = new AsyncDisposableStack();
  await page.viewport(920, 800);
  stack.use(
    vi.spyOn(entities, "useServerConfigs").mockReturnValue(
      new Map(
        machines.map(({ id, environment }) => [
          id,
          {
            environment,
            scratchWorkspaceRoot: "/scratch",
            settings: {
              ...DEFAULT_SERVER_SETTINGS,
              defaultModelSelection: { instanceId, model: "default-model" },
            },
          } as EnvironmentServerConfig,
        ]),
      ),
    ),
  );
  stack.use(
    vi
      .spyOn(environments, "useEnvironmentProvidersIgnoringCheckedAt")
      .mockReturnValue(new Map(machines.map(({ id }) => [id, providers]))),
  );
  const succeeds = () => vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const scratch = vi.fn().mockResolvedValue(AsyncResult.success({ id: ProjectId.make("scratch") }));
  const launched = { projection: { thread: { worktreePath: "/scratch/review" } } };
  const start = vi.fn().mockResolvedValue(AsyncResult.success(launched));
  const pin = succeeds();
  const keepOpen = succeeds();
  const saveSchedule = vi
    .fn()
    .mockImplementation(async ({ input }) =>
      AsyncResult.success({ task: { id: "schedule", ...input } }),
    );
  const enableSchedule = vi
    .fn()
    .mockImplementation(async ({ input }) =>
      AsyncResult.success({ task: { ...saveSchedule.mock.lastCall![0].input, ...input } }),
    );
  const created = vi.fn<(ref: ScopedThreadRef) => void>();
  const mocks = new Map<unknown, typeof start>([
    [projectEnvironment.openScratch, scratch],
    [threadEnvironment.startTurn, start],
    [threadEnvironment.pin, pin],
    [threadEnvironment.setAutoSettle, keepOpen],
    [serverEnvironment.upsertScheduledTask, saveSchedule],
    [serverEnvironment.setScheduledTaskEnabled, enableSchedule],
  ]);
  stack.use(
    vi
      .spyOn(commands, "useOrchestrationCommand")
      .mockImplementation((command) => mocks.get(command)!),
  );
  const screen = stack.use(
    await render(
      <CreatePersistentAgent
        machines={machines}
        projects={[home]}
        preferredMachine={home.environmentId}
        onCreated={created}
      />,
    ),
  );
  await screen.getByRole("button", { name: "Add agent" }).click();
  // The title changes when setup fails after the agent's thread was created.
  const dialog = page.getByRole("dialog", { name: /^(Add agent|Finish agent setup)$/ });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Review");
  await dialog.getByRole("textbox", { name: "Job" }).fill("Review the latest changes.");
  const opened = stack.move();
  return {
    dialog,
    scratch,
    start,
    pin,
    keepOpen,
    saveSchedule,
    enableSchedule,
    created,
    [Symbol.asyncDispose]: () => opened.disposeAsync(),
  };
}

it.each(["scratch", "project"] as const)("creates an agent in %s", async (workspace) => {
  await using form = await openDialog();
  const { dialog, scratch, start, pin, keepOpen, saveSchedule, created } = form;
  using stack = new DisposableStack();
  if (workspace === "project") {
    await dialog.getByText("Demogorgon", { exact: true }).click();
    await dialog.getByRole("combobox", { name: "Default workspace" }).click();
    await page.getByRole("option", { name: home.title }).click();
    await dialog.getByRole("button", { name: "Model", exact: true }).click();
    await page.getByText(/Review model/).click();
  } else {
    pin.mockResolvedValueOnce({ _tag: "Failure" });
  }
  await dialog.getByRole("button", { name: "Add agent" }).click();
  if (workspace === "scratch") {
    await dialog.getByRole("button", { name: "Retry setup" }).click();
    expect(scratch).toHaveBeenCalledOnce();
    expect(pin).toHaveBeenCalledTimes(2);
    expect(pin.mock.calls[0]).toEqual(pin.mock.calls[1]);
  } else {
    expect(scratch).not.toHaveBeenCalled();
  }
  await expect.element(dialog).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Add agent" }).click();
  await expect.element(dialog).toBeVisible();
  expect(start).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      environmentId: home.environmentId,
      input: expect.objectContaining({
        bootstrap: {
          createThread: expect.objectContaining({
            projectId: workspace === "scratch" ? "scratch" : home.id,
            title: "Agent: Review",
            modelSelection: {
              instanceId,
              model: workspace === "scratch" ? "default-model" : "review-model",
            },
          }),
        },
      }),
    }),
  );
  expect(saveSchedule).not.toHaveBeenCalled();
  expect(created).toHaveBeenCalledOnce();
  const ref = created.mock.calls[0]![0];
  expect(keepOpen).toHaveBeenCalledExactlyOnceWith({
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, enabled: false },
  });
  const avatarKey = `t3code:persistent-agent-avatar:${scopedThreadKey(ref)}`;
  stack.defer(() => localStorage.removeItem(avatarKey));
  if (workspace === "project") {
    expect(localStorage.getItem(avatarKey)).toBe(JSON.stringify("demogorgon"));
  }
});

it("starts with Opus 5.6 at medium effort if a Claude account can run it", async () => {
  await using form = await openDialog({ providers: [codex, claude] });
  const { dialog, start } = form;
  await dialog.getByRole("button", { name: "Add agent" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(start.mock.calls[0]![0].input.bootstrap.createThread.modelSelection).toEqual({
    instanceId: "claudeAgent",
    model: "claude-opus-5-6",
    options: [{ id: "effort", value: "medium" }],
  });
});

it("can finish the schedule after the dialog was closed and the thread was moved", async () => {
  await using form = await openDialog();
  const { dialog, start, saveSchedule, enableSchedule, created } = form;
  const detached = AsyncResult.success({ task: { threadId: null, enabled: false } });
  saveSchedule.mockResolvedValueOnce({ _tag: "Failure" }).mockResolvedValueOnce(detached);
  enableSchedule.mockResolvedValueOnce({ _tag: "Failure" });
  await dialog.getByRole("switch", { name: "Schedule" }).click();
  await dialog.getByRole("button", { name: "Add agent" }).click();
  await expect.element(dialog.getByRole("alert")).toMatchTextContent("its schedule isn’t");
  await expect.element(dialog.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  const moved = { projectId: home.id, worktreePath: null } as EnvironmentThreadShell;
  using _ = vi.spyOn(entities, "readThreadShell").mockReturnValue(moved);
  await page.getByRole("button", { name: "Finish agent setup" }).click();
  await expect.element(dialog).toHaveAccessibleName("Finish agent setup");
  await expect.element(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Review");
  const retry = dialog.getByRole("button", { name: "Retry setup" });
  await expect.element(retry).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(saveSchedule).toHaveBeenCalledTimes(2));
  await retry.click();
  await vi.waitFor(() => expect(enableSchedule).toHaveBeenCalledOnce());
  await retry.click();
  await expect.element(dialog).not.toBeInTheDocument();

  expect(start).toHaveBeenCalledOnce();
  const { threadId } = created.mock.calls[0]![0];
  const [first, ...retries] = saveSchedule.mock.calls.map(([save]) => save);
  expect(first).toEqual({
    environmentId: home.environmentId,
    input: expect.objectContaining({
      enabled: true,
      projectId: "scratch",
      threadId,
      threadMode: "fresh_session",
      schedule: { type: "interval", everyMs: 1_800_000 },
      gateScript: expect.stringContaining("0900"),
      prompt: expect.stringContaining("/scratch/review/NOTES.md"),
    }),
  });
  // The same command ID keeps T3 Code from adding a second schedule.
  const paused = { ...first, input: { ...first.input, projectId: home.id, enabled: false } };
  expect(retries).toEqual([paused, paused, paused]);
  expect(isScheduledTask(paused.input)).toBe(true);
  expect(enableSchedule).toHaveBeenCalledTimes(2);
  expect(enableSchedule).toHaveBeenLastCalledWith({
    environmentId: home.environmentId,
    input: { id: "schedule", enabled: true },
  });
});

it("starts with a blank form after leaving an unfinished agent as it is", async () => {
  await using form = await openDialog();
  const { dialog, keepOpen } = form;
  keepOpen.mockResolvedValue({ _tag: "Failure" });
  await dialog.getByRole("button", { name: "Add agent" }).click();
  await dialog.getByRole("button", { name: "Leave as is" }).click();
  await page.getByRole("button", { name: "Add agent" }).click();
  await expect.element(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("");
});

it("keeps what was typed when switching between roles", async () => {
  await using form = await openDialog();
  const { dialog, start, saveSchedule } = form;
  const name = dialog.getByRole("textbox", { name: "Name" });
  const schedule = dialog.getByRole("switch", { name: "Schedule" });
  const choose = async (role: string) => {
    await dialog.getByRole("combobox", { name: "Start from a role" }).click();
    await page.getByRole("option", { name: role }).click();
  };
  await choose("Watcher");
  await expect.element(schedule).toBeChecked();
  // Turning it off and on again brings back the role's own hours.
  await schedule.click();
  await schedule.click();
  await name.fill("Night watcher");
  await choose("Helper");
  await expect.element(name).toHaveValue("Helper");
  await expect.element(schedule).not.toBeChecked();
  await choose("No role");
  await expect.element(name).toHaveValue("Review");
  await choose("Watcher");
  await dialog.getByRole("button", { name: "Add agent" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  const { bootstrap, message } = start.mock.calls[0]![0].input;
  expect(bootstrap.createThread.title).toBe("Agent: Night watcher");
  expect(message.text).toContain("Watch the build.");
  expect(saveSchedule.mock.calls[0]![0].input.gateScript).toContain("from=0800");
});

it("sends the chosen days and time once the schedule can work", async () => {
  await using form = await openDialog();
  const { dialog, saveSchedule } = form;
  const submit = dialog.getByRole("button", { name: "Add agent" });
  await dialog.getByRole("switch", { name: "Schedule" }).click();
  await expect.element(dialog.getByLabelText("Until")).toBeInViewport();
  await dialog.getByLabelText("Until").fill("08:00");
  await expect.element(submit).toBeDisabled();
  await dialog.getByRole("combobox", { name: "How often" }).click();
  await page.getByRole("option", { name: "Once a day" }).click();
  await dialog.getByLabelText("At", { exact: true }).fill("08:30");
  await dialog.getByRole("button", { name: "Sun" }).click();
  await dialog.getByRole("button", { name: "Fri" }).click();
  await submit.click();
  await expect.element(dialog).not.toBeInTheDocument();
  const { input } = saveSchedule.mock.calls[0]![0];
  expect(input.schedule).toEqual({
    type: "fixed_time",
    timeOfDay: "08:30",
    weekdays: [1, 2, 3, 4, 0],
  });
  expect(input.gateScript).toBeNull();
});

const pickDesktop = ["Machine", "Desktop"] as const;
const pickWatcher = ["Start from a role", "Watcher"] as const;

it.each([
  { machine: "an older server", capabilities: {}, os: "darwin", picks: [pickDesktop, pickWatcher] },
  { machine: "Windows", capabilities: schedules, os: "windows", picks: [pickWatcher, pickDesktop] },
])("asks to turn off a schedule that $machine can't run", async ({ capabilities, os, picks }) => {
  await using form = await openDialog({ desktop: { capabilities, platform: { os } } });
  const { dialog } = form;
  const schedule = dialog.getByRole("switch", { name: "Schedule" });
  const submit = dialog.getByRole("button", { name: "Add agent" });
  for (const [field, option] of picks) {
    await dialog.getByRole("combobox", { name: field }).click();
    await page.getByRole("option", { name: option }).click();
  }
  await expect.element(dialog.getByText(/can’t run schedules/)).toBeInViewport({ ratio: 1 });
  await expect.element(submit).toBeDisabled();
  await schedule.click();
  await expect.element(schedule).toBeDisabled();
  await expect.element(submit).toBeEnabled();
});
