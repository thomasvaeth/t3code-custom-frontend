import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { beforeEach, expect, it } from "vite-plus/test";

import { closeRightPanel } from "~/lib/closeRightPanel";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

const ref = scopeThreadRef(EnvironmentId.make("env"), ThreadId.make("thread"));
const panel = () => selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);

beforeEach(() => useRightPanelStore.setState(useRightPanelStore.getInitialState()));

it.each([
  { name: "with a tab open", tabs: 1 },
  { name: "with nothing open", tabs: 0 },
])("reopens at its last size $name", ({ tabs }) => {
  const store = useRightPanelStore.getState();
  if (tabs > 0) store.open(ref, "diff");
  else store.show(ref);

  store.setMaximized(ref, true);
  closeRightPanel(ref, null);
  store.toggleVisibility(ref);
  expect(panel()).toMatchObject({ isOpen: true, maximized: true });
  expect(panel().surfaces).toHaveLength(tabs);

  store.setMaximized(ref, false);
  closeRightPanel(ref, null);
  store.toggleVisibility(ref);
  expect(panel().isOpen).toBe(true);
  expect(panel().maximized).toBeUndefined();
});
