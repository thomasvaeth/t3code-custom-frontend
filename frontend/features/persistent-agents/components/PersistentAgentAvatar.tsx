import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { cn } from "~/lib/utils";
import { type AvatarId, AVATARS, useThreadAvatar } from "../avatars/avatars";
import styles from "../avatars/avatars.module.css";

export function PersistentAgentAvatar({
  avatar,
  className,
  phaseMs = 0,
}: {
  avatar: AvatarId;
  className?: string;
  /** How far into its animation to start. 0 keeps the avatar's own delay from the stylesheet. */
  phaseMs?: number;
}) {
  return (
    <img
      src={AVATARS[avatar].sprite}
      data-avatar={avatar}
      style={phaseMs ? { animationDelay: `-${phaseMs}ms` } : undefined}
      alt=""
      aria-hidden
      draggable={false}
      className={cn(styles["persistent-agent-sprite"], "block aspect-square w-full", className)}
    />
  );
}

export function PersistentAgentTileAvatar({ threadRef }: { threadRef: ScopedThreadRef }) {
  const { avatar, phaseMs } = useThreadAvatar(threadRef);
  return <PersistentAgentAvatar avatar={avatar} phaseMs={phaseMs} />;
}
