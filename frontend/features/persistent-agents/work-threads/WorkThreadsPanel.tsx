import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { resolveSidebarThreadStatus } from "~/components/sidebar/SidebarThreadRow";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "~/contextMenuSource";
import { cn } from "~/lib/utils";
import type { PersistentAgent, WorkThreadsAvailability } from "../sidebarThreads";

export function WorkThreadsPanel({
  agent,
  availability,
  activeThreadKey,
  onOpen,
  onContextMenu,
  onNewThread,
}: {
  readonly agent: PersistentAgent;
  readonly availability: WorkThreadsAvailability;
  readonly activeThreadKey: string | null;
  readonly onOpen: (threadRef: ScopedThreadRef) => void;
  readonly onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  readonly onNewThread: (agent: PersistentAgent) => Promise<void>;
}) {
  const gt = useGT();
  const [opening, setOpening] = useState(false);
  const heading = gt`${agent.name}’s work threads`;
  return (
    <section aria-label={heading}>
      <header className="flex min-h-6 items-center justify-between gap-1 px-1">
        <h3 className="truncate text-xs font-medium text-sidebar-foreground">{heading}</h3>
        {availability === "ready" && (
          <button
            type="button"
            disabled={opening}
            className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline focus-visible:outline-ring disabled:opacity-50"
            aria-label={gt`New thread under ${agent.name}`}
            onClick={async () => {
              setOpening(true);
              try {
                await onNewThread(agent);
              } finally {
                setOpening(false);
              }
            }}
          >
            <PlusIcon aria-hidden className="size-3.5" />
          </button>
        )}
      </header>
      {agent.workThreads.length > 0 ? (
        <ul>
          {agent.workThreads.map((thread) => {
            const ref = scopeThreadRef(thread.environmentId, thread.id);
            const key = scopedThreadKey(ref);
            const selected = key === activeThreadKey;
            const { topStatus } = resolveSidebarThreadStatus(
              thread,
              thread.lastVisitedAt ?? undefined,
              null,
              gt,
            );
            const status =
              topStatus?.label ?? (thread.settledOverride === "settled" ? gt`Settled` : null);
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex min-h-6 w-full cursor-pointer items-center gap-2 rounded px-1 text-left text-xs focus-visible:outline focus-visible:outline-ring",
                    selected
                      ? "bg-sidebar-row-active text-sidebar-foreground"
                      : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                  )}
                  onClick={() => onOpen(ref)}
                  onKeyDown={openContextMenuFromKeyboard}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    onContextMenu(
                      ref,
                      { x: event.clientX, y: event.clientY },
                      contextMenuSourceOf(event),
                    );
                  }}
                >
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {thread.title}
                  </span>
                  {status && (
                    <span className={cn("shrink-0 text-2xs", topStatus?.className)}>{status}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-1 py-1 text-xs text-sidebar-muted-foreground">
          {availability === "disabled"
            ? gt`Enable Thread groups in Settings → Labs for the agent’s machine to use work threads.`
            : gt`No work threads yet.`}
        </p>
      )}
    </section>
  );
}
