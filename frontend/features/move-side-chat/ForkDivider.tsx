import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react";
import { MessageSquareShareIcon } from "lucide-react";
import { type ComponentProps, use } from "react";

import { TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { TimelineSystemDivider } from "~/components/chat/TimelineSystemDivider";
import { useQuietThreadShellSelector, useThreadStructureValue } from "~/state/entities";

/** In a thread that came from a side chat, the first fork is the one that left the side chat. */
const selectMoveId = (structure: ThreadStructure | null) =>
  structure?.thread.lineage.sideChatContextThreadId === undefined
    ? null
    : structure.visibleTurnItems.find(({ item }) => item.type === "fork")?.item.id;

const selectIsListed = (shell: EnvironmentThreadShell | null) => shell !== null;

/** T3 Code's line for a fork, or the line for a side chat that moved, which has nothing to open. */
export function ForkDivider({
  item,
  ...props
}: ComponentProps<typeof TimelineSystemDivider> & {
  readonly item: Extract<OrchestrationV2TurnItem, { readonly type: "fork" }>;
}) {
  const gt = useGT();
  const { activeThreadEnvironmentId, threadRef } = use(TimelineRowCtx);
  const isMove = useThreadStructureValue(threadRef, selectMoveId) === item.id;
  // An ordinary fork leaves the side chat in place. If that is deleted later, it looks like a move.
  const sourceIsListed = useQuietThreadShellSelector(
    item.source.type === "run"
      ? scopeThreadRef(activeThreadEnvironmentId, item.source.threadId)
      : null,
    selectIsListed,
  );
  if (!isMove || sourceIsListed) return <TimelineSystemDivider {...props} />;
  return <TimelineSystemDivider label={gt`Moved from side chat`} icon={MessageSquareShareIcon} />;
}
