import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
// The app loads these on demand. Loading them here keeps that out of the tests' time limit.
import "~/components/ChatView";
import {
  ENVIRONMENT_ID,
  type FakeDriver,
  PROJECT_ID,
  threadWithHistory,
} from "../../../../test/fakeEnvironment";
import { openApp } from "../../../../test/openApp";
import { fakeMachine } from "./fakeMachine.test-fixtures";
import "./page/SkillsSettingsPanel";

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

const skill = (name: string) => page.getByRole("switch", { name, exact: true });
const newLabel = page.getByText("New", { exact: true });
const button = (name: string | RegExp) => page.getByRole("button", { name });
const message = page.getByRole("textbox", { name: /^Message/ });
const suggestions = () =>
  page
    .getByRole("listbox")
    .getByRole("option")
    .elements()
    .map((row) => row.textContent);

async function openPage() {
  await page.viewport(1400, 900);
  return openApp("/settings/skills");
}

async function pickProject(name: string) {
  await button(/^Project scope/).click();
  await page.getByRole("menuitemradio", { name }).click();
}

async function addTeamFolder(path: string) {
  await button("Add folder").click();
  const window = page.getByRole("dialog", { name: "Add team skills" });
  await window.getByRole("textbox", { name: "Folder path" }).fill(path);
  await window.getByRole("button", { name: "Add folder" }).click();
  await expect.element(window).not.toBeInTheDocument();
}

it("leaves the skills on that were there before, and turns off the ones that come later", async () => {
  await using machine = fakeMachine([
    "~/.claude/skills/review",
    "~/.agents/skills/standup",
    "/workspace/render/.claude/skills/lint",
  ]);
  machine.slowFolders.add("/workspace/render");
  {
    // Whoever leaves before agents have looked everywhere still has their first visit ahead.
    await using _app = await openPage();
    await skill("review").click();
    await expect.poll(() => machine.settings().disabledSkills).toEqual(["review"]);
    await skill("review").click();
    await expect.poll(() => machine.settings().disabledSkills).toEqual([]);
  }
  machine.slowFolders.clear();
  {
    await using _app = await openPage();
    await expect.element(skill("review")).toBeChecked();
    await expect.element(skill("standup")).toBeChecked();
    await expect.poll(machine.saved).toMatchObject({
      personal: { agents: ["claudeAgent", "codex"], names: ["review", "standup"] },
    });
  }
  machine.addSkill("~/.agents/skills/brand-new");
  machine.addSkill("/workspace/render/.claude/skills/release");
  {
    await using _app = await openPage();
    await expect.element(skill("brand-new")).not.toBeChecked();
    await expect.element(newLabel).toBeVisible();
    await expect.poll(() => machine.settings().disabledSkills).toEqual(["brand-new"]);
    await skill("brand-new").click();
    await expect.poll(() => machine.settings().disabledSkills).toEqual([]);
    await expect.poll(() => machine.saved().personal.names).toContain("brand-new");
    // It's marked for the whole visit.
    await pickProject("render");
    await expect.element(page.getByRole("heading", { name: "In this repo" })).toBeVisible();
    await expect.element(skill("brand-new")).toBeChecked();
    // Agents looked into every project on the first visit, so it's clear what's new in this one.
    await expect.element(skill("lint")).toBeChecked();
    await expect.element(skill("release")).not.toBeChecked();
    await expect.poll(() => newLabel.elements().length).toBe(2);
  }
  await using _app = await openPage();
  await expect.element(skill("brand-new")).toBeChecked();
  await expect.element(newLabel).not.toBeInTheDocument();
});

it("shows every group from the start, while agents still look for skills", async () => {
  await using machine = fakeMachine(["~/.claude/skills/review", "~/.claude/skills/figma:use"]);
  machine.slowFolders.add("/home/me");
  {
    await using _app = await openPage();
    await expect.element(page.getByRole("heading", { name: "From your agents" })).toBeVisible();
    await expect.element(button("Built in Looking for skills…")).toBeVisible();
    await expect.element(button("Plugins Looking for skills…")).toBeVisible();
  }
  machine.slowFolders.clear();
  await using _app = await openPage();
  await expect.element(button("Built in None")).toBeVisible();
  await expect.element(button("Plugins 1 of 1 on")).toBeVisible();
});

