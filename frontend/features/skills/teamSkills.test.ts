import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { NOTHING_SAVED, type SkillsState } from "./savedSkills";
import {
  isPersonal,
  isTeamSkillOn,
  previewChange,
  type SkillsOnDisk,
  switchTeamSkills,
  type TeamSkill,
} from "./teamSkills";

const WEB = ProjectId.make("web");
const API = ProjectId.make("api");

const teamSkill = (path: string, name = path.slice(path.lastIndexOf("/") + 1)): TeamSkill => ({
  path,
  names: [name],
  description: undefined,
});
const deploy = teamSkill("/home/me/acme/kit/skills/deploy");
const metrics = teamSkill("/home/me/acme/kit/skills/metrics");
const otherDeploy = teamSkill("/home/me/acme/mobile/skills/deploy");

const DISK: SkillsOnDisk = {
  saved: {
    ...NOTHING_SAVED,
    folders: [
      { path: "/home/me/acme/kit", known: ["deploy", "metrics"] },
      { path: "/home/me/acme/mobile", known: ["deploy"] },
    ],
  },
  home: "/home/me",
  skillFolders: ["/home/me/.claude/skills"],
  installed: [],
  teamFolders: [
    { path: "/home/me/acme/kit", skills: [deploy, metrics], problem: null },
    { path: "/home/me/acme/mobile", skills: [otherDeploy], problem: null },
  ],
};

/** A computer that does what each switch asks for. */
function makeComputer() {
  let disk = DISK;
  let state: SkillsState = {
    saved: DISK.saved,
    settings: { disabledSkills: [], projectSettingsOverrides: {} },
  };
  return {
    turn: (
      skills: ReadonlyArray<TeamSkill>,
      on: boolean,
      ...projects: ReadonlyArray<ProjectId>
    ) => {
      const change = switchTeamSkills(disk, skills, on, projects)(state);
      disk = previewChange(disk, change);
      state = { ...state, ...change };
    },
    linked: () => [...new Set(disk.installed.map(({ target }) => target))],
    settings: () => state.settings,
    isOn: (skill: TeamSkill, ...projects: ReadonlyArray<ProjectId>) =>
      isTeamSkillOn(disk, state.settings, skill, projects),
  };
}

it("links a team skill for as long as any project uses it", () => {
  const computer = makeComputer();
  computer.turn([deploy], true, WEB);
  expect(computer.linked()).toEqual([deploy.path]);
  expect([computer.isOn(deploy, WEB), computer.isOn(deploy, API), computer.isOn(deploy)]).toEqual([
    true,
    false,
    false,
  ]);

  computer.turn([deploy], true, API);
  computer.turn([deploy], false, WEB);
  expect(computer.linked()).toEqual([deploy.path]);
  computer.turn([deploy], false, API);
  expect(computer.linked()).toEqual([]);

  computer.turn([deploy], true);
  expect([computer.isOn(deploy, WEB), computer.isOn(deploy, API)]).toEqual([true, true]);
});

it("turns off a whole folder without settings for the skills that weren't on", () => {
  const computer = makeComputer();
  computer.turn([deploy], true);
  computer.turn([deploy, metrics], false);
  expect(computer.linked()).toEqual([]);
  expect(computer.settings().disabledSkills).toEqual(["deploy"]);
});

it("turns off one team's skill when another's with the same name is turned on", () => {
  const computer = makeComputer();
  computer.turn([deploy, metrics], true);
  computer.turn([otherDeploy], true, WEB);
  expect(computer.linked()).toEqual([metrics.path, otherDeploy.path]);
  expect([computer.isOn(deploy, WEB), computer.isOn(otherDeploy, WEB)]).toEqual([false, true]);
});

it.each([
  { name: "one of your own", path: "/home/me/.claude/skills/mine", expected: true },
  {
    name: "one that you linked from elsewhere",
    path: "/home/me/.claude/skills/dotfiles",
    expected: true,
  },
  { name: "a linked one of a team", path: "/home/me/.claude/skills/deploy", expected: false },
  {
    name: "one whose link is gone by now",
    path: "/home/me/.claude/skills/unlinked",
    expected: false,
  },
  { name: "a team's, by where it really is", path: metrics.path, expected: false },
])("tells personal skills from a team's: $name", ({ path, expected }) => {
  const disk: SkillsOnDisk = {
    ...DISK,
    installed: [
      { path: "/home/me/.claude/skills/mine", target: "/home/me/.claude/skills/mine" },
      { path: "/home/me/.claude/skills/dotfiles", target: "/home/me/dotfiles/skills/dotfiles" },
      { path: "/home/me/.claude/skills/deploy", target: deploy.path },
    ],
  };
  const skill = {
    name: "any",
    description: undefined,
    source: "personal",
    agents: [ProviderInstanceId.make("claudeAgent")],
    paths: [`${path}/SKILL.md`],
    offInAgents: false,
  } as const;
  expect(isPersonal(disk, skill)).toBe(expected);
});
