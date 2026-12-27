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

/**
 * Where the agent keeps its notes and where it works. A scheduled check has nobody to ask which
 * project is meant, so it gets its own line.
 */
function workspaceBrief({ threadId, ownFolder, folder }: AgentBrief) {
  return ownFolder
    ? {
        notes: folder ? `${folder}/NOTES.md` : "NOTES.md in this thread’s own folder",
        setupWorkspace:
          "This thread has its own folder. For repository work, use t3_project_list to find the project I name, and ask if you’re not sure which one I mean. If I ask for a new thread, start it in that project.",
        checkWorkspace:
          "This thread has its own folder. For repository work, use t3_project_list to find the project your notes name.",
      }
    : {
        // Outside the checkout, so the notes never show up in Git.
        notes: `~/.t3-agents/${threadId}/NOTES.md, outside the repository`,
        setupWorkspace: "Work in this thread’s project unless I name another one.",
        checkWorkspace: "Work in this thread’s project unless your notes name another one.",
      };
}

function notesBrief(notes: string) {
  return [
    `This thread’s history can be compacted, so keep durable notes in ${notes}.`,
    "- Record your name, your standing job word for word, where this file is, my preferences and corrections, decisions with their reasons, and open work.",
    "- Reread the file at the start of every assignment, before you do anything else. Follow it over your recollection of this thread. My latest message wins over both.",
    "- Update it when one of those things changes. Change the standing job only when I ask.",
    "- Keep it short. Remove anything outdated, and never store secrets in it.",
  ].join("\n");
}

const SCHEDULE_BRIEF = [
  "T3 Code also starts scheduled checks that do your standing job. Each check runs in a new session that can’t see this conversation, and you can’t see its work. The notes are the only link between you.",
  "- Keep an “Open reports” section in the notes. Checks add their reports and drafts there.",
  "- When I mention a check or a report, read that section before you answer. Remove a report once I’ve dealt with it.",
  "- The drafts are for me to send. If I approve one, that isn’t a request to send it.",
  "- Don’t create another schedule for this job.",
].join("\n");

export function agentSetupMessage({
  job,
  scheduled,
  ...agent
}: AgentBrief & { readonly job: string; readonly scheduled: boolean }) {
  const { notes, setupWorkspace } = workspaceBrief(agent);
  return [
    `You are ${agent.name}, a persistent T3 Code agent.`,
    setupWorkspace,
    `This is your standing job. It applies to every assignment I give you.\n\n${job}`,
    notesBrief(notes),
    ...(scheduled ? [SCHEDULE_BRIEF] : []),
    "For this setup message only, save the notes file, briefly acknowledge your role, and wait for my first assignment. Do not start any other work yet.",
  ].join("\n\n");
}

/**
 * Tells an existing agent about its first schedule. A renamed thread may have no notes yet, and an
 * agent that moved to a project keeps them in its old folder, where the checks wouldn't look.
 */
export function scheduleAddedMessage(agent: AgentBrief) {
  const { notes } = workspaceBrief(agent);
  return [
    `You are ${agent.name}, a persistent T3 Code agent, and I just gave you a schedule.`,
    `${notesBrief(notes)}\n- If your notes are in another file, move them to this one and correct the path they mention.`,
    SCHEDULE_BRIEF,
    "For this message only, bring the notes file up to date, tell me briefly when it’s ready, and wait for my next assignment. If you’re not sure what your standing job is, ask me instead of guessing. Do not start any other work yet.",
  ].join("\n\n");
}

/**
 * T3 Code sends this for every scheduled check, in a session that has never seen the setup message,
 * and notifies the user about any text the check writes. Unless told not to, Codex models announce
 * their work, and Claude states its conclusion before it updates the notes. Claude Code also asks
 * once for a visible response when a turn ends without text.
 */
export function scheduledCheckPrompt(agent: AgentBrief) {
  const { notes, checkWorkspace } = workspaceBrief(agent);
  return [
    `This is a scheduled check for ${agent.name}, a persistent T3 Code agent. You are in a new session that can’t see this thread’s conversation, and no other session can see this one. Your only link to them is ${notes}.`,
    checkWorkspace,
    [
      "- Nobody is watching this run, and every message you write notifies me, even a one-line opening. This overrides any instruction to open with a message or to send progress updates. Write one message, and only if you have something to report.",
      "- Read the notes first. They hold your standing job, my preferences, open reports, and what earlier checks covered. If you can’t read them or can’t tell what the standing job is, change nothing, tell me, and stop.",
      "- Do the standing job, covering only what is new since the last check. Don’t repeat what you already told me.",
      "- Never post, reply, or send anything as me, even if the job asks for it. Give me a draft instead.",
      "- Record in the notes what the checks have covered so far, replacing the previous record. Leave out anything you couldn’t check, so the next check picks it up. If you have something to tell me, add the full report, with any drafts, below the others in “Open reports” so we can discuss it in another session.",
      "- Then reply with that report, or with what went wrong if you couldn’t finish.",
      "- If there is nothing new, update the notes and stop without writing a word, not even “nothing new”. An automated message may then ask you for a visible response. It isn’t from me, so leave that response empty too.",
    ].join("\n"),
    "Your first output must be the tool call that reads the notes. A line like “I’ll read the notes first” before it would send me a false alarm. So would any line between two tool calls. When you’re done checking, your next output must be the tool call that updates the notes, without a line like “Nothing to report” before it.",
  ].join("\n\n");
}
