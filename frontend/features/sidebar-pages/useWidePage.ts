import { useState } from "react";

import { observeResize } from "~/lib/observeResize";

/** The width T3 Code requires of the window, its `md` breakpoint. */
const WIDE_PAGE_MIN_WIDTH = 768;

/**
 * Whether the Workflows page is wide enough to show a run next to the list. T3 Code goes by the
 * window, because it closes the sidebar on this page.
 *
 * Put `widthProbeRef` on an empty element as wide as the page. Each switch shows or hides the
 * shortcut legend, so the height of the columns changes too and would count as another resize.
 */
export function useWidePage() {
  const [wide, setWide] = useState(true);
  // The first report comes before the browser paints, so a narrow page never shows both columns.
  const widthProbeRef = (probe: HTMLDivElement) =>
    observeResize(probe, () => setWide(probe.clientWidth >= WIDE_PAGE_MIN_WIDTH));
  return { wide, widthProbeRef };
}
