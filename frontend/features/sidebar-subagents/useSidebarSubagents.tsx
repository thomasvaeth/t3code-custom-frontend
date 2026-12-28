import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useId } from "react";

import { useRetainedValue } from "~/components/Sidebar.logic";
import { cn } from "~/lib/utils";
import { threadFamilies } from "~/state/threads";
import { useOpenLists } from "./openLists";
import { ITEM_CLASS_NAME, LIST_CLASS_NAME, ROW_CLASS_NAME, RowSurface } from "./RowSurface";
import { SideThreadCount } from "./SideThreadCount";
import { SideThreadList } from "./SideThreadList";
import { countSideThreads, type SideThreads, sideThreadsAtom } from "./sideThreads";

const NOT_READ_ATOM = Atom.make<SideThreads | null>(null);
const NOT_MOUNTED_ATOM = Atom.make(null);

/**
 * How many subagents and side chats a thread has, for its row, and the list that opens. Both are
 * null without any. While the list is open, the row's background goes around both.
 */
export function useSidebarSubagents({
  thread,
  variant,
  itemHidden,
  onScreen,
  isRouteThread,
  rowClassName,
  onThreadActivate,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly variant: "card" | "slim" | "folder" | "folder-multiline" | "outline";
  /** The user took the subagents item off their thread rows. */
  readonly itemHidden: boolean;
  /** Rows scrolled out of view keep their last count instead of reading it. */
  readonly onScreen: boolean;
  readonly isRouteThread: boolean;
  /** How T3 Code draws the row. */
  readonly rowClassName: string;
  readonly onThreadActivate: (threadRef: ScopedThreadRef) => void;
}) {
  const listId = useId();
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const key = threadKey(threadRef);
  const openList = useOpenLists(({ lists }) => lists.get(key) ?? null);
  const setList = useOpenLists((store) => store.setList);
  // One-line rows have no room for the count.
  const shows = !itemHidden && variant !== "slim" && variant !== "folder";
  const sideThreads = useRetainedValue(
    key,
    useAtomValue(shows && (onScreen || openList !== null) ? sideThreadsAtom(key) : NOT_READ_ATOM),
  );
  // T3 Code marks the thread of an open subagent. With the finished ones in its own list, it knows
  // which thread that is as soon as one opens, so the row doesn't lose its background for a moment.
  useAtomMount(
    shows && openList !== null
      ? threadFamilies.mountAtom(thread.environmentId, thread.id, "sidebar-subagents")
      : NOT_MOUNTED_ATOM,
  );
  if (
    !shows ||
    sideThreads === null ||
    sideThreads.sideChats.length + sideThreads.subagents.length === 0
  ) {
    return { count: null, list: null, rowClassName };
  }
  const count = (
    <SideThreadCount
      {...countSideThreads(thread, sideThreads)}
      expanded={openList !== null}
      listId={listId}
      onToggle={() => setList(key, openList === null ? "first" : null)}
    />
  );
  if (openList === null) return { count, list: null, rowClassName };
  return {
    count,
    list: (
      <>
        <RowSurface rowClassName={rowClassName} />
        <SideThreadList
          id={listId}
          parentRef={threadRef}
          parentTitle={thread.title}
          parentIsOpen={isRouteThread}
          {...sideThreads}
          showsAll={openList === "all"}
          onShowAllChange={(showsAll) => setList(key, showsAll ? "all" : "first")}
          onThreadActivate={onThreadActivate}
          // Under the project icon, or past the folder's chevron and icon as the title is.
          className={cn(LIST_CLASS_NAME, variant === "folder-multiline" ? "ms-9" : "ms-4.5")}
        />
      </>
    ),
    itemClassName: ITEM_CLASS_NAME,
    rowClassName: cn(rowClassName, ROW_CLASS_NAME),
  };
}
