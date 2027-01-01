import { resolveProviderSkillSourceKind } from "@t3tools/client-runtime/providerSkills";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  isProviderWorkspaceSnapshotPending,
  type ServerProvider,
  type ServerProviderSkill,
} from "@t3tools/contracts/server";
import type { ServerSettings, ServerSettingsPatch } from "@t3tools/contracts/settings";
import { isSkillDisabled } from "@t3tools/shared/agentTools";
import { isSameOrInsideProjectPath } from "@t3tools/shared/path";

/** The agents that T3 Code can tell which skills to leave out. */
const DRIVERS_WITH_SWITCHES: ReadonlySet<string> = new Set([
  "claudeAgent",
  "codex",
  "githubCopilot",
  "opencode",
]);

export const hasSkillSwitches = ({ driver }: Pick<ServerProvider, "driver">) =>
  DRIVERS_WITH_SWITCHES.has(driver);

export const agentsWithSwitches = (providers: ReadonlyArray<ServerProvider>) =>
  providers.filter(
    (provider) => provider.enabled && provider.installed && hasSkillSwitches(provider),
  );

/** The skills that one agent finds in one folder. */
export interface SkillScan {
  readonly agent: ProviderInstanceId;
  readonly folder: string;
  readonly skills: ReadonlyArray<ServerProviderSkill>;
  /** Whether that's all of them. */
  readonly complete: boolean;
}

/** What T3 Code already knows about some folders. */
export const heldScans = (
  agents: ReadonlyArray<ServerProvider>,
  folders: ReadonlyArray<string>,
): ReadonlyArray<SkillScan> =>
  agents.flatMap(({ instanceId, workspaceSnapshots = [] }) =>
    workspaceSnapshots
      // For a folder that's gone, T3 Code looks into another one instead.
      .filter(({ cwd, fallbackCwd }) => fallbackCwd === undefined && folders.includes(cwd))
      .map((snapshot) => ({
        agent: instanceId,
        folder: snapshot.cwd,
        skills: snapshot.skills,
        complete: !isProviderWorkspaceSnapshotPending(snapshot),
      })),
  );

export type SkillSource = "repo" | "personal" | "built-in" | "plugin";

export interface FoundSkill {
  readonly name: string;
  readonly description: string | undefined;
  readonly source: SkillSource;
  readonly agents: ReadonlyArray<ProviderInstanceId>;
  /** Its SKILL.md, which each agent can reach through a folder of its own. */
  readonly paths: ReadonlyArray<string>;
  /** Off in the agents' own settings, where a switch here can't turn it on. */
  readonly offInAgents: boolean;
}

/** Everything the agents found, each skill once. Outside a repo, nothing is a repo's. */
export function findSkills(
  scans: ReadonlyArray<SkillScan>,
  { inRepo }: { readonly inRepo: boolean },
): ReadonlyArray<FoundSkill> {
  const found = new Map<string, FoundSkill>();
  for (const { agent, folder, skills } of scans) {
    for (const skill of skills) {
      const source = sourceOf(skill, inRepo ? folder : null);
      const key = `${source}:${skill.name.toLowerCase()}`;
      const same = found.get(key);
      found.set(key, {
        name: same?.name ?? skill.name,
        description: same?.description ?? skill.description,
        source,
        agents: [...(same?.agents ?? []), agent],
        paths: [...(same?.paths ?? []), skill.path],
        offInAgents: (same?.offInAgents ?? true) && !skill.enabled,
      });
    }
  }
  return [...found.values()];
}

/** Claude gets these with the account it's signed in to. */
export const ACCOUNT_SKILLS = "anthropic-skills:";

function sourceOf(skill: ServerProviderSkill, repo: string | null): SkillSource {
  const kind = resolveProviderSkillSourceKind(skill);
  const scope = skill.scope?.toLowerCase();
  if (skill.name.startsWith(ACCOUNT_SKILLS) || kind === "system" || scope === "builtin") {
    return "built-in";
  }
  if (kind === "app" || scope === "plugin" || skill.name.includes(":")) return "plugin";
  if (repo === null || kind === "personal") return "personal";
  if (kind === "repo" || kind === "project") return "repo";
  // OpenCode doesn't say where a skill comes from.
  return isSameOrInsideProjectPath(repo, skill.path) ? "repo" : "personal";
}

