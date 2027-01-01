import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";

import {
  type FoundSkill,
  hasName,
  type SkillNames,
  type SkillSettings,
  settingsPatch,
  switchSkills,
} from "./skills";

const Names = Schema.Array(Schema.String);

/** The skills in one place that aren't new, and the agents that have looked there. */
const Known = Schema.Struct({ agents: Names, names: Names });

/**
 * What the Skills page keeps on the machine itself, so that every device that opens it sees the
 * same skills as new.
 */
export const SavedSkills = Schema.Struct({
  /** When the page was first opened. Before that, nothing counts as new. */
  since: Schema.optionalKey(Schema.String),
  personal: Known,
  projects: Schema.Record(Schema.String, Known),
  folders: Schema.Array(Schema.Struct({ path: Schema.String, known: Names })),
});
export type SavedSkills = typeof SavedSkills.Type;

const NOTHING_KNOWN: typeof Known.Type = { agents: [], names: [] };

export const NOTHING_SAVED: SavedSkills = { personal: NOTHING_KNOWN, projects: {}, folders: [] };

/** The same path is in linkSkills.sh, which writes it. */
export const SAVED_SKILLS_FILE = "~/.config/t3code-custom-frontend/skills.json";

export interface SkillsState {
  readonly saved: SavedSkills;
  readonly settings: SkillSettings;
}

/** What a change does. Anything it leaves out stays as it is. */
export interface SkillsChange extends Partial<SkillsState> {
  readonly links?: {
    /** The folders where agents look, which get the links. */
    readonly folders: ReadonlyArray<string>;
    readonly teams: ReadonlyArray<string>;
    readonly add: ReadonlyArray<string>;
    /** Skills, or a team's whole folder, that no link may lead into anymore. */
    readonly remove: ReadonlyArray<string>;
  };
}

/** The parts of a change that say something else than what's there. */
export function whatChanges(state: SkillsState, change: SkillsChange) {
  const saved = change.saved ?? state.saved;
  return {
    settings: settingsPatch(state.settings, change.settings ?? state.settings),
    saved: JSON.stringify(saved) === JSON.stringify(state.saved) ? null : saved,
  };
}

export type SkillPlace =
  | { readonly kind: "personal" }
  | { readonly kind: "repo"; readonly projectId: ProjectId; readonly createdAt: string };

const knownIn = (saved: SavedSkills, place: SkillPlace) =>
  place.kind === "personal" ? saved.personal : (saved.projects[place.projectId] ?? NOTHING_KNOWN);

/**
 * What an agent finds on its first look was there before, so it isn't new. A project that was
 * added after the page was first opened is different: everything in it is new.
 */
const isFirstLook = (saved: SavedSkills, place: SkillPlace, agent: string) =>
  !knownIn(saved, place).agents.includes(agent) &&
  (place.kind === "personal" || Date.parse(place.createdAt) <= Date.parse(saved.since ?? ""));

export type NewSkill = Pick<FoundSkill, "name" | "agents">;

function isKnown(saved: SavedSkills, place: SkillPlace, { name }: NewSkill) {
  // A team's skill is in a personal folder too once it's linked.
  const teams = place.kind === "personal" ? saved.folders.flatMap(({ known }) => known) : [];
  return hasName([...knownIn(saved, place).names, ...teams], name);
}

export const isNew = (saved: SavedSkills, place: SkillPlace, skill: NewSkill): boolean =>
  saved.since !== undefined &&
  !isKnown(saved, place, skill) &&
  skill.agents.some((agent) => !isFirstLook(saved, place, agent));

export const isNewTeamSkill = ({ folders }: SavedSkills, folder: string, name: string) =>
  folders.some(({ path, known }) => path === folder && !hasName(known, name));

/** What agents found in a place. */
export interface FoundInPlace {
  readonly place: SkillPlace;
  /** Those that found everything there is, which can be nothing. */
  readonly agents: ReadonlyArray<string>;
  readonly skills: ReadonlyArray<NewSkill>;
}

const without = (known: ReadonlyArray<string>, names: ReadonlyArray<string>) => [
  ...new Set(names.filter((name) => !hasName(known, name))),
];

function know(
  saved: SavedSkills,
  place: SkillPlace,
  agents: ReadonlyArray<string>,
  skills: ReadonlyArray<NewSkill>,
): SavedSkills {
  const before = knownIn(saved, place);
  const names = skills.filter((skill) => !isKnown(saved, place, skill)).map(({ name }) => name);
  const known = {
    ...before,
    agents: [...before.agents, ...without(before.agents, agents)],
    names: [...before.names, ...without(before.names, names)],
  };
  return place.kind === "personal"
    ? { ...saved, personal: known }
    : { ...saved, projects: { ...saved.projects, [place.projectId]: known } };
}

/** Turns off the skills that are new. A team's are off already: nothing links to them. */
export const turnOffNewSkills =
  (found: ReadonlyArray<FoundInPlace>) =>
  ({ saved, settings }: SkillsState): SkillsState => {
    if (saved.since === undefined) return { saved, settings };
    for (const { place, agents, skills } of found) {
      const newSkills = skills.filter((skill) => isNew(saved, place, skill));
      if (newSkills.length > 0) {
        settings = switchSkills(
          settings,
          newSkills.map(({ name }) => name),
          false,
          place.kind === "repo" ? [place.projectId] : [],
        );
      }
      const old = skills.filter((skill) => !newSkills.includes(skill));
      saved = know(saved, place, agents, old);
    }
    return { saved, settings };
  };

/** Once the Skills page has shown them, new skills are off but not new anymore. */
export const seeSkills =
  (
    found: ReadonlyArray<FoundInPlace>,
    teamFolders: ReadonlyArray<{
      readonly path: string;
      readonly skills: ReadonlyArray<{ readonly names: SkillNames }>;
    }>,
    now = new Date().toISOString(),
  ) =>
  (state: SkillsState): SkillsState => {
    let { saved, settings } = turnOffNewSkills(found)(state);
    for (const { place, agents, skills } of found) saved = know(saved, place, agents, skills);
    const folders = saved.folders.map((folder) => {
      const skills = teamFolders.find(({ path }) => path === folder.path)?.skills ?? [];
      const names = skills.flatMap((skill) => skill.names);
      return { ...folder, known: [...folder.known, ...without(folder.known, names)] };
    });
    return { saved: { ...saved, since: saved.since ?? now, folders }, settings };
  };
