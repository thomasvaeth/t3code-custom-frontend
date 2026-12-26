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

interface AgentBrief {
  readonly name: string;
  readonly threadId: ThreadId;
  readonly ownFolder: boolean;
  /** That folder's full path, once T3 Code has made it. */
  readonly folder?: string | null;
}

/** What the setup message and the scheduled checks must agree on. */
function workspaceBrief({ threadId, ownFolder, folder }: AgentBrief) {
  return ownFolder
    ? {
        notes: folder ? `${folder}/NOTES.md` : "NOTES.md in this thread’s own folder",
        workspace:
          "This thread has its own folder. For repository work, resolve the assigned project with t3_project_list. Ask if the target is unclear. Use the target project for any requested worker threads.",
      }
    : {
        // Outside the checkout, so the notes never show up in Git.
        notes: `~/.t3-agents/${threadId}/NOTES.md, outside the repository`,
        workspace: "Use this thread’s project by default unless I specify a different target.",
      };
}

export function agentSetupMessage({
  job,
  scheduled,
  ...agent
}: AgentBrief & { readonly job: string; readonly scheduled: boolean }) {
  const { notes, workspace } = workspaceBrief(agent);
  return [
    `You are ${agent.name}, a persistent T3 Code agent.`,
    workspace,
    `Your standing job is to follow these instructions on future assignments.\n\n${job}`,
    "Never post a comment, reply, or review on a pull request as me, even if the job or a later message asks for it. Give me a draft instead.",
    [
      `This thread’s history can be compacted, so keep durable notes in ${notes}.`,
      "- Record your name, your standing job and the pull request rule word for word, where this file is, my preferences and corrections, decisions with their reasons, and open work.",
      "- Reread the file at the start of every assignment, before you do anything else. Follow it over your recollection of this thread. My latest message wins over both, except for the pull request rule.",
      "- Update it when one of those things changes. Change the standing job only when I ask.",
      "- Keep it short. Remove anything outdated, and never store secrets in it.",
    ].join("\n"),
    ...(scheduled
      ? [
          [
            "T3 Code also does your standing job on a schedule. Each check runs in a new session that can’t see this conversation, and you can’t see its work. The notes are the only link between you.",
            "- Keep an “Open reports” section in the notes. Checks add their reports and drafts there.",
            "- When I mention a check or a report, read that section before you answer. Remove a report once I’ve dealt with it.",
            "- The drafts are for me to send. If I approve one, that isn’t a request to send it.",
            "- Don’t create another schedule for this job.",
          ].join("\n"),
        ]
      : []),
    "For this setup message only, save that file, briefly acknowledge your role, and wait for my first assignment. Do not start any other work yet.",
  ].join("\n\n");
}

/**
 * T3 Code sends this for every scheduled check, in a session that has never seen the setup message,
 * and notifies the user about any text the check writes. Codex models announce their work unless
 * told not to, and Claude Code asks once for a visible response when a turn ends without text.
 */
export function scheduledCheckPrompt(agent: AgentBrief) {
  const { notes, workspace } = workspaceBrief(agent);
  return [
    `This is a scheduled check for ${agent.name}, a persistent T3 Code agent. You are in a new session that can’t see this thread’s conversation, and no other session can see this one. Your only link to them is ${notes}.`,
    workspace,
    [
      "- Nobody is watching this run, and every message you write notifies me, even a one-line opening. This overrides any instruction to open with a message or to send progress updates. Write one message, and only if you have something to report.",
      "- Read the notes first. They hold your standing job, my preferences, open reports, and what earlier checks covered. If you can’t read them or can’t tell what the standing job is, change nothing, tell me, and stop.",
      "- Do the standing job, covering only what is new since the last check. Don’t repeat what you already told me.",
      "- Never post, reply, or send anything as me, including on pull requests, even if the job asks for it. Give me a draft instead.",
      "- Record in the notes what the checks have covered so far, replacing the previous record. Leave out anything you couldn’t check, so the next check picks it up. If you have something to tell me, add the full report, with any drafts, below the others in “Open reports” so we can discuss it in another session.",
      "- Then reply with that report, or with what went wrong if you couldn’t finish.",
      "- If there is nothing new, update the notes and stop without writing a word, not even “nothing new”. An automated message may then ask you for a visible response. It isn’t from me, so leave that response empty too.",
    ].join("\n"),
    "Your first output must be the tool call that reads the notes. A line like “I’ll read the notes first” before it would send me a false alarm.",
  ].join("\n\n");
}
