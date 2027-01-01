import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  ServerProvider,
  ServerProviderSkill,
  ServerProviderSlashCommand,
} from "@t3tools/contracts/server";
import { useEffect, useEffectEvent } from "react";

import { useProject } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { skillsLinkedAt } from "../machine/changeSkills";
import { savedSkills } from "../machine/skillFiles";
import { type FoundInPlace, isNew, turnOffNewSkills } from "../savedSkills";
import {
  findSkills,
  hasName,
  hasSkillSwitches,
  heldScans,
  isSkillOn,
  type SkillScan,
  type SkillSource,
} from "../skills";
import { useAutomaticChange } from "../useAutomaticChange";
import { useLockedReason } from "../useLockedReason";

/**
 * Keeps the skills that are off out of the message box. It also turns off the ones that are new,
 * since someone can write a lot of messages before they open the Skills page again.
 */
export function useComposerSkills({
  environmentId,
  projectId,
  cwd,
  agent,
  skills,
  slashCommands,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly cwd: string | null;
  readonly agent: ServerProvider | null;
  readonly skills: ReadonlyArray<ServerProviderSkill>;
  readonly slashCommands: ReadonlyArray<ServerProviderSlashCommand>;
}) {
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const { data: saved } = useEnvironmentQuery(savedSkills({ environmentId, input: {} }));
  const project = useProject(projectId && { environmentId, projectId });
  const isLocked = useLockedReason(environmentId) !== undefined;
  const isOutdated = useAnotherLook(environmentId, agent, cwd);

  // The hook that saves the change comes last. What isn't ready before it, the React Compiler
  // would have worked out again with every key.
  const hasSwitches = agent !== null && hasSkillSwitches(agent);
  const scans = hasSwitches && cwd !== null && !isOutdated ? heldScans([agent], [cwd]) : [];
  const places = findPlaces(scans, project);
  const state = settings && saved && !isLocked ? { settings, saved } : null;
  const change = turnOffNewSkills(places);
  // Without the new ones, even before T3 Code has saved that they're off.
  const current = state ? change(state).settings : settings;
  const isOff = (name: string) =>
    hasSwitches && current !== null && !isSkillOn(current, [name], projectId ? [projectId] : []);
  const names = skills.map(({ name }) => name);
  const shown = {
    skills: skills.map((skill) => (isOff(skill.name) ? { ...skill, enabled: false } : skill)),
    // Claude has a command for each skill too, which T3 Code only leaves out while the skill is on.
    slashCommands: slashCommands.filter(({ name }) => !(hasName(names, name) && isOff(name))),
    newCount: places.flatMap(({ place, skills }) =>
      skills.filter((skill) => state && isNew(state.saved, place, skill)),
    ).length,
  };

  useAutomaticChange({
    environmentId,
    state: scans.some(({ complete }) => complete) ? state : null,
    change,
    about: JSON.stringify(places),
  });
  return shown;
}

/** What the agent found in the folder of a chat, by where it belongs. */
function findPlaces(
  scans: ReadonlyArray<SkillScan>,
  project: ReturnType<typeof useProject>,
): ReadonlyArray<FoundInPlace> {
  const agents = scans.filter(({ complete }) => complete).map(({ agent }) => agent);
  const found = findSkills(scans, { inRepo: project !== null });
  const from = (wanted: SkillSource) => found.filter(({ source }) => source === wanted);
  const personal = { place: { kind: "personal" }, agents, skills: from("personal") } as const;
  if (project === null) return [personal];
  const place = { kind: "repo", projectId: project.id, createdAt: project.createdAt } as const;
  return [personal, { place, agents, skills: from("repo") }];
}

/** Has the agent look for skills again once links have changed, and says when it still has to. */
function useAnotherLook(
  environmentId: EnvironmentId,
  agent: ServerProvider | null,
  cwd: string | null,
): boolean {
  const linkedAt = useAtomValue(skillsLinkedAt(environmentId));
  const checkedAt = agent?.workspaceSnapshots?.find((snapshot) => snapshot.cwd === cwd)?.checkedAt;
  const isOutdated =
    linkedAt !== null && checkedAt !== undefined && Date.parse(checkedAt) < Date.parse(linkedAt);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const lookAgain = useEffectEvent(() => {
    if (agent === null || cwd === null) return;
    void refreshProviders({
      environmentId,
      input: { instanceId: agent.instanceId, cwd, fresh: true },
    });
  });
  const outdated = isOutdated ? JSON.stringify([linkedAt, agent?.instanceId, cwd]) : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the links change on the Skills page, and only the message box knows its folder and agent
  useEffect(() => {
    if (outdated !== null) lookAgain();
  }, [outdated]);
  return isOutdated;
}
