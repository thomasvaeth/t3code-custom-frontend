import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { readLocalApi } from "~/localApi";
import { readThreadShell } from "~/state/entities";
import { moveBlocker } from "./moveBlocker";
import { useMoveSideChat } from "./useMoveSideChat";

/**
 * Opens the right-click menu of a side chat in the sidebar. Nothing can be added to T3 Code's own
 * menu for side chats, so this one starts with the same items.
 */
export function useSideChatMenu() {
  const gt = useGT();
  const moveSideChat = useMoveSideChat();
  return (
    event: MouseEvent,
    sideChatRef: ScopedThreadRef,
    parentRef: ScopedThreadRef,
    open: (place: "panel" | "main") => void,
  ) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    const canMove = moveBlocker(readThreadShell(sideChatRef), gt) === null;
    const items = [
      { id: "panel", label: gt`Open in side panel` },
      { id: "main", label: gt`Open in main view` },
      { id: "move", label: gt`Move to Threads`, separatorBefore: true, disabled: !canMove },
    ] as const;
    void api.contextMenu
      .show(items, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event))
      .then(
        (clicked) => {
          if (clicked === "move") void moveSideChat(sideChatRef, parentRef);
          else if (clicked) open(clicked);
        },
        () => undefined,
      );
  };
}
