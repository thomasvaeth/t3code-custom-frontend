import { useAtomValue } from "@effect/atom-react";
import {
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
} from "@t3tools/client-runtime/state/filesystem";
import {
  appendBrowsePathSegment,
  getBrowseParentPath,
} from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isSameOrInsideProjectPath } from "@t3tools/shared/path";
import { part, plural, T, useGT, Var } from "gt-react";
import { CheckIcon, FolderIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { getEnvironmentBrowsePlatform } from "~/components/CommandPalette.logic";
import { useSettingsScope } from "~/components/settings/SettingsScopeContext";
import { resolveTrackedFolderInput } from "~/components/settings/trackedFolders.logic";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useDebouncedValue } from "~/state/queries";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { textDirection } from "~/textDirection";
import { teamFolder } from "../machine/skillFiles";
import { shortPath, type SkillsOnDisk, type TeamFolder } from "../teamSkills";

const MAX_FOLDERS = 100;

/** T3 Code's window for adding a folder to a project, which also says how many skills it finds. */
export function AddFolderDialog({
  environmentId,
  disk,
  onAdd,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly disk: SkillsOnDisk;
  readonly onAdd: (folder: TeamFolder) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const inputId = useId();
  const platform = getEnvironmentBrowsePlatform(
    useAtomValue(
      serverEnvironment.configValueAtom(environmentId),
      (config) => config?.environment.platform.os,
    ),
  );
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const [typed, setQuery] = useState<string | null>(null);
  const start = useStartFolder(environmentId, disk);
  const query = typed ?? start;
  const browsing = getFilesystemBrowsePath(query, platform, canReadFiles);
  const listing = useEnvironmentQuery(
    browsing.isBrowsing && browsing.directoryPath.length > 0
      ? filesystemEnvironment.browse({
          environmentId,
          input: { partialPath: browsing.directoryPath },
        })
      : null,
  );
  const { visibleEntries, exactEntry } = filterFilesystemBrowseEntries(
    listing.data?.entries ?? [],
    browsing.filterQuery,
  );
  const parentPath = browsing.canBrowseUp ? browsing.parentPath : null;
  const hiddenCount = Math.max(0, visibleEntries.length - MAX_FOLDERS);

  // Nobody has chosen the folder it starts in, and one with many repos in it takes long to search.
  const chosen =
    typed === null
      ? null
      : resolveTrackedFolderInput({
          query,
          listedDirectoryPath: listing.data?.parentPath ?? null,
          exactEntryPath: exactEntry?.fullPath ?? null,
          platform,
        });
  const chosenPath = chosen?.path ?? null;
  const settledPath = useDebouncedValue(chosenPath, 200);
  const found = useEnvironmentQuery(
    chosenPath !== null && chosenPath === settledPath
      ? teamFolder({ environmentId, input: { path: chosenPath } })
      : null,
  );
  const folder = found.data;
  const isListed =
    folder !== null &&
    [...disk.skillFolders, ...disk.teamFolders.map(({ path }) => path)].some(
      (path) =>
        isSameOrInsideProjectPath(path, folder.path) ||
        isSameOrInsideProjectPath(folder.path, path),
    );
  const count = isListed ? 0 : (folder?.skills.length ?? 0);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogPopup>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (folder === null || count === 0) return;
            onAdd(folder);
            onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Add team skills`}</DialogTitle>
            <DialogDescription>
              {gt`Choose the folder of a team’s repo. Its skills show up here, off unless your agents load them already.`}
            </DialogDescription>
            <div className="flex flex-col gap-2 pt-1">
              <Label htmlFor={inputId}>{gt`Folder path`}</Label>
              <Input
                id={inputId}
                font="mono"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
              <p
                role="status"
                className="flex min-h-5 items-center gap-1.5 text-sm text-muted-foreground"
              >
                {chosen === null ? null : folder === null ? (
                  (found.error ?? gt`Looking for skills…`)
                ) : isListed ? (
                  gt`Skills in this folder are on this page already`
                ) : count > 0 ? (
                  <>
                    <CheckIcon aria-hidden className="size-4 text-success-foreground" />
                    {gt`${plural(
                      { count },
                      {
                        one: part`${{ count }} skill found`,
                        other: part`${{ count }} skills found`,
                      },
                    )}`}
                  </>
                ) : (
                  gt`No skills in this folder`
                )}
              </p>
            </div>
          </DialogHeader>
          <DialogPanel>
            <div className="-mx-2 flex min-h-32 flex-col">
              {parentPath === null ? null : (
                <FolderRow onClick={() => setQuery(parentPath)}>..</FolderRow>
              )}
              {visibleEntries.slice(0, MAX_FOLDERS).map((entry) => (
                <FolderRow
                  key={entry.fullPath}
                  onClick={() =>
                    setQuery(appendBrowsePathSegment(browsing.directoryPath, entry.name))
                  }
                >
                  <span className="min-w-0 truncate" dir={textDirection(entry.name)}>
                    {entry.name}
                  </span>
                </FolderRow>
              ))}
              {listing.error ? (
                <p role="alert" className="px-2 py-1.5 text-sm text-muted-foreground">
                  {listing.error}
                </p>
              ) : listing.isPending && listing.data === null ? (
                <p role="status" className="px-2 py-1.5 text-sm text-muted-foreground">
                  {gt`Loading folders…`}
                </p>
              ) : hiddenCount > 0 ? (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                  <T>
                    <Var>{hiddenCount}</Var> more. Keep typing to narrow the list.
                  </T>
                </p>
              ) : !canReadFiles ? (
                <p className="px-2 py-1.5 text-sm text-muted-foreground">
                  {gt`This connection cannot browse folders. Enter an absolute path.`}
                </p>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {gt`Cancel`}
            </Button>
            <Button type="submit" disabled={count === 0}>
              {gt`Add folder`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function FolderRow({
  onClick,
  children,
}: {
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm outline-none hover:bg-muted/50 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={onClick}
    >
      <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
      {children}
    </button>
  );
}

/** Repos are mostly kept side by side, so it starts next to a team's, or else next to a project. */
function useStartFolder(environmentId: EnvironmentId, disk: SkillsOnDisk): string {
  const { groups } = useSettingsScope();
  const project = groups
    .flatMap(({ memberProjects }) => memberProjects)
    .find((member) => member.environmentId === environmentId && !member.isScratch);
  const neighbor = disk.teamFolders.at(-1)?.path ?? project?.workspaceRoot ?? disk.home;
  return shortPath(disk, getBrowseParentPath(neighbor) ?? "~/");
}
