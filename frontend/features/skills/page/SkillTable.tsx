import { useGT } from "gt-react";

import { ManagedControl } from "~/components/ManagedPolicy";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { NewLabel } from "../NewLabel";

export interface SkillRow {
  readonly id: string;
  readonly name: string;
  readonly description: string | undefined;
  readonly isNew: boolean;
  readonly on: boolean;
  /** Whether it was on when the page was opened. */
  readonly wasOn: boolean;
  /** Which projects are different, on the page for all of them. */
  readonly note: string | undefined;
  /** Why it can't be switched. */
  readonly lockedReason: string | undefined;
  readonly onSwitch: (on: boolean) => void;
}

// The columns and rows of the tables in Settings → Tools.
const GRID =
  "@min-[34rem]/skills:grid @min-[34rem]/skills:grid-cols-[13rem_minmax(0,1fr)_max-content]";
const SUBGRID_ROW =
  "@min-[34rem]/skills:col-span-full @min-[34rem]/skills:grid-cols-subgrid @min-[34rem]/skills:gap-x-4";

/** New skills come first, then the ones that were on. No row moves while the page is open. */
export function SkillTable({ skills }: { readonly skills: ReadonlyArray<SkillRow> }) {
  const gt = useGT();
  const place = ({ isNew, wasOn }: SkillRow) => (isNew ? 0 : wasOn ? 1 : 2);
  const rows = skills.toSorted(
    (a, b) => place(a) - place(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  return (
    <div className="@container/skills">
      <div className={GRID}>
        {rows.map((skill, index) => (
          <div
            key={skill.id}
            className={cn(
              "grid min-h-10.5 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 transition-colors last:rounded-b-xl hover:bg-muted/25 @min-[34rem]/skills:py-1.5",
              SUBGRID_ROW,
              index > 0 && "border-t border-border/50",
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={cn(
                  "min-w-0 truncate text-sm leading-5 font-medium",
                  skill.on ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {skill.name}
              </span>
              {skill.isNew ? <NewLabel>{gt`New`}</NewLabel> : null}
            </div>
            <SharedTooltipTrigger
              render={
                <span className="col-start-1 row-start-2 block min-w-0 truncate text-xs leading-5 text-muted-foreground @min-[34rem]/skills:col-start-2 @min-[34rem]/skills:row-start-1" />
              }
              label={skill.description}
              align="start"
              disabled={skill.description === undefined}
            >
              {skill.description}
            </SharedTooltipTrigger>
            <div className="col-start-2 row-span-2 row-start-1 flex items-center justify-end gap-3 @min-[34rem]/skills:col-start-3 @min-[34rem]/skills:row-span-1">
              {skill.note ? (
                <span className="text-xs text-muted-foreground">{skill.note}</span>
              ) : null}
              <ManagedControl reason={skill.lockedReason}>
                <Switch
                  checked={skill.on}
                  disabled={skill.lockedReason !== undefined}
                  onCheckedChange={skill.onSwitch}
                  aria-label={skill.name}
                />
              </ManagedControl>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function useOnCount() {
  const gt = useGT();
  return (skills: ReadonlyArray<SkillRow>) =>
    gt`${{ on: skills.filter(({ on }) => on).length }} of ${{ count: skills.length }} on`;
}
