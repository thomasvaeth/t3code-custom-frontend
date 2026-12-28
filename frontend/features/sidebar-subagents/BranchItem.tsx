import type { ReactNode } from "react";

/**
 * A list item with a line to what it was started from, like the ones T3 Code draws from a thread
 * group to its threads.
 */
export function BranchItem({
  levels,
  index,
  children,
}: {
  /** The level of every item in the list, from top to bottom. */
  readonly levels: ReadonlyArray<number>;
  readonly index: number;
  readonly children: ReactNode;
}) {
  const level = levels[index]!;
  const itemsBelow = levels.slice(index + 1);
  // The line of a level goes on past this item if there is another one for it to reach.
  const goesOn = (line: number) => itemsBelow.find((other) => other <= line) === line;
  // Puts a line below the icon it comes from, or closer if titles many levels down need the room.
  const indent = (line: number) =>
    `${line} * min(var(--spacing) * 5.25, (100% - 6rem) / ${Math.max(...levels, 1)})`;
  return (
    <li
      className="relative"
      style={{ paddingInlineStart: `calc(${indent(level)} + var(--spacing) * 2.5)` }}
    >
      {/* The lines fade together, since see-through lines add up where they meet. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 text-sidebar-foreground opacity-20"
      >
        {Array.from({ length: level + 1 }, (_, line) =>
          goesOn(line) ? (
            <span
              key={line}
              className="absolute inset-y-0 border-s border-current"
              style={{ insetInlineStart: `calc(${indent(line)})` }}
            />
          ) : null,
        )}
        <span
          className="absolute top-0 h-[calc(50%+1px)] w-2 rounded-es border-s border-b border-current"
          style={{ insetInlineStart: `calc(${indent(level)})` }}
        />
      </span>
      {children}
    </li>
  );
}
