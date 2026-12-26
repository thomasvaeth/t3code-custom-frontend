import type { ComponentProps } from "react";

import type { NewThreadHandler } from "~/hooks/useHandleNewThread";
import {
  CreatePersistentAgent,
  PersistentAgentTiles,
  useNewCrewThread,
} from "../features/persistent-agents";

export {
  HandoffBriefDialog,
  isCrewHandoffMenuId,
  resolvePersistentAgentThreads as resolveCustomSidebarThreads,
  useAgentTilesExpanded,
  useCrewHandoffs,
} from "../features/persistent-agents";

export { SidebarSectionHeading, useSidebarSections } from "../features/sidebar-sections";

export function CustomAgentsSection({
  createAgent,
  openCrewDraft,
  ...tiles
}: Omit<ComponentProps<typeof PersistentAgentTiles>, "createButton" | "onNewCrewThread"> & {
  readonly createAgent: ComponentProps<typeof CreatePersistentAgent>;
  readonly openCrewDraft: NewThreadHandler;
}) {
  const newCrewThread = useNewCrewThread(openCrewDraft);
  return (
    <PersistentAgentTiles
      {...tiles}
      createButton={<CreatePersistentAgent {...createAgent} />}
      onNewCrewThread={newCrewThread}
    />
  );
}
