import { type MarkedText, markedTextEnglish } from "@t3tools/client-runtime/errors";
import { request } from "@t3tools/client-runtime/rpc";
import { createEnvironmentQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { fileBasename, isSameOrInsideProjectPath } from "@t3tools/shared/path";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import { connectionAtomRuntime } from "~/connection/runtime";
import { isNewTeamSkill, NOTHING_SAVED, SAVED_SKILLS_FILE, SavedSkills } from "../savedSkills";
import { hasName } from "../skills";
import type { SkillsOnDisk, TeamFolder, TeamSkill } from "../teamSkills";

/** Goes up with every change, so that everything here is read again. */
export const skillsRevision = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel(`t3code-skills:revision:${environmentId}`)),
);
const refreshTrigger = ({ environmentId }: { readonly environmentId: EnvironmentId }) =>
  skillsRevision(environmentId);

class SavedSkillsUnreadableError extends Schema.TaggedError<SavedSkillsUnreadableError>()(
  "SavedSkillsUnreadableError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [msg`Can’t read ${{ file: SAVED_SKILLS_FILE }}.`];
  }
}

const decodeSavedSkills = Schema.decodeUnknownEffect(Schema.fromJsonString(SavedSkills));

export const readSavedSkills = request(WS_METHODS.projectsReadFile, {
  cwd: "/",
  relativePath: SAVED_SKILLS_FILE,
  allowMissing: true,
}).pipe(
  Effect.flatMap(({ exists, contents }) =>
    exists === false
      ? Effect.succeed(NOTHING_SAVED)
      : decodeSavedSkills(contents).pipe(
          Effect.mapError((cause) => new SavedSkillsUnreadableError({ cause })),
        ),
  ),
);

export const savedSkills = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "t3code-skills:saved",
  refreshTrigger,
  execute: (_: Record<string, never>) => readSavedSkills,
});

/** How many of the teams' skills are new. It only looks at their folders' names. */
export const newTeamSkillCount = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "t3code-skills:new-team-skills",
  refreshTrigger,
  execute: (_: Record<string, never>) =>
    readSavedSkills.pipe(
      Effect.flatMap((saved) =>
        Effect.forEach(
          saved.folders,
          ({ path }) =>
            findSkillFolders(path).pipe(
              Effect.map((found) =>
                found.filter((skill) => isNewTeamSkill(saved, path, fileBasename(skill))),
              ),
              Effect.catchTags({ ProjectSearchEntriesError: () => Effect.succeed([]) }),
            ),
          { concurrency: "unbounded" },
        ),
      ),
      Effect.map((folders) => folders.flat().length),
    ),
});

/**
 * Everything the Skills page needs from the machine's files. Nothing is kept from an earlier
 * visit, since the page goes by the first answer to say what's new.
 */
export const skillsOnDisk = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "t3code-skills:on-disk",
  idleTtlMs: 0,
  refreshTrigger,
  execute: Effect.fn("t3code-skills.readDisk")(function* (_: Record<string, never>) {
    const [saved, settings, { parentPath: home }] = yield* Effect.all(
      [readSavedSkills, request(WS_METHODS.serverGetSettings, {}), listFolder("~")],
      { concurrency: "unbounded" },
    );
    const [skillFolders, teamFolders] = yield* Effect.all(
      [
        // One after the other: of all links that are listed at the same time, T3 Code only looks at
        // two at once, and leaves out the rest.
        Effect.forEach(personalFolders(settings), listFolder),
        Effect.forEach(saved.folders, ({ path }) => readTeamFolder(path), {
          concurrency: "unbounded",
        }),
      ],
      { concurrency: "unbounded" },
    );
    const installed = yield* Effect.forEach(
      skillFolders.flatMap(({ entries }) => entries),
      ({ fullPath }) =>
        realPath(fullPath).pipe(Effect.map((target) => ({ path: fullPath, target }))),
      { concurrency: 16 },
    );
    return {
      saved,
      home,
      skillFolders: skillFolders.map(({ parentPath }) => parentPath),
      installed,
      teamFolders,
    } satisfies SkillsOnDisk;
  }),
});

/** A folder that someone may add for a team, by where it really is. */
export const teamFolder = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "t3code-skills:team-folder",
  // What isn't in it yet when it's added counts as new later.
  idleTtlMs: 0,
  execute: Effect.fn("t3code-skills.readFolder")(function* ({ path }: { readonly path: string }) {
    const [folder, home] = yield* Effect.all([realPath(path), realPath("~")], {
      concurrency: "unbounded",
    });
    // Looking through everything someone has would take long, and no team keeps its skills there.
    if (isSameOrInsideProjectPath(folder, home)) {
      return { path: folder, skills: [], problem: null } satisfies TeamFolder;
    }
    return yield* readTeamFolder(folder);
  }),
});

