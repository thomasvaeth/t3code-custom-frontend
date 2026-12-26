import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";

import { deriveProviderInstanceEntries } from "~/providerInstances";
import { agentSetupMessage, defaultAgentModel, scheduledCheckPrompt } from "./agentSetup";

function provider(
  driver: string,
  instanceId: string,
  slug: string,
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [{ slug, name: slug, isCustom: false, capabilities: {} }],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

const opus = "claude-opus-5-6";
const medium = [{ id: "effort", value: "medium" }];

it("defaults agents to Opus 5.6 at medium effort ahead of other providers", () => {
  const entries = deriveProviderInstanceEntries([
    provider("codex", "codex", "gpt-6.3-astra"),
    provider("claudeAgent", "claudeAgent", opus),
  ]);
  expect(defaultAgentModel(entries)).toEqual({
    instanceId: "claudeAgent",
    model: opus,
    options: medium,
  });
});

it("keeps the preferred Claude account when several can run the default model", () => {
  const entries = deriveProviderInstanceEntries([
    provider("claudeAgent", "claudeAgent", opus),
    provider("claudeAgent", "claude_work", opus),
  ]);
  expect(defaultAgentModel(entries, ProviderInstanceId.make("claude_work"))?.instanceId).toBe(
    "claude_work",
  );
});

it("has no default when Claude is disabled or does not offer the model", () => {
  const entries = deriveProviderInstanceEntries([
    provider("claudeAgent", "claudeAgent", opus, { enabled: false }),
    provider("claudeAgent", "claude_work", "claude-sonnet-5-6"),
    provider("cursor", "cursor", opus),
  ]);
  expect(defaultAgentModel(entries)).toBeNull();
});

const agent = { name: "Design", threadId: ThreadId.make("t-1") };
const job = "Never rename tokens.";

it("keeps notes in an agent's own folder, or outside the repository for a project agent", () => {
  const scratch = agentSetupMessage({ ...agent, job, ownFolder: true, scheduled: false });
  const project = agentSetupMessage({ ...agent, job, ownFolder: false, scheduled: false });
  expect(scratch).toContain("NOTES.md in this thread’s own folder");
  expect(scratch).not.toContain("~/.t3-agents");
  expect(project).toContain("~/.t3-agents/t-1/NOTES.md, outside the repository");
  for (const message of [scratch, project]) {
    expect(message).toContain(job);
    expect(message).toContain("Reread the file at the start of every assignment");
    expect(message).not.toContain("schedule");
  }
});

it("links an agent and its scheduled checks through the same notes", () => {
  const setup = agentSetupMessage({ ...agent, job, ownFolder: false, scheduled: true });
  const check = scheduledCheckPrompt({ ...agent, ownFolder: false });
  for (const message of [setup, check]) {
    expect(message).toContain("~/.t3-agents/t-1/NOTES.md");
    expect(message).toContain("“Open reports”");
    expect(message).toMatch(/Never post.+ as me/);
  }
});
