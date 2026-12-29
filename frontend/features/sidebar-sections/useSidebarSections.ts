import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export function useSidebarSections() {
  const [threadsExpanded, setThreadsExpanded] = useLocalStorage(
    "t3code:sidebar:threads-expanded",
    true,
    Schema.Boolean,
  );
  const [projectsExpanded, setProjectsExpanded] = useLocalStorage(
    "t3code:sidebar:projects-expanded",
    true,
    Schema.Boolean,
  );

  return {
    threadsExpanded,
    projectsExpanded,
    toggleThreads: () => setThreadsExpanded((expanded) => !expanded),
    toggleProjects: () => setProjectsExpanded((expanded) => !expanded),
  };
}
