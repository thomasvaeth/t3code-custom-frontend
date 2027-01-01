import { EnvironmentSupervisor } from "@t3tools/client-runtime/connection";
import { createEnvironmentQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { connectionAtomRuntime } from "~/connection/runtime";
import { serverEnvironment } from "~/state/server";
import { heldScans, type SkillScan } from "../skills";

/** What some agents find in some folders. Every visit to the Skills page has them look again. */
export const skillScans = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "t3code-skills:scans",
  idleTtlMs: 0,
  execute: Effect.fn("t3code-skills.scan")(function* (
    {
      agents,
      folders,
    }: {
      readonly agents: ReadonlyArray<ProviderInstanceId>;
      readonly folders: ReadonlyArray<string>;
    },
    emit: (scans: ReadonlyArray<SkillScan>) => Effect.Effect<void>,
  ) {
    const registry = yield* AtomRegistry.AtomRegistry;
    const { target } = yield* EnvironmentSupervisor.EnvironmentSupervisor;
    const scans: Array<SkillScan> = [];
    const scan = (instanceId: ProviderInstanceId, cwd: string, fresh: boolean) =>
      serverEnvironment.refreshProviders
        .run(registry, {
          environmentId: target.environmentId,
          input: { instanceId, cwd, fresh },
        })
        .pipe(
          Effect.flatMap(({ providers }) => {
            const agent = providers.filter((provider) => provider.instanceId === instanceId);
            scans.push(...heldScans(agent, [cwd]));
            return emit([...scans]);
          }),
          // The others still have something to show.
          Effect.ignore,
        );
    yield* Effect.forEach(
      folders,
      (folder) =>
        Effect.gen(function* () {
          const [first, ...others] = agents;
          if (first === undefined) return;
          // T3 Code keeps what it found for a while. Asking one agent again drops it for all.
          yield* scan(first, folder, true);
          yield* Effect.forEach(others, (agent) => scan(agent, folder, false), {
            concurrency: "unbounded",
          });
        }),
      // T3 Code keeps what it found in the last 16 folders. With all projects at once, some would
      // be gone again before they're read.
      { concurrency: 4 },
    );
    return scans;
  }),
});
