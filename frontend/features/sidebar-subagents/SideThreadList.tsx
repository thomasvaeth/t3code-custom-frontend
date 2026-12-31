import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { part, plural, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, MessagesSquareIcon } from "lucide-react";

import { threadRelationshipStatusLabel } from "~/components/chat/ThreadRelationshipIcon";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useSideThreadTrigger } from "~/hooks/useSideThreadTrigger";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { useSideChatMenu } from "../move-side-chat";
import { BranchItem } from "./BranchItem";
import type { SideThreads } from "./sideThreads";
import { SideThreadStatusIcon } from "./SideThreadStatusIcon";

/**
 * How many rows a list starts with for the side chats and their subagents, and again for the
 * thread's own subagents. Taken from the top, so that no row is without the one that started it.
 */
const FIRST_ROWS = 5;

const ROW_CLASS_NAME =
  "flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md ps-1 pe-1.5 text-start text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
// T3 Code's own row colors wouldn't show on the background of an open thread, which these are on.
const IDLE_ROW_CLASS_NAME =
  "text-sidebar-muted-foreground hover:bg-sidebar-foreground/6 hover:text-sidebar-foreground";
const OPEN_ROW_CLASS_NAME =
  "bg-sidebar-foreground/10 text-sidebar-foreground forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2";

/** The side chats and subagents of one thread, listed inside its row in the sidebar. */
export function SideThreadList({
  id,
  parentRef,
  parentTitle,
  parentIsOpen,
  sideChats,
  subagents,
  showsAll,
  onShowAllChange,
  onThreadActivate,
  className,
}: SideThreads & {
  readonly id: string;
  readonly parentRef: ScopedThreadRef;
  readonly parentTitle: string;
  readonly parentIsOpen: boolean;
  readonly showsAll: boolean;
  readonly onShowAllChange: (showsAll: boolean) => void;
  readonly onThreadActivate: (threadRef: ScopedThreadRef) => void;
  readonly className: string;
}) {
  const gt = useGT();
  const messages = useMessages();
  const sideThreadTrigger = useSideThreadTrigger();
  const showSideChatMenu = useSideChatMenu();
  const openRef = useThreadRouteRef();
  const openKey = openRef && scopedThreadKey(openRef);
  // By default, T3 Code opens these in the right panel next to the open thread.
  const panelKey = useRightPanelStore(({ byThreadKey }) => {
    const surface = selectActiveRightPanelSurface(byThreadKey, openRef);
    return openRef && surface?.kind === "thread"
      ? scopedThreadKey({ ...openRef, threadId: surface.threadId })
      : null;
  });
  const parentKey = scopedThreadKey(parentRef);
  const first = [...sideChats.slice(0, FIRST_ROWS), ...subagents.slice(0, FIRST_ROWS)];
  const all = [...sideChats, ...subagents];
  const hiddenCount = all.length - first.length;
  const shown = showsAll ? all : first;
  const levels = shown.map(({ depth }) => depth);
  if (hiddenCount > 0) levels.push(0);
  return (
    <ul
      id={id}
      aria-label={gt`Subagents and side chats of ${{ threadTitle: parentTitle }}`}
      className={cn("me-1.5 mb-1.5", className)}
      // The row around the list starts a drag on press.
      onPointerDown={(event) => event.stopPropagation()}
    >
      {shown.map(({ threadId, kind, title, status, active, request, result }, index) => {
        const threadRef = { ...parentRef, threadId };
        const key = scopedThreadKey(threadRef);
        const isSideChat = kind === "side-chat";
        const statusLabel =
          request === "approval"
            ? gt`Needs approval`
            : request === "user_input"
              ? gt`Needs input`
              : result === "limited"
                ? gt({ context: "thread status: usage limited" })`Limited`
                : result === "done"
                  ? gt`Done · Unread`
                  : threadRelationshipStatusLabel(status, messages);
        const description = isSideChat ? gt`Side chat · ${{ status: statusLabel }}` : statusLabel;
        const statusIcon = (
          <SideThreadStatusIcon status={status} request={request} result={result} />
        );
        const current = key === openKey ? "page" : key === panelKey ? "true" : undefined;
        const open = (intent: SideThreadOpenIntent) => {
          const place = openSideThread({
            threadRef,
            panelRef: parentRef,
            intent,
            navigate: onThreadActivate,
          });
          // The panel belongs to the parent, so it only shows with the parent open.
          if (place === "panel" && !parentIsOpen) onThreadActivate(parentRef);
        };
        return (
          <BranchItem key={key} levels={levels} index={index}>
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  data-sidebar-row={key}
                  data-sidebar-parent={parentKey}
                  aria-label={`${title}, ${description}`}
                  aria-current={current}
                  className={cn(
                    ROW_CLASS_NAME,
                    current ? OPEN_ROW_CLASS_NAME : IDLE_ROW_CLASS_NAME,
                  )}
                  {...sideThreadTrigger(open)}
                  {...(isSideChat && {
                    onContextMenu: (event) => showSideChatMenu(event, threadRef, parentRef, open),
                  })}
                />
              }
              side="right"
              label={
                <>
                  <span className="block font-medium" dir="auto">
                    {title}
                  </span>
                  <span className="block text-muted-foreground">{description}</span>
                </>
              }
            >
              {isSideChat ? (
                <MessagesSquareIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
              ) : (
                statusIcon
              )}
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {title}
              </span>
              {isSideChat && (active || request || result) ? statusIcon : null}
            </SharedTooltipTrigger>
          </BranchItem>
        );
      })}
      {hiddenCount > 0 ? (
        <BranchItem levels={levels} index={shown.length}>
          <button
            type="button"
            data-sidebar-row={`${parentKey}:more-side-threads`}
            data-sidebar-parent={parentKey}
            className={cn(ROW_CLASS_NAME, IDLE_ROW_CLASS_NAME)}
            onClick={() => onShowAllChange(!showsAll)}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3.5 shrink-0", showsAll && "rotate-180")}
            />
            {showsAll
              ? gt`Show less`
              : gt`${plural(
                  { count: hiddenCount },
                  {
                    one: part`Show ${{ count: hiddenCount }} more`,
                    other: part`Show ${{ count: hiddenCount }} more`,
                  },
                )}`}
          </button>
        </BranchItem>
      ) : null}
    </ul>
  );
}
