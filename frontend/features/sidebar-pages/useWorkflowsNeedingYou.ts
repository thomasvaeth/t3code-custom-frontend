import { useAtomValue } from "@effect/atom-react";
import { createEnvironmentRpcSubscriptionAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { useWorkflowEnvironmentIds } from "~/components/workflows/useWorkflowEnvironmentIds";
import { connectionAtomRuntime } from "~/connection/runtime";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";

const workflowCounts = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "workflow-counts",
  tag: WS_METHODS.workflowsCounts,
});
const workflowCountsList = environmentAtomList("workflow-counts-list", (environmentId) =>
  workflowCounts({ environmentId, input: {} }),
);

/**
 * How many open questions and paused runs need the user on all machines, and the first machine that
 * has one. T3 Code's Workflows page shows one machine at a time, so it has to open on that one.
 */
export function useWorkflowsNeedingYou() {
  const environmentIds = useWorkflowEnvironmentIds();
  const counts = useAtomValue(workflowCountsList(environmentIdsKey(environmentIds))).map(
    (result) => AsyncResult.getOrElse(result, () => null)?.needsYou ?? 0,
  );
  return {
    count: counts.reduce((total, count) => total + count, 0),
    environmentId: environmentIds[counts.findIndex((count) => count > 0)],
  };
}
