import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useSettingsProjectGroups } from "~/components/settings/useSettingsProjectGroups";
import { CommandFooterAction } from "~/components/ui/command";
import { useEnvironmentQuery } from "~/state/query";
import { newTeamSkillCount } from "../machine/skillFiles";
import { NewLabel } from "../NewLabel";

/** The last line of the message box's skill menu. It opens the Skills page for the same project. */
export function ManageSkillsFooter({
  environmentId,
  projectId,
  newCount,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  /** New skills that the agent found. A team's aren't linked, so no agent finds them. */
  readonly newCount: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const project = useSettingsProjectGroups().find(({ memberProjects }) =>
    memberProjects.some(
      (member) => member.environmentId === environmentId && member.id === projectId,
    ),
  );
  const newTeamSkills = useEnvironmentQuery(newTeamSkillCount({ environmentId, input: {} }));
  const count = newCount + (newTeamSkills.data ?? 0);
  return (
    <div className="flex shrink-0 items-center justify-between border-t border-foreground/[0.07] px-2 py-1.5">
      <CommandFooterAction
        onClick={() =>
          void navigate({
            to: "/settings/skills",
            search: { project: project?.projectKey, machine: environmentId },
          })
        }
      >
        {gt`Manage skills`}
      </CommandFooterAction>
      {count > 0 ? (
        <span className="flex px-2">
          <NewLabel>{gt`${{ count }} new`}</NewLabel>
        </span>
      ) : null}
    </div>
  );
}
