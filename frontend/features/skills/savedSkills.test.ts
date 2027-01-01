import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import {
  isNew,
  isNewTeamSkill,
  NOTHING_SAVED,
  type SkillPlace,
  type SkillsState,
  seeSkills,
  turnOffNewSkills,
} from "./savedSkills";
import { isSkillOn, switchSkills } from "./skills";

const CLAUDE = ProviderInstanceId.make("claudeAgent");
const CODEX = ProviderInstanceId.make("codex");
const WEB = ProjectId.make("web");
const FIRST_VISIT = "2026-03-18T08:00:00.000Z";

const PERSONAL: SkillPlace = { kind: "personal" };
const repo = (createdAt: string): SkillPlace => ({ kind: "repo", projectId: WEB, createdAt });
const OLD_REPO = repo("2026-01-01T00:00:00.000Z");

/** What agents found in a place, each skill by all of them. */
const found = (place: SkillPlace, names: ReadonlyArray<string>, agents = [CLAUDE]) => ({
  place,
  agents,
  skills: names.map((name) => ({ name, agents })),
});

const NOTHING: SkillsState = {
  saved: NOTHING_SAVED,
  settings: { disabledSkills: [], projectSettingsOverrides: {} },
};
/** The state after the page was opened for the first time. */
const visited = (...places: ReadonlyArray<ReturnType<typeof found>>) =>
  seeSkills(places, [], FIRST_VISIT)(NOTHING);

it("leaves everything alone until the page was opened once", () => {
  expect(turnOffNewSkills([found(PERSONAL, ["review"])])(NOTHING)).toEqual(NOTHING);
  for (const place of [PERSONAL, OLD_REPO]) {
    expect(isNew(NOTHING.saved, place, { name: "review", agents: [CLAUDE] })).toBe(false);
  }
  expect(visited(found(PERSONAL, ["review"])).settings).toEqual(NOTHING.settings);
});

it("turns off a skill that comes later, which stays new until the page shows it", () => {
  const later = [found(PERSONAL, ["review", "brand-new"])];
  const off = turnOffNewSkills(later)(visited(found(PERSONAL, ["review"])));
  expect(off.settings.disabledSkills).toEqual(["brand-new"]);
  const brandNew = { name: "brand-new", agents: [CLAUDE] };
  expect(isNew(off.saved, PERSONAL, brandNew)).toBe(true);

  const seen = seeSkills(later, [])(off);
  expect(isNew(seen.saved, PERSONAL, brandNew)).toBe(false);
  expect(seen.settings.disabledSkills).toEqual(["brand-new"]);
  // Once it's switched on, nothing turns it off again.
  const settings = switchSkills(seen.settings, ["brand-new"], true, []);
  expect(turnOffNewSkills(later)({ ...seen, settings }).settings.disabledSkills).toEqual([]);
});

it("doesn't call the skills new that another agent finds on its first look", () => {
  const withCodex = [found(PERSONAL, ["review", "standup"], [CODEX])];
  const looked = turnOffNewSkills(withCodex)(visited(found(PERSONAL, ["review"])));
  expect(looked.settings.disabledSkills).toEqual([]);
  // It knows its way around from then on.
  const later = [found(PERSONAL, ["review", "standup", "brand-new"], [CODEX])];
  expect(turnOffNewSkills(later)(looked).settings.disabledSkills).toEqual(["brand-new"]);
});

it("turns off a repo's new skills in that project only", () => {
  const later = turnOffNewSkills([found(OLD_REPO, ["lint", "release"])]);
  const { settings } = later(visited(found(OLD_REPO, ["lint"])));
  expect(settings.disabledSkills).toEqual([]);
  expect(isSkillOn(settings, ["lint"], [WEB])).toBe(true);
  expect(isSkillOn(settings, ["release"], [WEB])).toBe(false);
});

it("turns off everything in a project that was added later", () => {
  const firstLook = (createdAt: string) =>
    turnOffNewSkills([found(repo(createdAt), ["lint"])])(visited()).settings;
  expect(isSkillOn(firstLook("2026-03-19T08:00:00.000Z"), ["lint"], [WEB])).toBe(false);
  expect(isSkillOn(firstLook("2026-03-17T08:00:00.000Z"), ["lint"], [WEB])).toBe(true);
});

it("keeps a team's skill on once agents find it with the personal ones", () => {
  const folder = "/home/me/acme/kit";
  const start = visited(found(PERSONAL, []));
  const saved = { ...start.saved, folders: [{ path: folder, known: ["deploy"] }] };
  expect(isNewTeamSkill(saved, folder, "deploy")).toBe(false);
  expect(isNewTeamSkill(saved, folder, "metrics")).toBe(true);

  const linked = [found(PERSONAL, ["deploy"])];
  expect(turnOffNewSkills(linked)({ ...start, saved }).settings.disabledSkills).toEqual([]);

  const pulled = [{ path: folder, skills: [{ names: ["deploy"] }, { names: ["metrics"] }] }];
  const seen = seeSkills([], pulled)({ ...start, saved });
  expect(isNewTeamSkill(seen.saved, folder, "metrics")).toBe(false);
  expect(seen.settings.disabledSkills).toEqual([]);
});
