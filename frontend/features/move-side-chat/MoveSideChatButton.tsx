import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { MessageSquareShareIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useQuietThreadShell } from "~/state/entities";
import { moveBlocker } from "./moveBlocker";
import { useMoveSideChat } from "./useMoveSideChat";

export function MoveSideChatButton({
  sideChatRef,
  panelRef,
}: {
  readonly sideChatRef: ScopedThreadRef;
  /** The thread whose right panel has the tab. */
  readonly panelRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const moveSideChat = useMoveSideChat();
  const blocker = moveBlocker(useQuietThreadShell(sideChatRef), gt);
  const label = gt`Move to Threads`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          aria-disabled={blocker !== null}
          onClick={() => void moveSideChat(sideChatRef, panelRef)}
        >
          <MessageSquareShareIcon />
        </Button>
      }
      label={
        blocker ? (
          <>
            <span className="block font-medium">{label}</span>
            <span className="block text-muted-foreground">{blocker}</span>
          </>
        ) : (
          label
        )
      }
      side="bottom"
    />
  );
}
