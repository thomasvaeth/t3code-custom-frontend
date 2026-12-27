import { useGT, useMessages } from "gt-react";
import { useId } from "react";

import { AVATAR_IDS, type AvatarId, AVATARS } from "./avatars";
import { PersistentAgentAvatar } from "./PersistentAgentAvatar";

export function AvatarPicker({
  avatar,
  onChange,
  disabled,
}: {
  readonly avatar: AvatarId;
  readonly onChange: (avatar: AvatarId) => void;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const groupId = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium">{gt`Avatar`}</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {AVATAR_IDS.map((id) => (
          <label key={id} className="relative min-w-0">
            <input
              className="peer sr-only"
              type="radio"
              name={groupId}
              value={id}
              checked={avatar === id}
              onChange={() => onChange(id)}
            />
            <span className="flex h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-border text-muted-foreground hover:bg-muted/50 peer-checked:border-ring peer-checked:bg-accent peer-checked:text-accent-foreground peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-ring peer-disabled:cursor-default peer-disabled:opacity-60">
              <PersistentAgentAvatar avatar={id} className="size-12 shrink-0" />
              <span className="w-full truncate px-1 text-center text-2xs">
                {messages(AVATARS[id].label)}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
