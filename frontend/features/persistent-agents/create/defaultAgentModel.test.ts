import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";

import { deriveProviderInstanceEntries } from "~/providerInstances";
import { defaultAgentModel } from "./defaultAgentModel";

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

it("keeps the preferred Claude account, or else the first that can run the default model", () => {
  const entries = deriveProviderInstanceEntries([
    provider("claudeAgent", "claudeAgent", opus),
    provider("claudeAgent", "claude_work", opus),
  ]);
  expect(defaultAgentModel(entries, ProviderInstanceId.make("claude_work"))?.instanceId).toBe(
    "claude_work",
  );
  expect(defaultAgentModel(entries)?.instanceId).toBe("claudeAgent");
});

it("has no default when Claude is disabled or does not offer the model", () => {
  const entries = deriveProviderInstanceEntries([
    provider("claudeAgent", "claudeAgent", opus, { enabled: false }),
    provider("claudeAgent", "claude_work", "claude-sonnet-5-6"),
    provider("cursor", "cursor", opus),
  ]);
  expect(defaultAgentModel(entries)).toBeNull();
});