it("turns a skill off in one project, and says so on the page for all of them", async () => {
  await using machine = fakeMachine([
    "~/.claude/skills/review",
    "/workspace/render/.claude/skills/lint",
  ]);
  await using _app = await openPage();
  await expect.element(skill("review")).toBeVisible();
  await expect.element(skill("lint")).not.toBeInTheDocument();

  await pickProject("render");
  await expect.element(page.getByRole("heading", { name: "In this repo" })).toBeVisible();
  await skill("review").click();
  await skill("lint").click();
  await expect
    .poll(() => machine.settings().projectSettingsOverrides[PROJECT_ID])
    .toEqual({ disabledSkills: { review: true, lint: true } });

  await pickProject("All projects");
  await expect.element(skill("review")).toBeChecked();
  await expect.element(page.getByText("Off in render")).toBeVisible();
});

it("adds a team's folder with everything off, and links only what's turned on", async () => {
  await using machine = fakeMachine(["~/acme/kit/skills/deploy", "~/acme/kit/skills/metrics"]);
  await using _app = await openPage();
  await addTeamFolder("~/acme/kit");
  await expect.element(button("~/acme/kit 0 of 2 on")).toBeVisible();
  expect(machine.links()).toEqual({});

  await button("~/acme/kit 0 of 2 on").click();
  await skill("metrics").click();
  await expect.poll(machine.links).toEqual({
    "~/.claude/skills/metrics": "~/acme/kit/skills/metrics",
    "~/.agents/skills/metrics": "~/acme/kit/skills/metrics",
  });
  await expect.element(button("~/acme/kit 1 of 2 on")).toBeVisible();
  // Agents find it with the personal skills now, but it's still the team's.
  await expect.element(page.getByText("No personal skills")).toBeVisible();

  await button("More actions for kit").click();
  await page.getByRole("menuitem", { name: "Remove from Skills" }).click();
  await expect.element(page.getByText("No team skills")).toBeVisible();
  await expect.poll(machine.links).toEqual({});
});

it("leaves on what you linked by hand, and what has no switch of its own", async () => {
  await using machine = fakeMachine([
    "~/.agents/skills/tidy:sweep",
    "~/.claude/skills/tidy:sweep",
    "~/.claude/skills/figma:use",
    "~/acme/kit/skills/deploy",
    "~/acme/kit/skills/metrics",
    "~/dotfiles/review",
  ]);
  machine.addLink("~/.claude/skills/review", "~/dotfiles/review");
  machine.addLink("~/.agents/skills/deploy", "~/acme/kit/skills/deploy");
  await using _app = await openPage();
  await addTeamFolder("~/acme/kit");
  await expect.element(button("~/acme/kit 1 of 2 on")).toBeVisible();
  await expect.element(skill("review")).toBeChecked();

  await button("Plugins 2 of 2 on").click();
  await expect.element(skill("figma:use")).toBeDisabled();
  await skill("tidy:sweep").click();
  await expect.element(page.getByText("Still on in Claude")).toBeVisible();
  await expect.poll(() => machine.settings().disabledSkills).toEqual(["tidy:sweep"]);
});

it("pulls the teams' folders, and marks the skills that came with it", async () => {
  await using machine = fakeMachine(["~/acme/kit/skills/deploy", "~/acme/mobile/skills/release"]);
  await using _app = await openPage();
  await addTeamFolder("~/acme/kit");
  await addTeamFolder("~/acme/mobile");
  machine.onPull("~/acme/kit", () => machine.addSkill("~/acme/kit/skills/metrics"));
  machine.onPull("~/acme/mobile", () => machine.addSkill("~/acme/mobile/skills/screenshots"));

  await button("Pull all").click();
  await expect.element(button("~/acme/kit 0 of 2 on · 1 new")).toBeVisible();
  await button("~/acme/mobile 0 of 2 on · 1 new").click();
  await expect.element(skill("screenshots")).not.toBeChecked();
  await expect.element(newLabel).toBeVisible();
});

it("gives a name to one skill at a time", async () => {
  await using machine = fakeMachine([
    "~/.claude/skills/review",
    "~/acme/kit/skills/deploy",
    "~/acme/kit/skills/review",
    "~/acme/mobile/skills/deploy",
  ]);
  await using _app = await openPage();
  await addTeamFolder("~/acme/kit");
  await addTeamFolder("~/acme/mobile");
  await button(/^~\/acme\/kit/).click();
  await expect.element(skill("review").first()).toBeDisabled();
  await skill("deploy").click();
  await expect.element(skill("deploy")).toBeChecked();
  await button(/^~\/acme\/mobile/).click();
  await skill("deploy").nth(1).click();

  await expect.element(button("~/acme/kit 0 of 2 on")).toBeVisible();
  await expect.element(button("~/acme/mobile 1 of 1 on")).toBeVisible();
  await expect.poll(machine.links).toEqual({
    "~/.claude/skills/deploy": "~/acme/mobile/skills/deploy",
    "~/.agents/skills/deploy": "~/acme/mobile/skills/deploy",
  });

  await skill("deploy").nth(1).click();
  await expect.poll(() => machine.settings().disabledSkills).toEqual(["deploy"]);
  machine.addFile("~/.claude/skills/deploy");
  await skill("deploy").nth(1).click();
  await expect.element(page.getByText("Couldn’t change your skills")).toBeVisible();
  expect(machine.settings().disabledSkills).toEqual(["deploy"]);
});

