import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import demogorgon from "./sprites/demogorgon.png";
import dustin from "./sprites/dustin.png";
import eddie from "./sprites/eddie.png";
import eleven from "./sprites/eleven.png";
import hopper from "./sprites/hopper.png";
import joyce from "./sprites/joyce.png";
import lucas from "./sprites/lucas.png";
import max from "./sprites/max.png";
import mike from "./sprites/mike.png";
import robin from "./sprites/robin.png";
import steve from "./sprites/steve.png";
import will from "./sprites/will.png";

/** Display order in Add agent. Only multi-frame sprites need a rule in avatars.module.css. */
export const AVATARS = {
  eleven: { label: msg("Eleven"), sprite: eleven },
  mike: { label: msg("Mike"), sprite: mike },
  will: { label: msg("Will"), sprite: will },

  dustin: { label: msg("Dustin"), sprite: dustin },
  lucas: { label: msg("Lucas"), sprite: lucas },
  max: { label: msg("Max"), sprite: max },

  steve: { label: msg("Steve"), sprite: steve },
  robin: { label: msg("Robin"), sprite: robin },
  eddie: { label: msg("Eddie"), sprite: eddie },

  hopper: { label: msg("Hopper"), sprite: hopper },
  joyce: { label: msg("Joyce"), sprite: joyce },
  demogorgon: { label: msg("Demogorgon"), sprite: demogorgon },
};

export type AvatarId = keyof typeof AVATARS;

export const AVATAR_IDS = Object.keys(AVATARS) as AvatarId[];

// For agents with no saved avatar, such as renamed threads. Adding or reordering entries would
// change the avatars those agents already show.
const FALLBACK_IDS = [
  "hopper",
  "steve",
  "robin",
  "eleven",
  "dustin",
  "mike",
  "lucas",
] as const satisfies readonly AvatarId[];

// A saved ID can name an avatar that no longer exists, so accept any string and check it on read.
const savedAvatarSchema = Schema.NullOr(Schema.String);
const isAvatarId = Schema.is(Schema.Literals(AVATAR_IDS));

function storageKey(ref: ScopedThreadRef) {
  return `t3code:persistent-agent-avatar:${scopedThreadKey(ref)}`;
}

function threadHash(threadId: string) {
  let hash = 0;
  for (const character of threadId) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return hash;
}

export function randomAvatar(): AvatarId {
  return AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]!;
}

export function saveAvatar(ref: ScopedThreadRef, avatar: AvatarId) {
  writeLocalStorageValue(storageKey(ref), avatar, null, savedAvatarSchema, { keepRejected: true });
}

export function useThreadAvatar(ref: ScopedThreadRef) {
  const [saved] = useLocalStorage(storageKey(ref), null, savedAvatarSchema);
  const hash = threadHash(ref.threadId);
  return {
    avatar: isAvatarId(saved) ? saved : FALLBACK_IDS[hash % FALLBACK_IDS.length]!,
    /** Offsets the animation so agents with the same avatar don't move in step. */
    phaseMs: hash % 7000,
  };
}
