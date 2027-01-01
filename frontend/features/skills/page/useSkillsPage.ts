import { useAtomValue } from "@effect/atom-react";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fileBasename } from "@t3tools/shared/path";
import * as Equal from "effect/Equal";
import * as Atom from "effect/reactivity/Atom";
import { useGT, useMessages } from "gt-react";
import { startTransition, useOptimistic, useState } from "react";

import { useSettingsScope } from "~/components/settings/SettingsScopeContext";
import { toastManager } from "~/components/ui/toast";
import { deriveProviderInstanceEntries } from "~/providerInstances";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { changeSkills } from "../machine/changeSkills";
import { skillsOnDisk } from "../machine/skillFiles";
import { skillScans } from "../machine/skillScans";
import {
  type FoundInPlace,
  isNew,
  isNewTeamSkill,
  type SkillPlace,
  seeSkills,
  type SkillsChange,
  type SkillsState,
} from "../savedSkills";
import {
  ACCOUNT_SKILLS,
  agentsWithSwitches,
  type FoundSkill,
  findSkills,
  heldScans,
  isSkillOn,
  projectsThatDiffer,
  type SkillNames,
  type SkillSettings,
  switchSkills,
} from "../skills";
import {
  addTeamFolder,
  isLinked,
  isNameTaken,
  isPersonal,
  isTeamSkillOn,
  previewChange,
  type SkillsOnDisk,
  switchTeamSkills,
  type TeamFolder,
} from "../teamSkills";
import { useAutomaticChange } from "../useAutomaticChange";
import type { SkillRow } from "./SkillTable";

const PERSONAL: SkillPlace = { kind: "personal" };

type Change = (state: SkillsState) => SkillsChange;

interface PageData {
  readonly settings: SkillSettings;
  readonly disk: SkillsOnDisk;
}

function applyChange({ settings, disk }: PageData, change: Change): PageData {
  const next = change({ saved: disk.saved, settings });
  return { settings: next.settings ?? settings, disk: previewChange(disk, next) };
}

export interface SkillGroup {
  readonly skills: ReadonlyArray<SkillRow>;
  readonly turnAllOff: () => void;
}

