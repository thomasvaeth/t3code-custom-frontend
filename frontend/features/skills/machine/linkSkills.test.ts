/* oxlint-disable effecttsgo/node-builtin-import -- runs a shell script on real folders. */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
/* oxlint-enable effecttsgo/node-builtin-import */

import { expect, it } from "vite-plus/test";

import { NOTHING_SAVED, type SkillsChange } from "../savedSkills";
import { linkScriptEnv } from "./linkSkills";

/** A home folder of its own, which the system clears away with its other temporary files. */
function makeHome() {
  const home = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3code-skills-")),
  );
  const path = (name: string) => NodePath.join(home, name);
  const makeFolder = (name: string) => {
    NodeFS.mkdirSync(path(name), { recursive: true });
    return path(name);
  };
  // Nothing here can delete a file: this `rm` moves what it's given into `removed`, if that's there.
  NodeFS.writeFileSync(
    NodePath.join(makeFolder("bin"), "rm"),
    '#!/bin/sh\nfolder=$(mktemp -d "$HOME/removed/XXXXXX") && exec mv "$1" "$folder/"\n',
    { mode: 0o755 },
  );
  makeFolder("removed");
  const folders = [path(".claude/skills"), path(".agents/skills")];
  return {
    path,
    makeFolder,
    move: (from: string, to: string) => NodeFS.renameSync(path(from), path(to)),
    link: (name: string, target: string) => NodeFS.symlinkSync(target, path(name)),
    /** What agents find in each folder, and where it leads. */
    list: () =>
      folders.map((folder) =>
        Object.fromEntries(
          (NodeFS.existsSync(folder) ? NodeFS.readdirSync(folder) : []).map((name) => {
            const entry = NodePath.join(folder, name);
            const isLink = NodeFS.lstatSync(entry).isSymbolicLink();
            return [name, isLink ? NodeFS.readlinkSync(entry).replace(home, "~") : "folder"];
          }),
        ),
      ),
    saved: () => {
      const file = path(".config/t3code-custom-frontend/skills.json");
      return NodeFS.existsSync(file) ? JSON.parse(NodeFS.readFileSync(file, "utf8")) : null;
    },
    /** Runs the script as T3 Code's terminal does, and returns its exit code. */
    run: ({
      add = [],
      remove = [],
      saved,
    }: Partial<SkillsChange["links"] & Pick<SkillsChange, "saved">>) => {
      const teams = [path("acme/kit"), path("acme/mobile")];
      const env = linkScriptEnv({ links: { folders, teams, add, remove }, saved })!;
      return NodeChildProcess.spawnSync("/bin/sh", ["-c", 'exec sh -c "$T3CODE_SKILLS_SCRIPT"'], {
        env: { ...env, HOME: home, PATH: `${path("bin")}:/usr/bin:/bin` },
      }).status;
    },
  };
}

it("links a skill wherever agents look, and saves the list", () => {
  const home = makeHome();
  const skill = home.makeFolder("Team’s “tool $HOME” kit/skills/query-metrics");
  home.makeFolder(".claude/skills/mine");
  const saved = {
    ...NOTHING_SAVED,
    folders: [{ path: home.path("Team’s “tool $HOME” kit"), known: ["it's", '"\\n"', "🛒"] }],
  };

  expect(home.run({ add: [skill], saved })).toBe(0);
  const target = "~/Team’s “tool $HOME” kit/skills/query-metrics";
  expect(home.list()).toEqual([
    { mine: "folder", "query-metrics": target },
    { "query-metrics": target },
  ]);
  expect(home.saved()).toEqual(saved);
  // Doing it again changes nothing.
  expect(home.run({ add: [skill], saved })).toBe(0);
  expect(home.list()[1]).toEqual({ "query-metrics": target });
});

it("removes only the links into what was turned off", () => {
  const home = makeHome();
  home.makeFolder("acme/kit/skills/by-hand");
  home.makeFolder("acme/kit-2/skills/other-team");
  home.makeFolder("acme/kit\n");
  home.makeFolder("notes");
  NodeFS.writeFileSync(home.path("notes/mine.md"), "");
  home.link("acme/kit/notes", home.path("notes"));
  home.link("acme/moved", home.path("notes"));
  home.makeFolder(".claude/skills/kit");
  home.link(".claude/skills/by-hand", "../../acme/kit/skills/by-hand");
  home.link(".claude/skills/gone", home.path("acme/kit/skills/gone"));
  home.link(".claude/skills/gone-elsewhere", `${home.path("acme/kit")}/../elsewhere/gone`);
  home.link(".claude/skills/mine.md", home.path("acme/moved/mine.md"));
  home.link(".claude/skills/newline", home.path("acme/kit\n"));
  home.link(".claude/skills/other-team", home.path("acme/kit-2/skills/other-team"));
  home.link(".claude/skills/planned", home.path("acme/kit/notes/planned"));

  expect(home.run({ remove: [home.path("acme/kit"), home.path("acme/moved")] })).toBe(0);
  expect(home.list()).toEqual([
    {
      kit: "folder",
      "gone-elsewhere": "~/acme/kit/../elsewhere/gone",
      "mine.md": "~/acme/moved/mine.md",
      newline: "~/acme/kit\n",
      "other-team": "~/acme/kit-2/skills/other-team",
      planned: "~/acme/kit/notes/planned",
    },
    {},
  ]);
});

