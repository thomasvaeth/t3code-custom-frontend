import { request } from "@t3tools/client-runtime/rpc";
import { createEnvironmentCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Stream from "effect/Stream";

import { connectionAtomRuntime } from "~/connection/runtime";
import { serverEnvironment } from "~/state/server";
import { type SkillsChange, type SkillsState, whatChanges } from "../savedSkills";
import { settingsPatch } from "../skills";
import { linkScriptEnv, runLinkScript } from "./linkSkills";
import { readSavedSkills, skillsRevision } from "./skillFiles";

/** When links last changed, by the server's clock. What agents found before then is out of date. */
export const skillsLinkedAt = Atom.family((environmentId: EnvironmentId) =>
  Atom.make<string | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel(`t3code-skills:linked-at:${environmentId}`),
  ),
);

/** When a switch or link last changed, by this computer's clock. */
export const skillsChangedAt = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel(`t3code-skills:changed-at:${environmentId}`)),
);

/** Makes one change to the skills of a machine, from what is saved there at that moment. */
export const changeSkills = createEnvironmentCommand(connectionAtomRuntime, {
  label: "t3code-skills:change",
  concurrency: {
    mode: "serial",
    key: ({ environmentId }: { readonly environmentId: EnvironmentId }) => environmentId,
  },
  execute: Effect.fn("t3code-skills.change")(
    function* (
      change: (state: SkillsState) => SkillsChange,
      registry: AtomRegistry.AtomRegistry,
      environmentId: EnvironmentId,
    ) {
      const [saved, settings] = yield* Effect.all(
        [readSavedSkills, request(WS_METHODS.serverGetSettings, {})],
        { concurrency: "unbounded" },
      );
      const next = change({ saved, settings });
      const changed = whatChanges({ saved, settings }, next);
      const updateSettings = (patch: ServerSettingsPatch) =>
        serverEnvironment.updateSettings.run(registry, { environmentId, input: { patch } });
      if (changed.settings !== null) {
        const settingsAtom = serverEnvironment.settingsValueAtom(environmentId);
        const shown = registry.get(settingsAtom);
        yield* updateSettings(changed.settings);
        // The app hears about it a moment later. Until then, a switch would jump back.
        yield* AtomRegistry.toStream(registry, settingsAtom).pipe(
          Stream.filter((current) => current !== shown),
          Stream.runHead,
          Effect.timeoutOption("1 second"),
        );
        registry.set(skillsChangedAt(environmentId), yield* Clock.currentTimeMillis);
      }
      const env = linkScriptEnv({ links: next.links, saved: changed.saved });
      if (env === null) return;
      const startedAt = yield* runLinkScript(env).pipe(
        Effect.tapErrorTag("LinkSkillsError", ({ isNameTaken }) => {
          // Or a skill of the same name somewhere else would stay on.
          const back = isNameTaken ? settingsPatch(next.settings ?? settings, settings) : null;
          return back === null ? Effect.void : updateSettings(back);
        }),
      );
      if (next.links === undefined) return;
      registry.set(skillsLinkedAt(environmentId), startedAt);
      registry.set(skillsChangedAt(environmentId), yield* Clock.currentTimeMillis);
    },
    (effect, _, registry, environmentId) =>
      Effect.ensuring(
        effect,
        Effect.sync(() => registry.update(skillsRevision(environmentId), (count) => count + 1)),
      ),
  ),
});