/** What Settings → Skills shows for one project, or for all of them, and how it's changed. */
export function useSkillsPage({
  environmentId,
  projects,
  settings,
  disk,
  lockedReason,
  canSave,
}: PageData & {
  readonly environmentId: EnvironmentId;
  /** The checkouts of the picked project. None for all projects. */
  readonly projects: ReadonlyArray<SidebarProjectGroupMember>;
  readonly lockedReason: string | undefined;
  /** Whether this machine can keep links and the list of known skills. */
  readonly canSave: boolean;
}) {
  const gt = useGT();
  const reportFailure = useFailureToast();
  const projectNote = useProjectNote(environmentId);
  const projectIds = projects.map(({ id }) => id);

  // Until the page is left, new skills keep their label, and no row moves when it's switched.
  const [start, setStart] = useState({ settings, disk });
  const canRemember = lockedReason === undefined && canSave;
  const isFirstVisit = canRemember && start.disk.saved.since === undefined;
  const found = useFoundSkills({
    environmentId,
    projects,
    isFirstVisit,
    // Agents looked before a folder was removed here, and what it linked isn't personal.
    disk: { ...disk, teamFolders: [...start.disk.teamFolders, ...disk.teamFolders] },
  });

  // What's listed has been seen: new skills are off from here on, but they aren't new anymore. A
  // first visit that ends before agents have looked everywhere doesn't count.
  const see =
    canRemember && !(isFirstVisit && found.isLooking)
      ? seeSkills(found.places, disk.teamFolders)
      : (state: SkillsState) => state;
  useAutomaticChange({
    environmentId,
    state: found.isLooking ? null : { saved: disk.saved, settings },
    change: see,
    about: JSON.stringify([found.places, disk.teamFolders]),
  });

  const [shown, show] = useOptimistic(applyChange({ settings, disk }, see), applyChange);
  const runChange = useAtomCommand(changeSkills, { reportFailure: false });
  const waitForDisk = useAtomQueryRunner(skillsOnDisk, { reportFailure: false });
  const change = (next: Change) =>
    startTransition(async () => {
      show(next);
      const input: Change = (state) => {
        // Or a new skill that's switched on right away would be turned off again.
        const seen = see(state);
        return { ...seen, ...next(seen) };
      };
      reportFailure(gt`Couldn’t change your skills`, await runChange({ environmentId, input }));
      await waitForDisk({ environmentId, input: {} });
    });

  const group = (
    skills: ReadonlyArray<FoundSkill>,
    isNewSkill: (skill: FoundSkill) => boolean = () => false,
  ): SkillGroup => {
    const switchTo = (names: SkillNames, on: boolean) =>
      change((state) => ({ settings: switchSkills(state.settings, names, on, projectIds) }));
    return {
      skills: skills.map((skill) => {
        const isOn = (current: SkillSettings) =>
          !skill.offInAgents && isSkillOn(current, [skill.name], projectIds);
        const on = isOn(shown.settings);
        const keptBy = found.keptBy(skill);
        return {
          id: skill.name,
          name: skill.name.replace(ACCOUNT_SKILLS, ""),
          description: skill.description,
          isNew: isNewSkill(skill),
          on,
          wasOn: isOn(start.settings),
          note:
            !on && keptBy.length > 0
              ? gt`Still on in Claude`
              : projectIds.length === 0
                ? projectNote(shown.settings, [skill.name])
                : undefined,
          lockedReason:
            lockedReason ??
            (skill.offInAgents
              ? gt`Turned off in your agent’s own settings.`
              : on && keptBy.length === skill.agents.length
                ? gt`Claude only turns a plugin on or off as a whole.`
                : undefined),
          onSwitch: (on) => switchTo([skill.name], on),
        };
      }),
      turnAllOff: () =>
        switchTo(
          skills.map(({ name }) => name),
          false,
        ),
    };
  };

  const teamGroup = (folder: TeamFolder): SkillGroup => ({
    skills: folder.skills.map((skill) => {
      const name = fileBasename(skill.path);
      const on = isTeamSkillOn(shown.disk, shown.settings, skill, projectIds);
      return {
        id: skill.path,
        name,
        description: skill.description,
        isNew: isNewTeamSkill(start.disk.saved, folder.path, name),
        on,
        wasOn: isTeamSkillOn(start.disk, start.settings, skill, projectIds),
        note:
          projectIds.length === 0 && isLinked(shown.disk, skill)
            ? projectNote(shown.settings, skill.names)
            : undefined,
        lockedReason:
          lockedReason ??
          (!on && isNameTaken(shown.disk, skill)
            ? gt`You have a personal skill with the same name.`
            : undefined),
        onSwitch: (next) => change(switchTeamSkills(shown.disk, [skill], next, projectIds)),
      };
    }),
    turnAllOff: () => change(switchTeamSkills(shown.disk, folder.skills, false, projectIds)),
  });

  return {
    environmentId,
    lockedReason,
    isLooking: found.isLooking,
    silentAgents: found.silentAgents,
    disk: shown.disk,
    change,
    addFolder: (folder: TeamFolder) => {
      const add = addTeamFolder(folder);
      // What a pull brings along later is new.
      setStart((page) => applyChange(page, add));
      change(add);
    },
    repo: group(found.repo, (skill) =>
      found.places.some(
        ({ place }) => place.kind === "repo" && isNew(start.disk.saved, place, skill),
      ),
    ),
    teams: shown.disk.teamFolders.map((folder) => ({ folder, ...teamGroup(folder) })),
    personal: group(found.personal, (skill) => isNew(start.disk.saved, PERSONAL, skill)),
    builtIn: group(found.builtIn),
    plugins: group(found.plugins),
  };
}

export type SkillsPage = ReturnType<typeof useSkillsPage>;

/** The copies of a repo that threads work in. */
const worktreesAtom = Atom.make((get) =>
  get(environmentThreadShells.threadShellsAtom).flatMap(
    ({ environmentId, projectId, worktreePath }) =>
      worktreePath === null ? [] : [{ environmentId, projectId, path: worktreePath }],
  ),
).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("t3code-skills:worktrees"));

const rootsOf = (projects: ReadonlyArray<SidebarProjectGroupMember>) =>
  projects.map(({ workspaceRoot }) => workspaceRoot);