it("leaves a repo's own links alone when its whole folder is linked", () => {
  const home = makeHome();
  home.makeFolder("acme/kit/skills/deploy");
  home.link("acme/kit/skills/release", "deploy");
  home.makeFolder(".claude");
  home.link(".claude/skills", home.path("acme/kit/skills"));
  const other = home.makeFolder("acme/mobile/skills/other-team");

  expect(home.run({ add: [other] })).toBe(0);
  expect(home.list()[0]).toMatchObject({ "other-team": "~/acme/mobile/skills/other-team" });
  expect(home.run({ remove: [home.path("acme/kit"), home.path("acme/mobile")] })).toBe(0);
  expect(home.list()[0]).toEqual({ deploy: "folder", release: "deploy" });
});

it("forgets a folder only once its links are gone", () => {
  const home = makeHome();
  const kit = home.path("acme/kit");
  const skill = home.makeFolder("acme/kit/skills/deploy");
  expect(
    home.run({ add: [skill], saved: { ...NOTHING_SAVED, folders: [{ path: kit, known: [] }] } }),
  ).toBe(0);

  home.move("removed", "elsewhere");
  expect(home.run({ remove: [kit], saved: NOTHING_SAVED })).toBe(1);
  expect(home.saved().folders).toEqual([{ path: kit, known: [] }]);
  // Doing it again puts it right.
  home.move("elsewhere", "removed");
  expect(home.run({ remove: [kit], saved: NOTHING_SAVED })).toBe(0);
  expect(home.list()).toEqual([{}, {}]);
  expect(home.saved()).toEqual(NOTHING_SAVED);
});

it("links a skill again that moved in its repo, but leaves other dead links alone", () => {
  const home = makeHome();
  const deploy = home.makeFolder("acme/kit/skills/ops/deploy");
  const release = home.makeFolder("acme/kit/skills/release");
  home.makeFolder(".claude/skills");
  home.link(".claude/skills/deploy", home.path("acme/kit/skills/deploy"));
  home.link(".claude/skills/release", home.path("acme/old-kit/skills/release"));

  expect(home.run({ add: [deploy] })).toBe(0);
  expect(home.list()[0]).toMatchObject({ deploy: "~/acme/kit/skills/ops/deploy" });
  expect(home.run({ add: [release] })).toBe(2);
  expect(home.list()[0]).toMatchObject({ release: "~/acme/old-kit/skills/release" });
});

it("changes nothing when something of your own has the name", () => {
  const home = makeHome();
  const skill = home.makeFolder("acme/kit/skills/review");
  const old = home.makeFolder("acme/kit/skills/old");
  home.makeFolder(".agents/skills/review");
  home.makeFolder(".claude/skills");
  home.link(".claude/skills/old", old);

  expect(home.run({ add: [skill], remove: [old], saved: NOTHING_SAVED })).toBe(2);
  expect(home.list()).toEqual([{ old: "~/acme/kit/skills/old" }, { review: "folder" }]);
  expect(home.saved()).toBeNull();
});

it("puts one team's skill in the place of another's", () => {
  const home = makeHome();
  const first = home.makeFolder("acme/kit/skills/deploy");
  const second = home.makeFolder("acme/mobile/skills/deploy");

  expect(home.run({ add: [first] })).toBe(0);
  expect(home.run({ add: [second], remove: [first] })).toBe(0);
  const links = { deploy: "~/acme/mobile/skills/deploy" };
  expect(home.list()).toEqual([links, links]);
});

it("takes more than one variable of a terminal holds", () => {
  const home = makeHome();
  // An emoji counts as two characters. In one of these, every cut would be in the middle of one.
  const known = ["🛒".repeat(4_096), "🛒".repeat(4_096)];
  const saved = { ...NOTHING_SAVED, folders: [{ path: home.path("acme/kit"), known }] };

  expect(home.run({ saved })).toBe(0);
  expect(home.saved()).toEqual(saved);
  // T3 Code turns down anything longer.
  for (const value of Object.values(linkScriptEnv({ saved })!)) {
    expect(value.length).toBeLessThanOrEqual(8_192);
  }
});
