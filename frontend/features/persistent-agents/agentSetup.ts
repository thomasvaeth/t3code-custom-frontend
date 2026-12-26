import type { ThreadId } from "@t3tools/contracts/baseSchemas";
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

export function agentSetupMessage({
  name,
  job,
  threadId,
  ownFolder,
}: {
  readonly name: string;
  readonly job: string;
  readonly threadId: ThreadId;
  readonly ownFolder: boolean;
}) {
  // A project agent keeps its notes outside the checkout so they never show up in Git.
  const notes = ownFolder
    ? "NOTES.md in this thread’s own folder"
    : `~/.t3-agents/${threadId}/NOTES.md, outside the repository`;
  return [
    `You are ${name}, a persistent T3 agent.`,
    ownFolder
      ? "This thread has its own folder. For repository work, resolve the assigned project with t3_project_list. Ask if the target is unclear. Use the target project for any requested worker threads."
      : "Use this thread’s project by default unless I specify a different target.",
    `Your standing job is to follow these instructions on future assignments.\n\n${job}`,
    [
      `This thread’s history can be compacted, so keep durable notes in ${notes}.`,
      "- Record your name, your standing job word for word, where this file is, my preferences and corrections, decisions with their reasons, and open work.",
      "- Reread the file at the start of every assignment, before you do anything else. Follow it over your recollection of this thread, but my latest message always wins.",
      "- Update it when one of those things changes. Change the standing job only when I ask.",
      "- Keep it short. Remove anything outdated, and never store secrets in it.",
    ].join("\n"),
    "For this setup message only, save that file, briefly acknowledge your role, and wait for my first assignment. Do not start any other work yet.",
  ].join("\n\n");
}