export type SkillSettings = Pick<ServerSettings, "disabledSkills" | "projectSettingsOverrides">;

/** The names agents have for one skill. Claude takes its folder's, Codex the one in its file. */
export type SkillNames = ReadonlyArray<string>;

/** T3 Code ignores upper and lower case in a skill's name. */
export const hasName: (names: ReadonlyArray<string>, name: string) => boolean = isSkillDisabled;

const projectsWithSettings = ({ projectSettingsOverrides }: SkillSettings) =>
  Object.keys(projectSettingsOverrides).map((id) => ProjectId.make(id));

const isOffForAll = (settings: SkillSettings, names: SkillNames) =>
  names.some((name) => hasName(settings.disabledSkills, name));

function isOffInProject(settings: SkillSettings, names: SkillNames, projectId: ProjectId) {
  const own = settings.projectSettingsOverrides[projectId]?.disabledSkills ?? {};
  const [, off] = Object.entries(own).find(([name]) => hasName(names, name)) ?? [];
  return off ?? isOffForAll(settings, names);
}

/** Whether a skill is on in all of `projectIds`. Without any, whether it's on for all projects. */
export const isSkillOn = (
  settings: SkillSettings,
  names: SkillNames,
  projectIds: ReadonlyArray<ProjectId>,
) =>
  projectIds.length === 0
    ? !isOffForAll(settings, names)
    : projectIds.every((id) => !isOffInProject(settings, names, id));

/** The projects where a skill isn't what it is for all the others. */
export const projectsThatDiffer = (settings: SkillSettings, names: SkillNames) =>
  projectsWithSettings(settings).filter(
    (id) => isOffInProject(settings, names, id) !== isOffForAll(settings, names),
  );

/** Whether any project gets the skill. */
export const isSkillUsed = (settings: SkillSettings, names: SkillNames) =>
  !isOffForAll(settings, names) || projectsThatDiffer(settings, names).length > 0;

/** Turns skills on or off in `projectIds`. Without any, in all projects, whatever each one says. */
export function switchSkills(
  settings: SkillSettings,
  names: SkillNames,
  on: boolean,
  projectIds: ReadonlyArray<ProjectId>,
): SkillSettings {
  const forAll = projectIds.length === 0;
  const others = settings.disabledSkills.filter((name) => !hasName(names, name));
  // A project that agrees with all the others needs no entry of its own.
  const own = forAll ? [] : names.filter((name) => hasName(settings.disabledSkills, name) === on);
  const projects = { ...settings.projectSettingsOverrides };
  for (const id of forAll ? projectsWithSettings(settings) : projectIds) {
    const { disabledSkills = {}, ...rest } = projects[id] ?? {};
    const switches = Object.fromEntries([
      ...Object.entries(disabledSkills).filter(([name]) => !hasName(names, name)),
      ...own.map((name) => [name, !on] as const),
    ]);
    projects[id] = Object.keys(switches).length > 0 ? { ...rest, disabledSkills: switches } : rest;
  }
  return {
    disabledSkills: forAll ? (on ? others : [...others, ...names]) : settings.disabledSkills,
    projectSettingsOverrides: projects,
  };
}

/** What to send to T3 Code for a change, or null when there is none. */
export function settingsPatch(
  before: SkillSettings,
  after: SkillSettings,
): ServerSettingsPatch | null {
  const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
  const projects = [...new Set([before, after].flatMap(projectsWithSettings))]
    .map((id) => [id, after.projectSettingsOverrides[id] ?? {}] as const)
    .filter(([id, project]) => !same(project, before.projectSettingsOverrides[id] ?? {}));
  const forAll = !same(before.disabledSkills, after.disabledSkills);
  if (!forAll && projects.length === 0) return null;
  return {
    ...(forAll ? { disabledSkills: after.disabledSkills } : {}),
    ...(projects.length > 0 ? { projectSettingsOverrides: Object.fromEntries(projects) } : {}),
  };
}
