import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { CircleHelpFilledIcon } from "~/components/Icons";
import {
  resolveSidebarThreadStatus,
  SIDEBAR_ACTIVE_THREAD_CLASS_NAME,
} from "~/components/sidebar/SidebarThreadRow";
import { CollapsibleSectionHeader } from "~/components/ui/collapsible-section-header";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { cn } from "~/lib/utils";
import { showsWhileCollapsed } from "../../sidebar-sections";
import { sideChatStatus } from "../../sidebar-subagents";
import { PersistentAgentTileAvatar } from "../avatars/PersistentAgentAvatar";
import type { PersistentAgent, WorkThreadsAvailability } from "../sidebarThreads";
import { WorkThreadsPanel } from "../work-threads/WorkThreadsPanel";
import { AgentRenameInput } from "./AgentRenameInput";
import { useUnreadReplies } from "./useUnreadReplies";

export function PersistentAgentTiles({
  agents,
  activeThreadKey,
  expanded,
  onToggle,
  createButton,
  workThreadsAvailability,
  onNewWorkThread,
  onOpen,
  onContextMenu,
  renaming,
}: {
  readonly agents: readonly PersistentAgent[];
  readonly activeThreadKey: string | null;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly createButton: ReactNode;
  readonly workThreadsAvailability: (thread: EnvironmentThreadShell) => WorkThreadsAvailability;
  readonly onNewWorkThread: (agent: PersistentAgent) => Promise<void>;
  readonly onOpen: (threadRef: ScopedThreadRef) => void;
  readonly onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  /** The agent whose tile shows a rename input. */
  readonly renaming?: { readonly key: string; readonly close: () => void } | null;
}) {
  const gt = useGT();
  const unreadReplies = useUnreadReplies(agents);
  const hasAgents = agents.length > 0;
  const visibleAgents = agents.filter(
    ({ thread }) => expanded || showsWhileCollapsed(thread, activeThreadKey),
  );
  const heading = gt`Agents`;
  return (
    <section aria-label={heading} className="mb-1" data-testid="persistent-agents">
      <header
        className="isolate mx-0.5 grid h-8 grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2"
        data-thread-selection-safe
      >
        {createButton && (
          <div
            className={cn(
              "z-[1] row-start-1 flex items-center justify-center",
              hasAgents ? "col-start-2" : "col-start-4 pe-2",
            )}
          >
            {createButton}
          </div>
        )}
        {/* T3 Code's heading takes no classes, so its button gets the header's columns here. */}
        <h2 className="col-span-full row-start-1 grid min-w-0 grid-cols-subgrid [&>button]:col-span-full [&>button]:grid [&>button]:grid-cols-subgrid">
          {hasAgents ? (
            <CollapsibleSectionHeader
              aria-label={gt`Agents (${agents.length})`}
              expanded={expanded}
              onClick={onToggle}
              accessory={<span className="font-normal tabular-nums">{agents.length}</span>}
            >
              {heading}
            </CollapsibleSectionHeader>
          ) : (
            <span className="col-span-full block h-8 truncate px-2 text-xs leading-8 font-medium text-sidebar-muted-foreground">
              {heading}
            </span>
          )}
        </h2>
      </header>
      {visibleAgents.length > 0 && (
        <ul className="mx-1 mt-0.5 grid grid-cols-3 gap-0.5">
          {visibleAgents.map((agent) => {
            const { name, thread } = agent;
            const ref = scopeThreadRef(thread.environmentId, thread.id);
            const key = scopedThreadKey(ref);
            if (renaming?.key === key)
              return (
                <li key={key} className="col-span-full flex min-w-0 items-center">
                  <AgentRenameInput thread={thread} close={renaming.close} />
                </li>
              );
            const selected = key === activeThreadKey;
            const lastVisitedAt = thread.lastVisitedAt ?? undefined;
            const status = resolveSidebarThreadStatus(thread, lastVisitedAt, null, gt).topStatus;
            // As on T3 Code's rows, an unread reply comes before the work of side chats.
            const topStatus =
              unreadReplies.has(key) && (!status || sideChatStatus(thread, gt))
                ? {
                    label: gt({ context: "thread status" })`Done`,
                    icon: "done" as const,
                    className: "text-success-foreground",
                  }
                : status;
            const label = topStatus ? `${name} · ${topStatus.label}` : name;
            return (
              <li key={key} className="min-w-0">
                <Popover>
                  <PopoverTrigger
                    openOnHover
                    delay={275}
                    closeDelay={150}
                    render={
                      <button
                        type="button"
                        className={cn(
                          "flex w-full min-w-0 cursor-pointer flex-col items-center gap-1 rounded-md px-0.5 py-1 text-2xs focus-visible:outline focus-visible:outline-ring",
                          selected
                            ? SIDEBAR_ACTIVE_THREAD_CLASS_NAME
                            : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                        )}
                      />
                    }
                    aria-label={label}
                    aria-current={selected ? "page" : undefined}
                    onClick={(event) => {
                      event.preventBaseUIHandler();
                      onOpen(ref);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      onContextMenu(
                        ref,
                        { x: event.clientX, y: event.clientY },
                        contextMenuSourceOf(event),
                      );
                    }}
                    onKeyDown={openContextMenuFromKeyboard}
                  >
                    <span aria-hidden className="relative block w-[68%] max-w-[48px] shrink-0">
                      <PersistentAgentTileAvatar threadRef={ref} />
                      {topStatus && (
                        <StatusDot
                          question={topStatus.icon === "input"}
                          className={topStatus.className}
                        />
                      )}
                    </span>
                    <span dir="auto" className="w-full truncate text-center leading-3">
                      {name}
                    </span>
                  </PopoverTrigger>
                  <PopoverPopup
                    aria-label={gt`${name}’s work threads`}
                    side="right"
                    align="start"
                    width="sm"
                    padding="compact"
                  >
                    <WorkThreadsPanel
                      agent={agent}
                      availability={workThreadsAvailability(thread)}
                      activeThreadKey={activeThreadKey}
                      onOpen={onOpen}
                      onContextMenu={onContextMenu}
                      onNewThread={onNewWorkThread}
                    />
                  </PopoverPopup>
                </Popover>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The dot on a tile. While the agent waits for an answer, T3 Code's question mark is in it. */
function StatusDot({
  question,
  className,
}: {
  readonly question: boolean;
  readonly className: string;
}) {
  const dot = cn("absolute -right-1 bottom-0 size-2 rounded-full ring-2 ring-sidebar", className);
  return question ? (
    // Cropped to the icon's circle, which makes it as wide as the dot.
    <CircleHelpFilledIcon viewBox="1 1 22 22" className={cn(dot, "bg-sidebar")} />
  ) : (
    <span className={cn(dot, "bg-current")} />
  );
}
