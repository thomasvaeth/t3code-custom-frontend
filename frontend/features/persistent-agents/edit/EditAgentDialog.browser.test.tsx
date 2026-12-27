import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ScheduledTask, ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import * as entities from "~/state/entities";
import * as environments from "~/state/environments";
import * as query from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import * as commands from "~/state/use-orchestration-command";
import { makeThreadFixture } from "~/test-fixtures";
import type { Project } from "~/types";
import { render } from "../../../../../test/render";
import { EditAgentDialog } from "./EditAgentDialog";

/* oxlint-disable t3code/no-mock-soup-in-tests -- the dialog reads server state that has no test provider */
vi.mock("~/state/entities", { spy: true });
vi.mock("~/state/environments", { spy: true });
vi.mock("~/state/query", { spy: true });
vi.mock("~/state/use-orchestration-command", { spy: true });
/* oxlint-enable t3code/no-mock-soup-in-tests */

const agent = makeThreadFixture({
  id: ThreadId.make("agent-1"),
  environmentId: EnvironmentId.make("local"),
  projectId: ProjectId.make("current-project"),
  title: "Agent: Review",
  pinnedAt: "2026-01-01T00:00:00.000Z",
  worktreePath: "/folders/agent",
});
const avatarKey = `t3code:persistent-agent-avatar:${scopedThreadKey(scopeThreadRef(agent.environmentId, agent.id))}`;
const isSaveInput = Schema.is(ScheduledTaskUpsertInput);

/** A schedule that Add agent saved earlier and the user has since changed in T3 Code's settings. */
const task = {
  // Agents keep this ID, so changing how it's built would lose track of their schedules.
  id: "scheduled-task:persistent-agent-schedule-agent-1",
  title: "My title",
  prompt: "My prompt",
  enabled: true,
  schedule: { type: "interval", everyMs: 900_000 },
  gateScript:
    "days=135 from=1000 until=1200; set -- $(date '+%u %H%M'); case $1 in [$days]) [ $2 -ge $from ] && [ $2 -lt $until ];; *) false;; esac",
  projectId: "earlier-project",
  threadId: agent.id,
  threadMode: "fresh_session",
  sendMode: "queue",
  workspaceStrategy: { type: "root" },
  modelSelection: agent.modelSelection,
  runtimeMode: agent.runtimeMode,
  interactionMode: "default",
} as unknown as ScheduledTask;

async function openDialog(
  saved: ScheduledTask | null,
  { connected = true, isScratch = false }: { connected?: boolean; isScratch?: boolean } = {},
) {
  await using stack = new AsyncDisposableStack();
  await page.viewport(920, 800);
  localStorage.removeItem(avatarKey);
  stack.defer(() => localStorage.removeItem(avatarKey));
  const environment = {
    capabilities: { scheduledTaskThreadModes: true, scheduledTaskGateScripts: true },
    platform: { os: "darwin" },
  };
  stack
    .use(vi.spyOn(entities, "useServerConfigs"))
    .mockReturnValue(new Map([[agent.environmentId, { environment } as EnvironmentServerConfig]]));
  stack.use(vi.spyOn(entities, "readThreadShell")).mockReturnValue(agent);
  stack
    .use(vi.spyOn(entities, "readProject"))
    .mockReturnValue({ id: agent.projectId, isScratch } as unknown as Project);
  stack
    .use(vi.spyOn(environments, "useConnectedEnvironmentIds"))
    .mockReturnValue(connected ? [agent.environmentId] : []);
  const liveTasks = stack.use(vi.spyOn(query, "useEnvironmentQuery"));
  const setLiveTask = (live: ScheduledTask | null) =>
    liveTasks.mockReturnValue({ data: { tasks: live ? [live] : [] }, error: null } as never);
  setLiveTask(saved);
  const sendMessage = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const saveTask = vi
    .fn()
    .mockImplementation(async ({ input }) => AsyncResult.success({ task: input }));
  const setTaskEnabled = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const mocks = new Map<unknown, typeof saveTask>([
    [threadEnvironment.startTurn, sendMessage],
    [serverEnvironment.upsertScheduledTask, saveTask],
    [serverEnvironment.setScheduledTaskEnabled, setTaskEnabled],
  ]);
  stack
    .use(vi.spyOn(commands, "useOrchestrationCommand"))
    .mockImplementation((command) => mocks.get(command)!);
  const close = vi.fn();
  stack.use(await render(<EditAgentDialog thread={agent} close={close} />));
  const dialog = page.getByRole("dialog", { name: "Edit agent" });
  const opened = stack.move();
  return {
    dialog,
    schedule: dialog.getByRole("switch", { name: "Schedule" }),
    save: dialog.getByRole("button", { name: "Save" }),
    setLiveTask,
    sendMessage,
    saveTask,
    setTaskEnabled,
    close,
    [Symbol.asyncDispose]: () => opened.disposeAsync(),
  };
}

