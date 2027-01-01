import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { FilesystemBrowseError } from "@t3tools/contracts/filesystem";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Command,
} from "@t3tools/contracts/orchestrationV2";
import { ProjectReadFileError, ProjectSearchEntriesError } from "@t3tools/contracts/project";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerProviderWorkspaceSnapshot } from "@t3tools/contracts/server";
import { ServerSettings, type ServerSettingsPatch } from "@t3tools/contracts/settings";
import { fileBasename, isSameOrInsideProjectPath } from "@t3tools/shared/path";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  answerRpc,
  CLAUDE_PROVIDER,
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  type FakeThread,
  installFakeEnvironment,
} from "../../../../test/fakeEnvironment";
import { changeSkills, skillsChangedAt } from "./machine/changeSkills";
import { skillsOnDisk } from "./machine/skillFiles";

const HOME = "/home/me";
const fullPath = (path: string) => path.replace(/^~(?=\/|$)/, HOME).replace(/\/$/, "");
const parentFolder = (path: string) => path.slice(0, path.lastIndexOf("/"));

const DEFAULT_SETTINGS = Schema.decodeSync(ServerSettings)({});
const encodeSettings = Schema.encodeSync(ServerSettings);

const PROVIDERS = [CLAUDE_PROVIDER, CODEX_PROVIDER];
const SKILL_FOLDERS: Record<string, string> = {
  claudeAgent: ".claude/skills",
  codex: ".agents/skills",
};

// One clock for all computers, because the app remembers from test to test when links last changed.
let clock = Date.parse("2026-03-18T08:00:00.000Z");
const now = () => new Date((clock += 1_000)).toISOString();

/**
 * A computer for tests, with skills, links, and settings in memory. It answers like T3 Code's
 * server, and does what linkSkills.sh would do. The script itself has tests of its own.
 */
