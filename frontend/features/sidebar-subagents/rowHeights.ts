import type { createSidebarListMotion } from "~/components/Sidebar.motion";
import { observeResize } from "~/lib/observeResize";

type SidebarListMotion = ReturnType<typeof createSidebarListMotion>;

/**
 * T3 Code slides rows from where they were when a thread last came, went, or moved. This also notes
 * where they are once a row gets taller or shorter, such as when its subagents are listed. The rows
 * below would otherwise slide by that much the next time any thread moves.
 */
export function watchRowHeights(
  motion: SidebarListMotion,
  list: HTMLElement,
  onRowsMoved: () => void,
): SidebarListMotion {
  // T3 Code turns this off during a drag, which moves rows with CSS transitions.
  let slides = false;
  let heights = new Map<Element, number>();
  let stopWatching = () => {};

  const noteHeights = () => {
    heights = new Map([...list.children].map((row) => [row, row.clientHeight]));
  };

  const rowsResized = () => {
    const isHidden = list.getClientRects().length === 0;
    // This also runs for rows that come or go, which T3 Code notes itself, or only get wider.
    const heightChanged = [...list.children].some((row) => heights.get(row) !== row.clientHeight);
    if (isHidden || !heightChanged) return;
    noteHeights();
    onRowsMoved();
    // Rows that are still sliding or fading go on from where they are.
    motion.update(slides && [...list.children].some((row) => row.getAnimations().length > 0));
  };

  return {
    ...motion,
    update(animate) {
      slides = animate;
      stopWatching();
      motion.update(animate);
      noteHeights();
      stopWatching = observeResize([...list.children], rowsResized);
    },
    dispose() {
      stopWatching();
      motion.dispose();
    },
  };
}
