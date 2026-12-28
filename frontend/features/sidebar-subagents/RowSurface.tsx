import { cn } from "~/lib/utils";

// With the list open, the item stacks the row and the list, and the surface lies behind both.
export const ITEM_CLASS_NAME = "isolate grid grid-cols-1";
export const LIST_CLASS_NAME = "col-start-1 row-start-2";
/** Leaves the background, outline and shadow that T3 Code gives a row to the surface. */
export const ROW_CLASS_NAME = cn(
  "peer/sidebar-row col-start-1 row-start-1 bg-transparent bg-none shadow-none ring-0 hover:bg-transparent light:ring-0 forced-colors:outline-0",
  // The outline for keyboard focus stays on the row, and light:ring-0 would win over T3 Code's.
  "light:focus-visible:ring-2 light:focus-visible:ring-ring light:focus-visible:ring-inset",
);

/** What T3 Code changes on a row in use, written for an element after that row. */
const ROW_IN_USE_CLASS_NAMES: Readonly<Record<string, string>> = {
  "hover:bg-sidebar-row-hover": "peer-hover/sidebar-row:bg-sidebar-row-hover",
  "hover:bg-warning/8": "peer-hover/sidebar-row:bg-warning/8",
  "hover:bg-warning/12": "peer-hover/sidebar-row:bg-warning/12",
  "hover:opacity-100": "peer-hover/sidebar-row:opacity-100",
  "focus-within:opacity-100": "peer-focus-within/sidebar-row:opacity-100",
};

/** Draws T3 Code's look for a row around both the row and the list that is open under it. */
export function RowSurface({ rowClassName }: { readonly rowClassName: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        rowClassName.split(" ").map((name) => ROW_IN_USE_CLASS_NAMES[name] ?? name),
        "pointer-events-none -z-10 col-start-1 row-start-1 row-end-3",
      )}
    />
  );
}
