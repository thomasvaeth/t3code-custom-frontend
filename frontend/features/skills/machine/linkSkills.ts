import { type MarkedText, markedTextEnglish } from "@t3tools/client-runtime/errors";
import { request, subscribe } from "@t3tools/client-runtime/rpc";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { msg } from "gt-react";

import { randomUUID } from "~/lib/utils";
import type { SavedSkills, SkillsChange } from "../savedSkills";
import script from "./linkSkills.sh?raw";

class LinkSkillsError extends Schema.TaggedError<LinkSkillsError>()("LinkSkillsError", {
  exitCode: Schema.NullOr(Schema.Int),
}) {
  /** The script finds this out before it changes anything. */
  get isNameTaken(): boolean {
    return this.exitCode === 2;
  }

  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      this.isNameTaken
        ? msg("Something in your own skills folders already has this name.")
        : msg("Your skills folders couldn’t be changed."),
    ];
  }
}

/** The script and what it should do. Null when there's nothing to do. */
export function linkScriptEnv({
  links,
  saved,
}: {
  readonly links?: SkillsChange["links"] | undefined;
  readonly saved?: SavedSkills | null | undefined;
}): Record<string, string> | null {
  const lines = [
    ...(links?.add ?? []).map((path) => `link ${path}`),
    ...(links?.remove ?? []).map((path) => `unlink ${path}`),
  ];
  if (links && lines.length > 0) {
    lines.push(...links.folders.map((path) => `dir ${path}`));
    lines.push(...links.teams.map((path) => `team ${path}`));
  }
  if (saved) lines.push(`save ${JSON.stringify(saved)}`);
  if (lines.length === 0) return null;
  // By whole characters, so that none is split between two variables.
  const parts = `${lines.join("\n")}\n`.match(/[\s\S]{1,4096}/gu) ?? [];
  return {
    T3CODE_SKILLS_SCRIPT: script,
    ...Object.fromEntries(parts.map((part, index) => [`T3CODE_SKILLS_${index}`, part])),
  };
}

/**
 * Runs linkSkills.sh in a terminal that nobody sees. That's how a page can change files outside a
 * project without a change to T3 Code's server. Returns when it started, by the server's clock.
 */
export const runLinkScript = Effect.fn("t3code-skills.runLinkScript")(function* (
  env: Record<string, string>,
) {
  const terminal = { threadId: "t3code-skills", terminalId: `skills-${randomUUID()}` };
  const { updatedAt } = yield* request(WS_METHODS.terminalOpen, {
    ...terminal,
    cwd: "/",
    // Without a HISTFILE, the command below stays out of ~/.bash_history.
    env: { ...env, T3CODE_TERMINAL_SHELL: "/bin/sh", HISTFILE: "" },
  });
  const exitCode = yield* request(WS_METHODS.terminalWrite, {
    ...terminal,
    data: 'exec sh -c "$T3CODE_SKILLS_SCRIPT"\r',
  }).pipe(
    Effect.andThen(
      subscribe(WS_METHODS.terminalObserve, terminal).pipe(
        Stream.map((event) => (event.type === "snapshot" ? event.snapshot : event)),
        Stream.filter((state) => ("status" in state ? state.status === "exited" : hasEnded(state))),
        Stream.map((state) => ("exitCode" in state ? state.exitCode : null)),
        Stream.runHead,
        Effect.timeoutOption("15 seconds"),
      ),
    ),
    Effect.map((ended) => Option.getOrNull(Option.flatten(ended))),
    Effect.ensuring(
      request(WS_METHODS.terminalClose, { ...terminal, deleteHistory: true }).pipe(Effect.ignore),
    ),
  );
  if (exitCode !== 0) return yield* new LinkSkillsError({ exitCode });
  return updatedAt;
});

const hasEnded = ({ type }: { readonly type: string }) =>
  type === "exited" || type === "error" || type === "closed";
