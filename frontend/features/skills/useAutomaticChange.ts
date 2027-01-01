import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useEffectEvent } from "react";

import { useAtomCommand } from "~/state/use-atom-command";
import { changeSkills } from "./machine/changeSkills";
import { type SkillsState, whatChanges } from "./savedSkills";

/** Makes a change as soon as there's something for it to do. */
export function useAutomaticChange({
  environmentId,
  state,
  change,
  about,
}: {
  readonly environmentId: EnvironmentId;
  /** Null while it has to wait. */
  readonly state: SkillsState | null;
  readonly change: (state: SkillsState) => SkillsState;
  /** What the change is about. One that failed is only tried again once this is different. */
  readonly about: string;
}) {
  const run = useAtomCommand(changeSkills);
  const { settings, saved } = state ? whatChanges(state, change(state)) : NOTHING_CHANGES;
  const dueFor =
    settings !== null || saved !== null ? JSON.stringify([environmentId, about]) : null;
  const makeChange = useEffectEvent(() => void run({ environmentId, input: change }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- agents report new skills on their own, and those are to be off right away
  useEffect(() => {
    if (dueFor !== null) makeChange();
  }, [dueFor]);
}

const NOTHING_CHANGES = { settings: null, saved: null };
