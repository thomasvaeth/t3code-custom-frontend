import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import { useGT } from "gt-react";

import { useManagedPolicy } from "~/state/managedPolicy";
import { useEnvironmentScope } from "~/state/session";

/** Why skills can't be switched on a machine, in the words of T3 Code's own settings. */
export function useLockedReason(environmentId: EnvironmentId): string | undefined {
  const gt = useGT();
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const policy = useManagedPolicy(environmentId);
  if (!canWrite) {
    return gt`This connection lacks permission to change settings on the selected environment.`;
  }
  return policy && isManagedSettingPath(policy, "disabledSkills")
    ? gt`Managed by ${{ organization: policy.organization }}.`
    : undefined;
}
