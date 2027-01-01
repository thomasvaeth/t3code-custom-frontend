import { useGT } from "gt-react";
import { EllipsisIcon, PlusIcon } from "lucide-react";
import { useState, useTransition } from "react";

import { ManagedControl } from "~/components/ManagedPolicy";
import { FoldedSettingsSection } from "~/components/settings/FoldedSettingsSection";
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { vcsEnvironment } from "~/state/vcs";
import { skillsOnDisk } from "../machine/skillFiles";
import { removeTeamFolder, shortPath } from "../teamSkills";
import { AddFolderDialog } from "./AddFolderDialog";
import { SkillTable, useOnCount } from "./SkillTable";
import { type SkillsPage, useFailureToast } from "./useSkillsPage";

/** The folders of teams' repos, added by path since no two teams keep them in the same place. */
export function TeamSkills({ page }: { readonly page: SkillsPage }) {
  const gt = useGT();
  const [isAdding, setIsAdding] = useState(false);
  const [isPulling, pullAll] = usePullAll(page);
  const isLocked = page.lockedReason !== undefined;
  const isEmpty = page.teams.length === 0;
  return (
    <SettingsSection
      id="team-skills"
      title={gt`Team skills`}
      variant={isEmpty ? "grouped" : "plain"}
      headerAction={
        <div className="flex gap-2">
          {isEmpty ? null : (
            <ManagedControl reason={page.lockedReason}>
              <Button
                size="sm"
                variant="outline"
                disabled={isLocked || isPulling}
                onClick={pullAll}
              >
                {isPulling ? gt`Pulling…` : gt`Pull all`}
              </Button>
            </ManagedControl>
          )}
          <ManagedControl reason={page.lockedReason}>
            <Button
              size="sm"
              variant="outline"
              disabled={isLocked}
              onClick={() => setIsAdding(true)}
            >
              <PlusIcon aria-hidden />
              {gt`Add folder`}
            </Button>
          </ManagedControl>
        </div>
      }
    >
      {isEmpty ? (
        <SettingsRow
          title={gt`No team skills`}
          description={gt`Add the folder of a repo where a team keeps its skills. You can add as many as you need.`}
        />
      ) : (
        <div className="space-y-2">
          {page.teams.map((team) => (
            <TeamFolder key={team.folder.path} team={team} page={page} />
          ))}
        </div>
      )}
      {isAdding ? (
        <AddFolderDialog
          environmentId={page.environmentId}
          disk={page.disk}
          onAdd={page.addFolder}
          onClose={() => setIsAdding(false)}
        />
      ) : null}
    </SettingsSection>
  );
}

function TeamFolder({
  team: { folder, skills, turnAllOff },
  page,
}: {
  readonly team: SkillsPage["teams"][number];
  readonly page: SkillsPage;
}) {
  const gt = useGT();
  const onCount = useOnCount();
  // A phone has no room for all of it on one line, and the menu would drop to a line of its own.
  const isStacked = useMediaQuery("(width < 40rem)");
  const path = shortPath(page.disk, folder.path);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const parent = path.slice(0, -name.length);
  const newCount = skills.filter(({ isNew }) => isNew).length;
  const summary =
    folder.problem === "missing"
      ? gt`This folder isn’t there anymore`
      : folder.problem === "unreadable"
        ? gt`Can’t look into this folder`
        : newCount > 0
          ? gt`${{ onCount: onCount(skills) }} · ${{ newCount }} new`
          : onCount(skills);
  return (
    <FoldedSettingsSection
      id={`team-folder-${folder.path}`}
      title={
        isStacked ? (
          <>
            {name}
            <span className="block text-xs leading-5 font-normal text-muted-foreground">
              {parent.replace(/\/$/, "")} · {summary}
            </span>
          </>
        ) : (
          <>
            <span className="font-normal text-muted-foreground">{parent}</span>
            {name}
          </>
        )
      }
      summary={isStacked ? null : summary}
      control={
        page.lockedReason === undefined ? (
          <Menu>
            <MenuTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt`More actions for ${{ name }}`}
                />
              }
            >
              <EllipsisIcon className="size-3.5" />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={turnAllOff}>{gt`Turn all off`}</MenuItem>
              <MenuItem
                onClick={() => page.change(removeTeamFolder(page.disk, folder.path))}
              >{gt`Remove from Skills`}</MenuItem>
            </MenuPopup>
          </Menu>
        ) : null
      }
    >
      {skills.length > 0 ? (
        <SkillTable skills={skills} />
      ) : (
        <SettingsRow
          title={gt`No skills in this folder`}
          description={
            folder.problem === "missing"
              ? gt`If it moved, remove it here and add it from its new place.`
              : undefined
          }
        />
      )}
    </FoldedSettingsSection>
  );
}

function usePullAll({ environmentId, disk }: SkillsPage): [boolean, () => void] {
  const gt = useGT();
  const reportFailure = useFailureToast();
  const pull = useAtomCommand(vcsEnvironment.pull, { reportFailure: false });
  const readDisk = useAtomQueryRunner(skillsOnDisk, { refresh: true, reportFailure: false });
  const [isPulling, startPulling] = useTransition();
  const pullAll = () =>
    startPulling(async () => {
      await Promise.all(
        disk.teamFolders.map(async ({ path }) =>
          reportFailure(
            gt`Couldn’t pull ${{ folder: shortPath(disk, path) }}`,
            await pull({ environmentId, input: { cwd: path } }),
          ),
        ),
      );
      await readDisk({ environmentId, input: {} });
    });
  return [isPulling, pullAll];
}