/** Each Claude account has a folder for personal skills. The other agents share one. */
function personalFolders({ providerInstances }: Pick<ServerSettings, "providerInstances">) {
  const instances = { claudeAgent: { driver: "claudeAgent" }, ...providerInstances };
  const claudeFolders = Object.values<{ driver: string; enabled?: boolean; config?: unknown }>(
    instances,
  )
    .filter(({ driver, enabled }) => driver === "claudeAgent" && enabled !== false)
    .map(({ config }) => (config as { homePath?: string } | undefined)?.homePath || "~/.claude");
  return [...new Set([...claudeFolders.map((folder) => `${folder}/skills`), "~/.agents/skills"])];
}

const listFolder = (folder: string) =>
  request(WS_METHODS.filesystemBrowse, { partialPath: `${folder}/` }).pipe(
    Effect.catchTags({
      FilesystemBrowseError: (error) =>
        error.pathMissing && error.parentPath !== undefined
          ? Effect.succeed({ parentPath: error.parentPath, entries: [] })
          : Effect.fail(error),
    }),
  );

/** Where a folder really is. T3 Code says so when it's asked to read the folder as a file. */
const realPath = (folder: string) =>
  request(WS_METHODS.projectsReadFile, { cwd: "/", relativePath: folder }).pipe(
    Effect.as(folder),
    Effect.catchTags({
      ProjectReadFileError: ({ failure, resolvedPath }) =>
        Effect.succeed((failure === "path_not_file" ? resolvedPath : undefined) ?? folder),
    }),
  );

const readTeamFolder = (path: string) =>
  findSkillFolders(path).pipe(
    Effect.flatMap((folders) => Effect.forEach(folders, readTeamSkill, { concurrency: 16 })),
    Effect.map((skills): TeamFolder => ({ path, skills, problem: null })),
    Effect.catchTags({
      ProjectSearchEntriesError: ({ failure }) =>
        Effect.succeed<TeamFolder>({
          path,
          skills: [],
          problem: failure === "workspace_root_not_found" ? "missing" : "unreadable",
        }),
    }),
  );

/** Every folder with a SKILL.md in it. Of two with the same name, the one closest to the top. */
const findSkillFolders = (folder: string) =>
  request(WS_METHODS.projectsSearchEntries, {
    cwd: folder,
    query: "SKILL.md",
    kind: "file",
    limit: 200,
  }).pipe(
    Effect.map(({ entries }) => {
      const depth = (path: string) => path.split("/").length;
      const found: Array<string> = [];
      for (const { path } of entries.toSorted((a, b) => depth(a.path) - depth(b.path))) {
        // linkSkills.sh gets one path a line.
        if (fileBasename(path) !== "SKILL.md" || path.includes("\n")) continue;
        const skill = `${folder}/${path}`.slice(0, -"/SKILL.md".length);
        if (!hasName(found.map(fileBasename), fileBasename(skill))) found.push(skill);
      }
      return found;
    }),
  );

const readTeamSkill = (path: string) =>
  request(WS_METHODS.projectsReadFile, { cwd: "/", relativePath: `${path}/SKILL.md` }).pipe(
    Effect.map(({ contents }) => contents),
    Effect.catchTags({ ProjectReadFileError: () => Effect.succeed("") }),
    Effect.map((contents): TeamSkill => {
      const folder = fileBasename(path);
      const name = headerValue(contents, "name") ?? folder;
      return {
        path,
        names: hasName([folder], name) ? [folder] : [folder, name],
        description: headerValue(contents, "description"),
      };
    }),
  );

/** One value from the lines between the `---` at the top of a SKILL.md. */
export function headerValue(contents: string, key: string): string | undefined {
  const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(contents)?.[1] ?? "";
  const lines = header.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (start === -1) return undefined;
  const length = lines.slice(start + 1).findIndex((line) => /^\S/.test(line));
  const value = lines
    .slice(start, length === -1 ? undefined : start + 1 + length)
    .map((line) => line.trim())
    .join(" ")
    .slice(key.length + 1)
    .trim();
  // Without a `>` or `|`, a # after a space starts a comment.
  const found =
    /^[>|][+-]?\s+(.*)$/.exec(value) ?? /^(?:"(.*?)"|'(.*?)'|(.*?))(?:\s#.*)?$/.exec(value);
  const text = found?.slice(1).find(Boolean);
  // Between quotes, YAML writes the same quote as \" or ''.
  if (value.startsWith('"')) return text?.replaceAll('\\"', '"');
  if (value.startsWith("'")) return text?.replaceAll("''", "'");
  return text;
}
