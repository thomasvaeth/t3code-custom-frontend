import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { MessageSquareDashedIcon } from "lucide-react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { hasDefaultProjectIcon } from "~/components/settings/ProjectSettingsPanel.logic";
import { useProjects } from "~/state/entities";

/**
 * T3 Code draws one fixed icon for No project where you start or move a thread. This draws the icon
 * you chose in its project settings instead. Each machine has its own No project, which doesn't
 * exist until the first thread without a project.
 */
export function NoProjectIcon({
  environmentId,
  className,
}: {
  readonly environmentId: EnvironmentId;
  readonly className: string;
}) {
  const noProject = useProjects().find(
    (project) => project.isScratch && project.environmentId === environmentId,
  );
  // The default T3 Code saves is this same icon, but it would be drawn in a different gray.
  return noProject && !hasDefaultProjectIcon(noProject) ? (
    <ProjectFavicon project={noProject} className={className} />
  ) : (
    <MessageSquareDashedIcon className={className} />
  );
}
