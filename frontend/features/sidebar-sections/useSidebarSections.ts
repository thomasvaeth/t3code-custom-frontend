import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export function useSidebarSectionsEnabled() {
  return useLocalStorage("t3code:sidebar:sections-enabled", true, Schema.Boolean);
}

/** With the headings turned off, both sections count as expanded because nothing could reopen them. */
export function useSidebarSections() {
  const [enabled] = useSidebarSectionsEnabled();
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
    enabled,
    threadsExpanded: !enabled || threadsExpanded,
    projectsExpanded: !enabled || projectsExpanded,
    toggleThreads: () => setThreadsExpanded((expanded) => !expanded),
    toggleProjects: () => setProjectsExpanded((expanded) => !expanded),
  };
}
