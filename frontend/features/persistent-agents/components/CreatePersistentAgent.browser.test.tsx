import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import * as entities from "~/state/entities";
import * as environments from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { threadEnvironment } from "~/state/threads";
import * as commands from "~/state/use-orchestration-command";
import type { Project } from "~/types";
import { render } from "../../../../../test/render";
import { CreatePersistentAgent } from "./CreatePersistentAgent";

/* oxlint-disable t3code/no-mock-soup-in-tests -- the dialog reads server state that has no test provider */
vi.mock("~/state/entities", { spy: true });
vi.mock("~/state/environments", { spy: true });
vi.mock("~/state/use-orchestration-command", { spy: true });
/* oxlint-enable t3code/no-mock-soup-in-tests */

it.each(["scratch", "project"] as const)("creates an agent in %s", async (workspace) => {
  using stack = new DisposableStack();
  await page.viewport(920, 800);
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
  using _configs = vi.spyOn(entities, "useServerConfigs").mockReturnValue(
    new Map([
      [
        home.environmentId,
        {
          scratchWorkspaceRoot: "/scratch",
          settings: {
            ...DEFAULT_SERVER_SETTINGS,
            defaultModelSelection: { instanceId, model: "default-model" },
          },
        } as EnvironmentServerConfig,
      ],
    ]),
  );
  using _providers = vi
    .spyOn(environments, "useEnvironmentProvidersIgnoringCheckedAt")
    .mockReturnValue(
      new Map([
        [
          home.environmentId,
          [
            {
              instanceId,
              driver: ProviderDriverKind.make("codex"),
              enabled: true,
              installed: true,
              status: "ready",
              auth: { status: "authenticated" },
              version: null,
              checkedAt: home.createdAt,
              models: [
                {
                  slug: "default-model",
                  name: "Default model",
                  isCustom: false,
                  capabilities: {},
                },
                { slug: "review-model", name: "Review model", isCustom: false, capabilities: {} },
              ],
              slashCommands: [],
              skills: [],
            },
          ],
        ],
      ]),
    );
  const scratch = vi.fn().mockResolvedValue(AsyncResult.success({ id: ProjectId.make("scratch") }));
  const start = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const pin = vi
    .fn()
    .mockResolvedValueOnce(
      workspace === "scratch" ? { _tag: "Failure" } : AsyncResult.success(undefined),
    )
    .mockResolvedValue(AsyncResult.success(undefined));
  const keepOpen = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const created = vi.fn();
  using _commands = vi.spyOn(commands, "useOrchestrationCommand").mockImplementation((command) => {
    if (command === projectEnvironment.openScratch) return scratch;
    if (command === threadEnvironment.startTurn) return start;
    if (command === threadEnvironment.pin) return pin;
    return keepOpen;
  });
  await using screen = await render(
    <CreatePersistentAgent
      machines={[{ id: home.environmentId, label: "Laptop" }]}
      projects={[home]}
      preferredMachine={home.environmentId}
      onCreated={created}
    />,
  );
  await screen.getByRole("button", { name: "New agent" }).click();
  const dialog = page.getByRole("dialog", { name: "Add agent" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Review");
  await dialog.getByRole("textbox", { name: "Job" }).fill("Review the latest changes.");
  if (workspace === "project") {
    await dialog.getByText("Demogorgon", { exact: true }).click();
    await dialog.getByRole("combobox", { name: "Default workspace" }).click();
    await page.getByRole("option", { name: home.title }).click();
    await dialog.getByRole("button", { name: "Model", exact: true }).click();
    await page.getByText(/Review model/).click();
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
  expect(keepOpen).toHaveBeenCalledOnce();
  expect(created).toHaveBeenCalledOnce();
  const createdRef = created.mock.calls[0]![0] as ScopedThreadRef;
  const avatarKey = `t3code:persistent-agent-avatar:${scopedThreadKey(createdRef)}`;
  stack.defer(() => localStorage.removeItem(avatarKey));
  if (workspace === "project") {
    expect(localStorage.getItem(avatarKey)).toBe(JSON.stringify("demogorgon"));
  }
});
