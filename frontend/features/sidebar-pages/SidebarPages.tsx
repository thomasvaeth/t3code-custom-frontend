import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { n, part, plural, useGT } from "gt-react";
import { CalendarClockIcon, type LucideIcon, WorkflowIcon } from "lucide-react";

import { useSidebarMobile } from "~/components/ui/sidebar";
import { useAllEnvironmentShellsBootstrapped } from "~/state/entities";
import { environmentPresentations } from "~/state/presentation";
import { useWorkflowsNeedingYou } from "./useWorkflowsNeedingYou";

/** Rows under Search for two pages that T3 Code keeps in the command palette and in Settings. */
export function SidebarPages() {
  const gt = useGT();
  const navigate = useNavigate();
  const workflowsOff = useWorkflowsOff();
  const needsYou = useWorkflowsNeedingYou();
  return (
    // Without a position or z-index, these rows stay behind the buttons next to Search, whose tap
    // areas on touch screens reach down to here.
    <ul className="mt-1">
      {workflowsOff ? null : (
        <PageRow
          icon={WorkflowIcon}
          name={gt`Workflows`}
          needsYou={needsYou.count}
          onOpen={() =>
            void navigate({ to: "/workflows", search: { env: needsYou.environmentId } })
          }
        />
      )}
      <PageRow
        icon={CalendarClockIcon}
        name={gt`Scheduled tasks`}
        onOpen={() => void navigate({ to: "/settings/scheduled-tasks" })}
      />
    </ul>
  );
}

/**
 * Whether every machine in use has Workflows off in Labs. False until all of them have loaded, so
 * the row doesn't go away and come back while the app starts.
 */
function useWorkflowsOff() {
  const loaded = useAllEnvironmentShellsBootstrapped();
  const off = useAtomValue(environmentPresentations.presentationsAtom, (machines) =>
    [...machines.values()].every(
      ({ entry, serverConfig }) =>
        !entry.enabled || serverConfig?.settings.workflowsEnabled === false,
    ),
  );
  return loaded && off;
}

/** Looks like the search field, so its icon and name line up with the ones there. */
function PageRow({
  icon: Icon,
  name,
  needsYou = 0,
  onOpen,
}: {
  readonly icon: LucideIcon;
  readonly name: string;
  readonly needsYou?: number;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          onOpen();
        }}
        className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start text-sm font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-sidebar-row-active"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {needsYou > 0 ? (
          <span className="me-0.5 shrink-0 text-xs text-warning-foreground">
            {gt`${plural(
              { count: needsYou },
              { one: part`${n} needs you`, other: part`${n} need you` },
            )}`}
          </span>
        ) : null}
      </button>
    </li>
  );
}
