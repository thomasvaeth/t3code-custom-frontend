import type { ComponentProps } from "react";

import type { NewThreadHandler } from "~/hooks/useHandleNewThread";
import {
  CreatePersistentAgent,
  PersistentAgentTiles,
  useNewWorkThread,
} from "../features/persistent-agents";

export {
  isAgentMenuId,
  resolvePersistentAgentThreads as resolveCustomSidebarThreads,
  useAgentThreadMenu,
  useAgentTilesExpanded,
} from "../features/persistent-agents";

export { SidebarPages } from "../features/sidebar-pages";
export {
  showsWhileCollapsed,
  SidebarSectionHeading,
  useSidebarSections,
} from "../features/sidebar-sections";
export { useThreadsWithSideChatWork, watchRowHeights } from "../features/sidebar-subagents";

export function CustomAgentsSection({
  createAgent,
  openWorkThreadDraft,
  ...tiles
}: Omit<ComponentProps<typeof PersistentAgentTiles>, "createButton" | "onNewWorkThread"> & {
  readonly createAgent: ComponentProps<typeof CreatePersistentAgent>;
  readonly openWorkThreadDraft: NewThreadHandler;
}) {
  const newWorkThread = useNewWorkThread(openWorkThreadDraft);
  return (
    <PersistentAgentTiles
      {...tiles}
      createButton={<CreatePersistentAgent {...createAgent} />}
      onNewWorkThread={newWorkThread}
    />
  );
}
