import { useAtomValue } from "@effect/atom-react";
import { formatConjunctionList } from "@t3tools/client-runtime/list-format";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useLocale, useMessages } from "gt-react";

import { ManagedControl } from "~/components/ManagedPolicy";
import { FoldedSettingsSection } from "~/components/settings/FoldedSettingsSection";
import {
  SettingsLoadingNotice,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { useSettingsScope } from "~/components/settings/SettingsScopeContext";
import { Button } from "~/components/ui/button";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { skillsOnDisk } from "../machine/skillFiles";
import { shortPath } from "../teamSkills";
import { useLockedReason } from "../useLockedReason";
import { SkillTable, useOnCount } from "./SkillTable";
import { TeamSkills } from "./TeamSkills";
import { type SkillGroup, useSkillsPage } from "./useSkillsPage";

/** Settings → Skills: every skill that agents load, by where it comes from, each with a switch. */
export function SkillsSettingsPanel() {
  const { environment } = useSettingsScope();
  return environment === null ? (
    <SettingsPageContainer>{null}</SettingsPageContainer>
  ) : (
    <MachineSkills key={environment.environmentId} environmentId={environment.environmentId} />
  );
}

function MachineSkills({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const { scope } = useSettingsScope();
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const { data: disk, error } = useEnvironmentQuery(skillsOnDisk({ environmentId, input: {} }));
  if (settings === null || disk === null) {
    return (
      <SettingsPageContainer>
        {error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {error}
          </p>
        ) : (
          <SettingsLoadingNotice />
        )}
      </SettingsPageContainer>
    );
  }
  return (
    <Skills
      environmentId={environmentId}
      projects={scope.members.filter((member) => member.environmentId === environmentId)}
      settings={settings}
      disk={disk}
    />
  );
}

function Skills({
  environmentId,
  projects,
  settings,
  disk,
}: Pick<Parameters<typeof useSkillsPage>[0], "environmentId" | "projects" | "settings" | "disk">) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  // Without a shell like the Mac's there's nothing to make links with.
  const isWindows = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.platform.os === "windows",
  );
  const page = useSkillsPage({
    environmentId,
    projects,
    settings,
    disk,
    lockedReason: useLockedReason(environmentId),
    canSave: !isWindows,
  });
  const folders = page.disk.skillFolders.map((folder) => shortPath(page.disk, folder));
  const looking = page.isLooking ? gt`Looking for skills…` : null;
  return (
    <SettingsPageContainer>
      {page.silentAgents.length > 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {gt`Skills of ${{ agents: formatConjunctionList(page.silentAgents, locale, m) }} may be missing here. Open this page again to look for them.`}
        </p>
      ) : null}
      {projects.length > 0 ? (
        <Group
          id="repo-skills"
          title={gt`In this repo`}
          lockedReason={page.lockedReason}
          group={page.repo}
          empty={looking ?? gt`No skills in this repo`}
        />
      ) : null}
      {isWindows ? null : <TeamSkills page={page} />}
      <Group
        id="personal-skills"
        title={gt`Personal`}
        description={gt`From ${{ folders: formatConjunctionList(folders, locale, m) }}`}
        lockedReason={page.lockedReason}
        group={page.personal}
        empty={looking ?? gt`No personal skills`}
      />
      <SettingsSection id="agent-skills" title={gt`From your agents`} variant="plain">
        <div className="space-y-2">
          <FoldedGroup
            id="built-in-skills"
            title={gt`Built in`}
            group={page.builtIn}
            empty={looking ?? gt`None`}
          />
          <FoldedGroup
            id="plugin-skills"
            title={gt`Plugins`}
            group={page.plugins}
            empty={looking ?? gt`None`}
          />
        </div>
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function Group({
  id,
  title,
  description,
  lockedReason,
  group,
  empty,
}: {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly lockedReason: string | undefined;
  readonly group: SkillGroup;
  readonly empty: string;
}) {
  const gt = useGT();
  const onCount = useOnCount();
  const isEmpty = group.skills.length === 0;
  return (
    <SettingsSection
      id={id}
      title={title}
      titleAction={
        isEmpty ? null : (
          <span className="ms-1.5 text-xs text-muted-foreground">{onCount(group.skills)}</span>
        )
      }
      description={description}
      headerAction={
        isEmpty ? null : (
          <ManagedControl reason={lockedReason}>
            <Button
              size="sm"
              variant="outline"
              disabled={lockedReason !== undefined}
              onClick={group.turnAllOff}
            >
              {gt`Turn all off`}
            </Button>
          </ManagedControl>
        )
      }
    >
      {isEmpty ? <SettingsRow title={empty} /> : <SkillTable skills={group.skills} />}
    </SettingsSection>
  );
}

function FoldedGroup({
  id,
  title,
  group: { skills },
  empty,
}: {
  readonly id: string;
  readonly title: string;
  readonly group: SkillGroup;
  readonly empty: string;
}) {
  const onCount = useOnCount();
  const isEmpty = skills.length === 0;
  return (
    <FoldedSettingsSection id={id} title={title} summary={isEmpty ? empty : onCount(skills)}>
      {isEmpty ? <SettingsRow title={empty} /> : <SkillTable skills={skills} />}
    </FoldedSettingsSection>
  );
}
