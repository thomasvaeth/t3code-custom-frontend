import { useGT } from "gt-react";

import { CollapsibleSectionHeader } from "~/components/ui/collapsible-section-header";

export function SidebarSectionHeading({
  section,
  count,
  expanded,
  onToggle,
}: {
  readonly section: "threads" | "projects";
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const label = section === "threads" ? gt`Threads` : gt`Projects`;

  return (
    <li className="mx-0.5 list-none" data-thread-selection-safe>
      <h2>
        <CollapsibleSectionHeader
          data-sidebar-row={`section:${section}`}
          aria-label={gt`${label} (${count})`}
          expanded={expanded}
          onClick={onToggle}
          accessory={<span className="font-normal tabular-nums">{count}</span>}
        >
          {label}
        </CollapsibleSectionHeader>
      </h2>
    </li>
  );
}