it("keeps skills that are off out of the message box, and counts new ones there", async () => {
  const claude = { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus-4-6" };
  await using machine = fakeMachine(
    [
      "~/.claude/skills/review",
      "/workspace/render/.claude/skills/lint",
      "~/acme/kit/skills/deploy",
    ],
    { threads: [threadWithHistory("alpha", 1, claude)] },
  );
  {
    await using _app = await openPage();
    await addTeamFolder("~/acme/kit");
    await pickProject("render");
    await skill("lint").click();
    await expect.poll(() => machine.settings().projectSettingsOverrides).not.toEqual({});
  }
  machine.addSkill("~/.claude/skills/brand-new");
  machine.addSkill("~/acme/kit/skills/metrics");

  await using app = await openApp(`/${ENVIRONMENT_ID}/alpha`);
  await message.fill("$");
  await expect.element(page.getByText("2 new")).toBeVisible();
  await expect.poll(suggestions).toEqual([expect.stringMatching(/^review/)]);
  await expect.poll(() => machine.settings().disabledSkills).toEqual(["brand-new"]);
  await message.fill("/lint");
  await expect.element(page.getByText("No matching command.").first()).toBeVisible();

  await message.fill("$");
  await button("Manage skills").click();
  await expect.element(page.getByRole("heading", { name: "In this repo" })).toBeVisible();
  await expect.element(newLabel).toBeVisible();
  await button(/^~\/acme\/kit/).click();
  await skill("deploy").click();
  await expect.poll(machine.links).not.toEqual({});
  await app.router.navigate({ to: "/$environmentId/$threadId", params: ALPHA });
  await message.fill("$dep");
  await expect.poll(suggestions).toEqual([expect.stringMatching(/^deploy/)]);
  await expect.element(page.getByText(/^\d+ new$/)).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
});
const ALPHA = { environmentId: ENVIRONMENT_ID, threadId: "alpha" };

it("restarts an agent with the first message after a change, once nothing runs there", async () => {
  const claude = { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus-4-6" };
  await using machine = fakeMachine(["~/.agents/skills/standup", "~/acme/kit/skills/deploy"], {
    threads: [threadWithHistory("alpha", 1), threadWithHistory("beta", 1, claude)],
  });
  /** Sends two messages right after each other, and returns what T3 Code's server got. */
  const send = async (chat: string) => {
    const before = machine.commands().length;
    const sent = () =>
      machine
        .commands()
        .slice(before)
        .filter((type) => /^(message|provider-session)/.test(type));
    await using _app = await openApp(`/${ENVIRONMENT_ID}/${chat}`);
    await message.fill("Hello");
    await userEvent.keyboard("{Enter}");
    await message.fill("And this");
    // T3 Code only takes it once the first one is out.
    await expect
      .poll(async () => {
        await userEvent.keyboard("{Enter}");
        return sent().filter((type) => type === "message.dispatch").length;
      })
      .toBe(2);
    return sent();
  };
  const messages = ["message.dispatch", "message.dispatch"];
  {
    await using _app = await openPage();
    await skill("standup").click();
    await expect.poll(() => machine.settings().disabledSkills).toEqual(["standup"]);
  }
  machine.servers.add("alpha");
  expect(await send("alpha")).toEqual(messages);
  machine.servers.clear();
  expect(await send("alpha")).toEqual(["provider-session.detach", ...messages]);
  expect(await send("alpha")).toEqual(messages);
  expect(await send("beta")).toEqual(["provider-session.detach", ...messages]);
  {
    await using _app = await openPage();
    await addTeamFolder("~/acme/kit");
    await button("~/acme/kit 0 of 1 on").click();
    await skill("deploy").click();
    await expect.poll(machine.links).not.toEqual({});
  }
  expect(await send("alpha")).toEqual(["provider-session.detach", ...messages]);
  expect(await send("beta")).toEqual(["provider-session.detach", ...messages]);
});