it("changes the times of a schedule and nothing else about it", async () => {
  await using form = await openDialog(task);
  const { dialog, save, saveTask, sendMessage, close } = form;
  await expect.element(dialog.getByLabelText("From")).toHaveValue("10:00");
  await dialog.getByLabelText("Until").fill("18:30");
  await save.click();
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  const { input } = saveTask.mock.lastCall![0];
  expect(isSaveInput(input)).toBe(true);
  expect(input).toMatchObject({
    id: task.id,
    requireExisting: true,
    title: "My title",
    prompt: "My prompt",
    schedule: task.schedule,
    gateScript: task.gateScript!.replace("1200", "1830"),
    // T3 Code detaches the schedule if this isn't the thread's current project.
    projectId: agent.projectId,
  });
  expect(sendMessage).not.toHaveBeenCalled();
});

it.each([
  { result: AsyncResult.success(undefined), message: /the schedule was paused/ },
  {
    result: AsyncResult.failure(Cause.fail(new Error("Offline"))),
    message: /may still be running/,
  },
])("pauses a schedule that lost its agent and says $message", async ({ result, message }) => {
  await using form = await openDialog(task);
  const { dialog, save, saveTask, setTaskEnabled, close } = form;
  saveTask.mockResolvedValueOnce(AsyncResult.success({ task: { ...task, threadId: null } }));
  setTaskEnabled.mockResolvedValueOnce(result);
  await dialog.getByLabelText("Until").fill("18:30");
  await save.click();
  await expect.element(dialog.getByText(message)).toBeVisible();
  expect(setTaskEnabled.mock.lastCall![0].input).toEqual({ id: task.id, enabled: false });
  expect(close).not.toHaveBeenCalled();
});

it("pauses a schedule and brings its times back when it's turned on again", async () => {
  {
    await using form = await openDialog(task);
    const { schedule, save, setTaskEnabled, close } = form;
    await schedule.click();
    await save.click();
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(setTaskEnabled.mock.lastCall![0].input).toEqual({ id: task.id, enabled: false });
  }
  await using form = await openDialog({ ...task, enabled: false });
  const { dialog, schedule, save, saveTask } = form;
  await expect.element(schedule).not.toBeChecked();
  await schedule.click();
  await expect.element(dialog.getByLabelText("From")).toHaveValue("10:00");
  await save.click();
  await vi.waitFor(() => expect(saveTask).toHaveBeenCalledOnce());
  expect(saveTask.mock.lastCall![0].input.enabled).toBe(true);
});

it("doesn't bring back a schedule that was deleted while it was being edited", async () => {
  await using form = await openDialog(task);
  const { dialog, save, setLiveTask } = form;
  await dialog.getByLabelText("Until").fill("18:30");
  await expect.element(save).toBeEnabled();
  setLiveTask(null);
  await dialog.getByText("Demogorgon", { exact: true }).click();
  await expect.element(save).toBeDisabled();
});

it.each([
  { place: "a Scratch folder", isScratch: true, notes: "/folders/agent/NOTES.md" },
  { place: "a project worktree", isScratch: false, notes: "~/.t3-agents/agent-1/NOTES.md" },
])("tells an agent in $place about its first schedule", async ({ isScratch, notes }) => {
  await using form = await openDialog(null, { isScratch });
  const { dialog, schedule, save, sendMessage, saveTask, close } = form;
  saveTask.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Connection lost"))));
  await dialog.getByText("Demogorgon", { exact: true }).click();
  await schedule.click();
  await save.click();
  await expect.element(dialog.getByRole("alert")).toHaveTextContent("Connection lost");
  expect(localStorage.getItem(avatarKey)).toBeNull();
  await save.click();
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(localStorage.getItem(avatarKey)).toBe(JSON.stringify("demogorgon"));

  // The same IDs keep T3 Code from delivering the message twice.
  const [first, retry] = sendMessage.mock.calls.map(([message]) => message);
  expect(retry).toEqual(first);
  expect(first.input.dispatchMode).toBe("queue");
  expect(sendMessage.mock.invocationCallOrder[0]).toBeLessThan(
    saveTask.mock.invocationCallOrder[0]!,
  );
  const { input } = saveTask.mock.lastCall![0];
  expect(isSaveInput(input)).toBe(true);
  expect(`scheduled-task:${input.commandId}`).toBe(task.id);
  expect(input).toMatchObject({ enabled: true, threadId: agent.id, threadMode: "fresh_session" });
  for (const text of [first.input.message.text, input.prompt]) expect(text).toContain(notes);
});

it.each([
  { reason: "it has custom times", saved: { ...task, gateScript: "true" }, connected: true },
  {
    reason: "its schedule moved to another thread",
    saved: { ...task, threadId: ThreadId.make("agent-2") },
    connected: true,
  },
  { reason: "its machine is offline", saved: null, connected: false },
])("changes only the avatar when $reason", async ({ saved, connected }) => {
  await using form = await openDialog(saved, { connected });
  const { dialog, schedule, save, close, sendMessage, saveTask, setTaskEnabled } = form;
  await expect.element(schedule).not.toBeInTheDocument();
  await dialog.getByText("Demogorgon", { exact: true }).click();
  await save.click();
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(localStorage.getItem(avatarKey)).toBe(JSON.stringify("demogorgon"));
  for (const command of [sendMessage, saveTask, setTaskEnabled]) {
    expect(command).not.toHaveBeenCalled();
  }
});
