/**
 * T3 Code resets a maximized right panel to its regular size whenever the panel closes. These
 * helpers replace that reset, so a panel closed while maximized reopens maximized.
 */
import { useState } from "react";

import type { ThreadRightPanelState } from "~/rightPanelStore";

/** The saved choice outlives closing the panel, but a closed panel must never lay out as maximized. */
export function isRightPanelMaximized(isOpen: boolean, maximized?: boolean) {
  return isOpen && maximized === true;
}

/**
 * Opens or closes a thread's panel and leaves its saved `maximized` choice alone. Returns the same
 * object when nothing changes, so the store doesn't notify its subscribers.
 */
export function withRightPanelVisibility(
  panel: ThreadRightPanelState,
  isOpen: boolean,
  activeSurfaceId = panel.activeSurfaceId,
): ThreadRightPanelState {
  return panel.isOpen === isOpen && panel.activeSurfaceId === activeSurfaceId
    ? panel
    : { ...panel, isOpen, activeSurfaceId };
}

/** For the Pull Requests page, which saves no panel state. The choice lasts until you leave the page. */
export function useRightPanelMaximizeState(isOpen: boolean) {
  const [maximized, setMaximized] = useState(false);
  return { rightPanelMaximized: isRightPanelMaximized(isOpen, maximized), setMaximized };
}
