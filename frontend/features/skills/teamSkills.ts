import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { fileBasename, isSameOrInsideProjectPath } from "@t3tools/shared/path";

import type { SavedSkills, SkillsChange, SkillsState } from "./savedSkills";
import {
  type FoundSkill,
  hasName,
  isSkillOn,
  isSkillUsed,
  type SkillNames,
  type SkillSettings,
  switchSkills,
} from "./skills";

export interface TeamSkill {
  /** Its own folder, which a link leads to. */
  readonly path: string;
  readonly names: SkillNames;
  readonly description: string | undefined;
}

export interface TeamFolder {
  readonly path: string;
  readonly skills: ReadonlyArray<TeamSkill>;
  readonly problem: "missing" | "unreadable" | null;
}

/** What the Skills page needs to know from the machine's own files. */
export interface SkillsOnDisk {
  readonly saved: SavedSkills;
  readonly home: string;
  /** The folders where agents look for personal skills. */
  readonly skillFolders: ReadonlyArray<string>;
  /** What is in them, and where it really is. */
  readonly installed: ReadonlyArray<{ readonly path: string; readonly target: string }>;
  readonly teamFolders: ReadonlyArray<TeamFolder>;
}

/** A path the way people write it. */
export const shortPath = ({ home }: SkillsOnDisk, path: string) =>
  path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;

const teamPaths = ({ teamFolders }: SkillsOnDisk) => teamFolders.map(({ path }) => path);

const isInTeamFolder = ({ teamFolders }: SkillsOnDisk, path: string) =>
  teamFolders.some((folder) => isSameOrInsideProjectPath(folder.path, path));

const parentFolder = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** Leaves out what's a team's, and what an agent found through a link that is gone since then. */
export function isPersonal(disk: SkillsOnDisk, { paths }: FoundSkill): boolean {
  return paths.some((file) => {
    const folder = parentFolder(file);
    const target = disk.skillFolders.includes(parentFolder(folder))
      ? disk.installed.find(({ path }) => path === folder)?.target
      : folder;
    return target !== undefined && !isInTeamFolder(disk, target);
  });
}

export const isLinked = ({ installed }: SkillsOnDisk, skill: TeamSkill) =>
  installed.some(({ target }) => target === skill.path);

export const isTeamSkillOn = (
  disk: SkillsOnDisk,
  settings: SkillSettings,
  skill: TeamSkill,
  projectIds: ReadonlyArray<ProjectId>,
) => isLinked(disk, skill) && isSkillOn(settings, skill.names, projectIds);

/** Whether a personal skill has the name, so that there's no room for a link. */
export const isNameTaken = (disk: SkillsOnDisk, skill: TeamSkill) =>
  disk.installed.some(
    ({ path, target }) =>
      hasName([fileBasename(path)], fileBasename(skill.path)) && !isInTeamFolder(disk, target),
  );

/** Turns team skills on or off, and links the ones that any project uses. */
export const switchTeamSkills =
  (
    disk: SkillsOnDisk,
    chosen: ReadonlyArray<TeamSkill>,
    on: boolean,
    projectIds: ReadonlyArray<ProjectId>,
  ) =>
  ({ settings }: SkillsState): SkillsChange => {
    const skills = on ? chosen : chosen.filter((skill) => isLinked(disk, skill));
    // One that isn't linked is off everywhere, whatever the settings say about its name.
    const unlinked = skills.filter((skill) => !isLinked(disk, skill)).flatMap(({ names }) => names);
    const next = switchSkills(
      switchSkills(settings, unlinked, false, []),
      skills.flatMap(({ names }) => names),
      on,
      projectIds,
    );
    const used = skills.filter(({ names }) => isSkillUsed(next, names));
    const linkedTwins = disk.teamFolders
      .flatMap((folder) => folder.skills)
      .filter(
        (other) =>
          isLinked(disk, other) &&
          used.some(
            ({ path, names }) =>
              path !== other.path && names.some((name) => hasName(other.names, name)),
          ),
      );
    return {
      settings: next,
      links: {
        folders: disk.skillFolders,
        teams: teamPaths(disk),
        add: used.map(({ path }) => path),
        // Agents tell skills apart by name, so another team's with the same one makes room.
        remove: [...skills.filter((skill) => !used.includes(skill)), ...linkedTwins].map(
          ({ path }) => path,
        ),
      },
    };
  };

/** None of its skills is new: the window that adds it says how many there are. */
export const addTeamFolder =
  ({ path, skills }: TeamFolder) =>
  ({ saved }: SkillsState): SkillsChange => ({
    saved: {
      ...saved,
      folders: [
        ...saved.folders.filter((folder) => folder.path !== path),
        { path, known: skills.flatMap(({ names }) => names) },
      ],
    },
  });

/** Only takes a folder off the page, with the links into it. The folder itself stays. */
export const removeTeamFolder =
  (disk: SkillsOnDisk, path: string) =>
  ({ saved }: SkillsState): SkillsChange => ({
    saved: { ...saved, folders: saved.folders.filter((folder) => folder.path !== path) },
    links: { folders: disk.skillFolders, teams: teamPaths(disk), add: [], remove: [path] },
  });

/** What the page shows while a change is still being made. */
export const previewChange = (
  disk: SkillsOnDisk,
  { saved = disk.saved, links }: SkillsChange,
): SkillsOnDisk => ({
  ...disk,
  saved,
  teamFolders: disk.teamFolders.filter(({ path }) =>
    saved.folders.some((folder) => folder.path === path),
  ),
  installed: [
    ...disk.installed.filter(
      ({ target }) => !links?.remove.some((path) => isSameOrInsideProjectPath(path, target)),
    ),
    ...(links?.folders ?? []).flatMap((folder) =>
      (links?.add ?? []).map((target) => ({ path: `${folder}/${fileBasename(target)}`, target })),
    ),
  ],
});