function useFoundSkills({
  environmentId,
  projects,
  isFirstVisit,
  disk,
}: {
  readonly environmentId: EnvironmentId;
  readonly projects: ReadonlyArray<SidebarProjectGroupMember>;
  readonly isFirstVisit: boolean;
  readonly disk: SkillsOnDisk;
}) {
  const agents = agentsWithSwitches(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? [],
  );
  const { groups } = useSettingsScope();
  const inRepo = projects.length > 0;
  const shownFolders = inRepo ? rootsOf(projects) : [disk.home];
  // On the first visit, agents look into every project, so that it's clear later what's new there.
  const lookedInto = isFirstVisit
    ? groups
        .flatMap(({ memberProjects }) => memberProjects)
        .filter((project) => project.environmentId === environmentId)
    : projects;
  const looked = useEnvironmentQuery(
    skillScans({
      environmentId,
      input: {
        agents: agents.map(({ instanceId }) => instanceId),
        folders: isFirstVisit ? [...new Set([disk.home, ...rootsOf(lookedInto)])] : shownFolders,
      },
    }),
  );
  const scans = looked.data ?? [];
  const shownScans = scans.filter(({ folder }) => shownFolders.includes(folder));
  const worktrees = useAtomValue(worktreesAtom);

  const repos = lookedInto.map(({ id, createdAt, workspaceRoot }) => {
    const own = scans.filter(({ folder }) => folder === workspaceRoot);
    // A branch can have skills that the checkout doesn't have yet.
    const copies = worktrees
      .filter((thread) => thread.environmentId === environmentId && thread.projectId === id)
      .map(({ path }) => path);
    return {
      place: { kind: "repo", projectId: id, createdAt } satisfies SkillPlace,
      agents: own.filter(({ complete }) => complete).map(({ agent }) => agent),
      scans: [...own, ...heldScans(agents, copies)],
    };
  });
  const shownRepos = repos.filter(({ place }) => projects.some(({ id }) => id === place.projectId));
  const skills = findSkills(inRepo ? shownRepos.flatMap(({ scans }) => scans) : shownScans, {
    inRepo,
  });
  const from = (source: FoundSkill["source"]) => skills.filter((skill) => skill.source === source);
  const personal = from("personal").filter((skill) => isPersonal(disk, skill));
  const places: ReadonlyArray<FoundInPlace> = [
    {
      place: PERSONAL,
      agents: shownScans.filter(({ complete }) => complete).map(({ agent }) => agent),
      skills: personal,
    },
    ...repos.map(({ place, agents, scans }) => ({
      place,
      agents,
      skills: findSkills(scans, { inRepo: true }).filter(({ source }) => source === "repo"),
    })),
  ];
  const isLooking = looked.isPending;
  return {
    isLooking,
    silentAgents: isLooking
      ? []
      : deriveProviderInstanceEntries(
          agents.filter(({ instanceId }) => !shownScans.some(({ agent }) => agent === instanceId)),
        ).map(({ displayName }) => displayName),
    places,
    repo: from("repo"),
    personal,
    builtIn: from("built-in"),
    plugins: from("plugin"),
    /** The agents that load a skill whatever its switch says: Claude, if it's a plugin's. */
    keptBy: ({ source, offInAgents, agents: foundBy }: FoundSkill) =>
      source === "plugin" && !offInAgents
        ? foundBy.filter((id) =>
            agents.some(({ driver, instanceId }) => driver === "claudeAgent" && instanceId === id),
          )
        : [],
  };
}

/** On the page for all projects, says where a skill is different. */
function useProjectNote(environmentId: EnvironmentId) {
  const gt = useGT();
  const { groups } = useSettingsScope();
  return (settings: SkillSettings, names: SkillNames): string | undefined => {
    const different = projectsThatDiffer(settings, names);
    const projects = groups.filter(({ memberProjects }) =>
      memberProjects.some(
        (member) => member.environmentId === environmentId && different.includes(member.id),
      ),
    );
    const [first] = projects;
    if (first === undefined) return undefined;
    const isOn = isSkillOn(settings, names, []);
    if (projects.length > 1) {
      return isOn
        ? gt`Off in ${{ count: projects.length }} projects`
        : gt`On in ${{ count: projects.length }} projects`;
    }
    return isOn
      ? gt`Off in ${{ project: first.displayName }}`
      : gt`On in ${{ project: first.displayName }}`;
  };
}

export function useFailureToast() {
  const m = useMessages();
  return (title: string, result: AtomCommandResult<unknown, unknown>) => {
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const description = formatEnvironmentQueryError(result.cause, m);
    toastManager.add({ type: "error", title, description });
  };
}
