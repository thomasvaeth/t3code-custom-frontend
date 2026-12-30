import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { createModelSelection } from "@t3tools/shared/model";

import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "~/providerInstances";

const DEFAULT_AGENT_MODEL = "claude-opus-5-6";
const DEFAULT_AGENT_EFFORT = "medium";

/** Opus 5.6 at medium effort, or null when no Claude account on the machine can run it. */
export function defaultAgentModel(
  entries: readonly ProviderInstanceEntry[],
  preferredInstanceId?: ProviderInstanceId,
): ModelSelection | null {
  const usable = entries.filter(
    (entry) =>
      entry.driverKind === "claudeAgent" &&
      isProviderInstancePickerReady(entry) &&
      entry.models.some((model) => model.slug === DEFAULT_AGENT_MODEL),
  );
  const entry = usable.find((entry) => entry.instanceId === preferredInstanceId) ?? usable[0];
  return entry
    ? createModelSelection(entry.instanceId, DEFAULT_AGENT_MODEL, [
        { id: "effort", value: DEFAULT_AGENT_EFFORT },
      ])
    : null;
}