export function fakeMachine(
  skills: ReadonlyArray<string>,
  { threads = [] }: { readonly threads?: ReadonlyArray<FakeThread> } = {},
) {
  // Or a change in an earlier test would restart agents in this one.
  appAtomRegistry.set(skillsChangedAt(ENVIRONMENT_ID), 0);
  const stack = new DisposableStack();
  const folders = new Set(skills.map(fullPath));
  const links = new Map<string, string>();
  const files = new Set<string>();
  const pulls = new Map<string, () => void>();
  const commands: string[] = [];
  const servers = new Set<string>();
  const slowFolders = new Set<string>();
  let settings = DEFAULT_SETTINGS;
  let savedSkills: string | undefined;
  let terminalEnv: Record<string, string> = {};
  let exitCode: number | null = null;
  let listings = 0;

  // What agents found goes into T3 Code's config, one snapshot for each agent and folder.
  const snapshots = new Map<
    string,
    Pick<ServerProviderWorkspaceSnapshot, "cwd" | "checkedAt" | "slashCommands" | "skills"> & {
      readonly instanceId: string;
    }
  >();
  const providers = () =>
    PROVIDERS.map((provider) => ({
      ...provider,
      workspaceSnapshots: [...snapshots.values()].filter(
        ({ instanceId }) => instanceId === provider.instanceId,
      ),
    }));
  const install = () =>
    installFakeEnvironment(threads, {
      providers: providers(),
      settings: encodeSettings(settings),
    });
  stack.use(install());

  const isIn = (folder: string) => (path: string) => path.startsWith(`${folder}/`);
  const everything = () => [...folders, ...links.keys()];
  const exists = (folder: string) => folder === HOME || everything().some(isIn(folder));

  const answers: Record<string, (input: never) => unknown> = {
    [WS_METHODS.serverGetSettings]: () => Effect.sync(() => settings),
    [WS_METHODS.serverUpdateSettings]: ({ patch }: { readonly patch: ServerSettingsPatch }) =>
      Effect.sync(() => {
        settings = applyServerSettingsPatch(settings, patch);
        install();
        return settings;
      }),
    [WS_METHODS.projectsReadFile]: ({ relativePath }: { readonly relativePath: string }) =>
      Effect.suspend(() => {
        const path = fullPath(relativePath);
        const file = (contents: string | undefined) => ({
          relativePath,
          contents: contents ?? "",
          byteLength: contents?.length ?? 0,
          truncated: false,
          exists: contents !== undefined,
        });
        if (path.endsWith("/skills.json")) return Effect.succeed(file(savedSkills));
        if (path.endsWith("/SKILL.md")) {
          const name = fileBasename(parentFolder(path));
          return Effect.succeed(file(`---\nname: ${name}\ndescription: About ${name}\n---\n`));
        }
        const resolvedPath = links.get(path) ?? path;
        return Effect.fail(
          new ProjectReadFileError({
            cwd: "/",
            relativePath,
            failure: "path_not_file",
            resolvedPath,
          }),
        );
      }),
    [WS_METHODS.filesystemBrowse]: Effect.fn("fakeMachine.browse")(function* ({
      partialPath,
    }: {
      readonly partialPath: string;
    }) {
      const parentPath = fullPath(partialPath);
      if (!exists(parentPath)) {
        return yield* new FilesystemBrowseError({
          partialPath,
          failure: "read_directory_failed",
          parentPath,
          pathMissing: true,
        });
      }
      // T3 Code looks at two links at once, for all folders that it lists, and skips the others.
      const isBusy = listings++ > 0;
      yield* Effect.sleep("10 millis").pipe(Effect.ensuring(Effect.sync(() => listings--)));
      const names = everything()
        .filter((path) => isIn(parentPath)(path) && !(isBusy && links.has(path)))
        .map((path) => path.slice(parentPath.length + 1).split("/")[0]!);
      return {
        parentPath,
        entries: [...new Set(names)].map((name) => ({ name, fullPath: `${parentPath}/${name}` })),
      };
    }),
    [WS_METHODS.projectsSearchEntries]: ({ cwd, limit }: { cwd: string; limit: number }) =>
      Effect.suspend(() =>
        exists(cwd)
          ? Effect.succeed({
              entries: [...folders].filter(isIn(cwd)).map((path) => ({
                path: `${path.slice(cwd.length + 1)}/SKILL.md`,
                kind: "file",
              })),
              truncated: false,
            })
          : Effect.fail(
              new ProjectSearchEntriesError({
                cwd,
                queryLength: 8,
                limit,
                failure: "workspace_root_not_found",
              }),
            ),
      ),
    [WS_METHODS.serverRefreshProviders]: ({
      instanceId,
      cwd,
    }: {
      readonly instanceId: string;
      readonly cwd: string;
    }) =>
      Effect.suspend(() => {
        if (slowFolders.has(cwd)) return Effect.never;
        const skillsIn = (parent: string, scope: string) =>
          everything()
            .filter((path) => parentFolder(path) === `${parent}/${SKILL_FOLDERS[instanceId]}`)
            .map((path) => {
              const name = fileBasename(path);
              // Codex says where a linked skill really is.
              const folder = instanceId === "codex" ? (links.get(path) ?? path) : path;
              return {
                name,
                path: `${folder}/SKILL.md`,
                description: `About ${name}`,
                scope,
                enabled: true,
              };
            });
        const found = [
          ...skillsIn(HOME, "user"),
          ...(cwd === HOME ? [] : skillsIn(cwd, "project")),
        ];
        snapshots.set(`${instanceId} ${cwd}`, {
          instanceId,
          cwd,
          checkedAt: now(),
          // Claude has a command for each skill as well.
          slashCommands: instanceId === "claudeAgent" ? found.map(({ name }) => ({ name })) : [],
          skills: found,
        });
        install();
        return Effect.succeed({ providers: providers() });
      }),
    [WS_METHODS.vcsPull]: ({ cwd }: { readonly cwd: string }) =>
      Effect.sync(() => {
        pulls.get(cwd)?.();
        return { status: "pulled", refName: "main", upstreamRef: "origin/main" };
      }),
    [WS_METHODS.terminalOpen]: ({ env }: { readonly env: Record<string, string> }) =>
      Effect.sync(() => {
        terminalEnv = env;
        return { updatedAt: now() };
      }),
    [WS_METHODS.terminalWrite]: ({ data }: { readonly data: string }) =>
      Effect.sync(() => {
        exitCode = data === 'exec sh -c "$T3CODE_SKILLS_SCRIPT"\r' ? link(terminalEnv) : null;
      }),
    [WS_METHODS.terminalObserve]: () =>
      Stream.sync(() => ({ type: "snapshot", snapshot: { status: "exited", exitCode } })),
    [WS_METHODS.terminalClose]: () => Effect.void,
    [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: ({ type }: OrchestrationV2Command) =>
      Effect.sync(() => ({ sequence: commands.push(type) })),
    // T3 Code asks for this before it restarts an agent, and a message mustn't get ahead of that.
    [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: () =>
      Effect.succeed({ providerSessions: [{ id: "session" }] }).pipe(Effect.delay("300 millis")),
    [WS_METHODS.subscribeDiscoveredLocalServers]: () =>
      Stream.sync(() => ({
        servers: [...servers].map((threadId) => ({ agent: { threadId } })),
      })).pipe(Stream.concat(Stream.never)),
  };
  for (const [method, answer] of Object.entries(answers)) stack.use(answerRpc(method, answer));

  function link({ T3CODE_SKILLS_SCRIPT: _script, ...env }: Record<string, string>): number {
    const lines = Object.entries(env)
      .filter(([name]) => name.startsWith("T3CODE_SKILLS_"))
      .map(([, part]) => part)
      .join("")
      .split("\n");
    const all = (word: string) =>
      lines
        .filter((line) => line.startsWith(`${word} `))
        .map((line) => line.slice(word.length + 1));
    const added = all("dir").flatMap((dir) =>
      all("link").map((skill) => [`${dir}/${fileBasename(skill)}`, skill] as const),
    );
    if (added.some(([path]) => folders.has(path) || files.has(path))) return 2;
    for (const [path, target] of links) {
      if (all("unlink").some((gone) => isSameOrInsideProjectPath(gone, target))) links.delete(path);
    }
    for (const [path, target] of added) links.set(path, target);
    savedSkills = all("save")[0] ?? savedSkills;
    return 0;
  }

  const shortPath = (path: string) => path.replace(HOME, "~");
  return {
    settings: () => settings,
    saved: () => JSON.parse(savedSkills ?? "null"),
    /** What each link leads to. */
    links: () =>
      Object.fromEntries([...links].map(([path, target]) => [shortPath(path), shortPath(target)])),
    /** What T3 Code's server was told to do with chats. */
    commands: () => commands,
    /** The chats whose agent has a dev server running. */
    servers,
    /** Agents don't finish looking there while it's in here. */
    slowFolders,
    addSkill: (path: string) => void folders.add(fullPath(path)),
    addLink: (path: string, target: string) => void links.set(fullPath(path), fullPath(target)),
    /** T3 Code lists folders only, so the page can't see it. */
    addFile: (path: string) => void files.add(fullPath(path)),
    onPull: (folder: string, pull: () => void) => void pulls.set(fullPath(folder), pull),
    /** Waits for everything that's still being changed or read, or it'd hold up the next test. */
    async [Symbol.asyncDispose]() {
      const nothing = { environmentId: ENVIRONMENT_ID, input: () => ({}) };
      await runAtomCommand(appAtomRegistry, changeSkills, nothing);
      const disk = skillsOnDisk({ environmentId: ENVIRONMENT_ID, input: {} });
      await executeAtomQuery(appAtomRegistry, disk);
      stack.dispose();
    },
  };
}
