import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";

import {
  findSkills,
  isSkillOn,
  isSkillUsed,
  projectsThatDiffer,
  type SkillSettings,
  settingsPatch,
  switchSkills,
} from "./skills";

const WEB = ProjectId.make("web");
const API = ProjectId.make("api");
const NOTHING_OFF: SkillSettings = { disabledSkills: [], projectSettingsOverrides: {} };

it("keeps a project's own switch only while it differs from all the others", () => {
  const offInWeb = switchSkills(NOTHING_OFF, ["review"], false, [WEB]);
  expect(offInWeb.projectSettingsOverrides).toEqual({
    [WEB]: { disabledSkills: { review: true } },
  });
  expect([[], [WEB], [API]].map((ids) => isSkillOn(offInWeb, ["review"], ids))).toEqual([
    true,
    false,
    true,
  ]);
  expect(projectsThatDiffer(offInWeb, ["review"])).toEqual([WEB]);

  const onAgain = switchSkills(offInWeb, ["review"], true, [WEB]);
  expect(onAgain.projectSettingsOverrides).toEqual({ [WEB]: {} });
});

it("turns a skill on or off in every project from the page for all of them", () => {
  const onlyInWeb = switchSkills(
    switchSkills(NOTHING_OFF, ["review", "deploy"], false, []),
    ["review"],
    true,
    [WEB],
  );
  expect([[], [WEB], [API]].map((ids) => isSkillOn(onlyInWeb, ["review"], ids))).toEqual([
    false,
    true,
    false,
  ]);
  expect(isSkillUsed(onlyInWeb, ["review"])).toBe(true);
  expect(isSkillUsed(onlyInWeb, ["deploy"])).toBe(false);

  const off = switchSkills(onlyInWeb, ["review"], false, []);
  expect(isSkillUsed(off, ["review"])).toBe(false);
  expect(switchSkills(off, ["review"], true, []).disabledSkills).toEqual(["deploy"]);
});

it("knows a skill by its folder's name, by the one in its file, and in any letter case", () => {
  const settings: SkillSettings = {
    disabledSkills: ["Query Metrics"],
    projectSettingsOverrides: { [WEB]: { disabledSkills: { "QUERY-METRICS": false } } },
  };
  const names = ["query-metrics", "query metrics"];
  expect(isSkillOn(settings, names, [])).toBe(false);
  expect(isSkillOn(settings, names, [WEB])).toBe(true);
  expect(switchSkills(settings, names, true, [])).toEqual({
    disabledSkills: [],
    projectSettingsOverrides: { [WEB]: {} },
  });
});

it("sends T3 Code only what changed, with a project's other settings", () => {
  const before: SkillSettings = {
    disabledSkills: ["old"],
    projectSettingsOverrides: {
      [WEB]: { enableAgentBrowserAccess: false },
      [API]: { disabledSkills: { old: false } },
    },
  };
  expect(settingsPatch(before, switchSkills(before, ["review"], false, [WEB]))).toEqual({
    projectSettingsOverrides: {
      [WEB]: { enableAgentBrowserAccess: false, disabledSkills: { review: true } },
    },
  });
  expect(settingsPatch(before, switchSkills(before, ["old"], false, []))).toEqual({
    projectSettingsOverrides: { [API]: {} },
  });
  expect(settingsPatch(before, switchSkills(before, ["old"], false, [WEB]))).toBeNull();
  // A project's entry also goes again when its change is taken back.
  const added = switchSkills(NOTHING_OFF, ["review"], false, [WEB]);
  expect(settingsPatch(added, NOTHING_OFF)).toEqual({ projectSettingsOverrides: { [WEB]: {} } });
});

const CLAUDE = ProviderInstanceId.make("claudeAgent");
const CODEX = ProviderInstanceId.make("codex");
const OPENCODE = ProviderInstanceId.make("opencode");

const skill = (name: string, scope?: string, fields?: Partial<ServerProviderSkill>) => ({
  name,
  path: `/home/me/skills/${name}/SKILL.md`,
  ...(scope === undefined ? {} : { scope }),
  enabled: true,
  ...fields,
});

it.each([
  { name: "a repo's", found: skill("lint", "project"), inRepo: "repo", elsewhere: "personal" },
  {
    name: "a personal one",
    found: skill("review", "user"),
    inRepo: "personal",
    elsewhere: "personal",
  },
  {
    name: "Codex's own",
    found: skill("imagegen", "system"),
    inRepo: "built-in",
    elsewhere: "built-in",
  },
  {
    name: "a Claude account's",
    found: skill("anthropic-skills:pdf"),
    inRepo: "built-in",
    elsewhere: "built-in",
  },
  { name: "a plugin's", found: skill("figma:use", "user"), inRepo: "plugin", elsewhere: "plugin" },
  {
    name: "a repo's from an agent that doesn't say so",
    found: skill("lint", undefined, { path: "/code/web/.opencode/skills/lint/SKILL.md" }),
    inRepo: "repo",
    elsewhere: "personal",
  },
  {
    name: "a personal one from an agent that doesn't say so",
    found: skill("review"),
    inRepo: "personal",
    elsewhere: "personal",
  },
])("says where a skill comes from: $name", ({ found, inRepo, elsewhere }) => {
  const scan = { agent: OPENCODE, folder: "/code/web", skills: [found], complete: true };
  expect(findSkills([scan], { inRepo: true })[0]?.source).toBe(inRepo);
  expect(findSkills([scan], { inRepo: false })[0]?.source).toBe(elsewhere);
});

it("lists a skill once for all the agents that find it", () => {
  const scans = [
    {
      agent: CLAUDE,
      folder: "/home/me",
      skills: [
        skill("Review", "user", { enabled: false }),
        skill("old", "user", { enabled: false }),
      ],
      complete: true,
    },
    {
      agent: CODEX,
      folder: "/home/me",
      skills: [skill("review", "user", { description: "Reads a diff" })],
      complete: true,
    },
  ];
  expect(findSkills(scans, { inRepo: false })).toMatchObject([
    // Someone who turned it off in only one agent still gets a switch that works.
    { name: "Review", description: "Reads a diff", agents: [CLAUDE, CODEX], offInAgents: false },
    { name: "old", agents: [CLAUDE], offInAgents: true },
  ]);
});
