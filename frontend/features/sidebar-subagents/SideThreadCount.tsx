import { n, part, plural, useGT } from "gt-react";
import { BotIcon, ChevronDownIcon, MessagesSquareIcon } from "lucide-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { SideThreadStatusIcon } from "./SideThreadStatusIcon";

/**
 * How many of a thread's subagents are running, or how many there are once all have finished, and
 * how many side chats it has. While any run, their number has the icon of a running one instead of
 * the robot. Clicking it opens or closes the list of both inside the row.
 */
export function SideThreadCount({
  subagents,
  runningSubagents,
  sideChats,
  expanded,
  listId,
  onToggle,
}: {
  readonly subagents: number;
  readonly runningSubagents: number;
  readonly sideChats: number;
  readonly expanded: boolean;
  readonly listId: string;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const subagentsLabel =
    runningSubagents > 0
      ? gt`${plural(
          { count: runningSubagents },
          { one: part`${n} running subagent`, other: part`${n} running subagents` },
        )}`
      : subagents > 0
        ? gt`${plural(
            { count: subagents },
            { one: part`${n} subagent`, other: part`${n} subagents` },
          )}`
        : null;
  const sideChatsLabel =
    sideChats > 0
      ? gt`${plural(
          { count: sideChats },
          { one: part`${n} side chat`, other: part`${n} side chats` },
        )}`
      : null;
  const label = [subagentsLabel, sideChatsLabel].filter((text) => text !== null).join(", ");
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          // The row around it opens the thread, so a near miss should still count as a click here.
          className="relative -my-px inline-flex h-4.5 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-sidebar-border px-1.5 text-xs text-secondary-label tabular-nums outline-none after:absolute after:-inset-1.5 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        />
      }
      side="top"
      label={label}
    >
      {subagentsLabel === null ? null : (
        <>
          {runningSubagents > 0 ? (
            <SideThreadStatusIcon status="running" request={null} result={null} />
          ) : (
            <BotIcon aria-hidden className="size-3.5 shrink-0" />
          )}
          {runningSubagents || subagents}
        </>
      )}
      {sideChatsLabel === null ? null : (
        <>
          <MessagesSquareIcon aria-hidden className="size-3.5 shrink-0 not-first:ms-0.5" />
          {sideChats}
        </>
      )}
      <ChevronDownIcon aria-hidden className={cn("size-3 shrink-0", expanded && "rotate-180")} />
    </SharedTooltipTrigger>
  );
}
