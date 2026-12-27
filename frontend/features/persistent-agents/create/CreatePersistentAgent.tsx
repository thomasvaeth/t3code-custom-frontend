import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useGT, useMessages } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { TraitsPicker } from "~/components/chat/TraitsPicker";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import { mergeEnvironmentSettings, useClientSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import {
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "~/providerInstances";
import { useServerConfigs } from "~/state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "~/state/environments";
import { EMPTY_SERVER_PROVIDERS } from "~/state/server";
import { persistentAgentName } from "../agentName";
import { AvatarPicker } from "../avatars/AvatarPicker";
import { randomAvatar } from "../avatars/avatars";
import {
  DEFAULT_AGENT_SCHEDULE,
  scheduleProblem,
  supportsAgentSchedules,
} from "../schedule/agentSchedule";
import { AgentScheduleFields } from "../schedule/AgentScheduleFields";
import { AGENT_ROLES } from "./agentRoles";
import { defaultAgentModel } from "./agentSetup";
import { type AgentDraft, type UnfinishedAgent, useCreateAgent } from "./useCreateAgent";

interface AgentProps {
  readonly machines: readonly { id: EnvironmentId; label: string }[];
  readonly preferredMachine: EnvironmentId | null;
  readonly projects: readonly EnvironmentProject[];
  readonly onCreated: (ref: ScopedThreadRef) => void;
}

type RoleFields = Pick<AgentDraft, "name" | "job" | "schedule">;

export function CreatePersistentAgent(props: AgentProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unfinished, setUnfinished] = useState<UnfinishedAgent | null>(null);
  const label = unfinished ? gt`Finish agent setup` : gt`Add agent`;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button type="button" size="icon-tiny" variant="ghost-muted" />}
        aria-label={label}
        title={label}
      >
        <PlusIcon aria-hidden />
      </DialogTrigger>
      {/* A form whose agent is unfinished outlives the closed dialog, so the retry isn't lost. */}
      {(open || unfinished) && (
        <AgentForm
          {...props}
          title={label}
          busy={busy}
          setBusy={setBusy}
          unfinished={unfinished}
          setUnfinished={setUnfinished}
          close={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}

function AgentForm({
  machines,
  preferredMachine,
  projects,
  onCreated,
  title,
  busy,
  setBusy,
  unfinished,
  setUnfinished,
  close,
}: AgentProps & {
  title: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
  unfinished: UnfinishedAgent | null;
  setUnfinished: (agent: UnfinishedAgent | null) => void;
  close: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const roleFieldId = useId();
  const nameId = useId();
  const jobId = useId();
  const machineId = useId();
  const projectId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  // An empty string is the form without a role.
  const [roleName, setRoleName] = useState("");
  // Every role keeps its own edits, so switching between them never loses what was typed.
  const [edits, setEdits] = useState<Readonly<Record<string, Partial<RoleFields>>>>({});
  const role = AGENT_ROLES.find((r) => r.name === roleName);
  const { name, job, schedule }: RoleFields = {
    name: role ? messages(role.name) : "",
    job: role?.job ?? "",
    schedule: role?.schedule ?? null,
    ...edits[roleName],
  };
  const [avatar, setAvatar] = useState(randomAvatar);
  const [machineValue, setMachineValue] = useState(
    () => machines.find((m) => m.id === preferredMachine)?.id ?? machines[0]?.id,
  );
  // An empty string denotes Scratch. null lets the machine supply the initial choice.
  const [projectValue, setProjectValue] = useState<string | null>(null);
  const [picked, setPicked] = useState<ModelSelection | null>(null);
  const { createAgent, error, clearError } = useCreateAgent({
    unfinished,
    setUnfinished,
    setBusy,
    onCreated: (ref) => {
      close();
      onCreated(ref);
    },
  });

  const configs = useServerConfigs();
  const providerMap = useEnvironmentProvidersIgnoringCheckedAt();
  const clientSettings = useClientSettings();
  const singleMachine = machines.length === 1 ? machines[0] : undefined;
  const machine = machines.find((m) => m.id === (machineValue ?? singleMachine?.id));
  const server = machine && configs.get(machine.id);
  const providers = (machine && providerMap.get(machine.id)) ?? EMPTY_SERVER_PROVIDERS;
  const choices = projects.filter(
    (p) => p.environmentId === machine?.id && !p.isScratch && p.archivedAt == null,
  );
  const scratchAvailable = server?.scratchWorkspaceRoot != null;
  const projectChoiceCount = server ? choices.length + Number(scratchAvailable) : 0;
  const singleProject = projectChoiceCount === 1 ? choices[0] : undefined;
  const defaultProjectValue = scratchAvailable ? "" : (singleProject?.id ?? null);
  const selectedProjectValue = projectValue ?? defaultProjectValue;
  const project = choices.find((p) => p.id === selectedProjectValue);
  const ownFolder = selectedProjectValue === "" && scratchAvailable;
  // Keep a default once shown so a change in the list cannot silently switch the workspace.
  if (machineValue === undefined && singleMachine) setMachineValue(singleMachine.id);
  if (projectValue === null && defaultProjectValue !== null) setProjectValue(defaultProjectValue);
  const id = project?.id ?? null;
  const settings = server && resolveProjectSettings(server.settings, id, project).settings;
  const entries = server ? providerInstanceEntriesFor(providers, server.settings, id) : [];
  const initial = settings?.defaultModelSelection;
  const available = (model: ModelSelection) =>
    entries.some(
      (entry) => entry.instanceId === model.instanceId && entry.enabled && entry.isAvailable,
    );
  const model =
    picked ??
    defaultAgentModel(entries, initial?.instanceId) ??
    (initial && available(initial)
      ? initial
      : server && resolveProjectDefaultProviderModelSelection(providers, server.settings, id));
  const activeEntry = entries.find((entry) => entry.instanceId === model?.instanceId);
  const canSchedule = server !== undefined && supportsAgentSchedules(server.environment);
  const isUnfinished = unfinished !== null;
  const cleanName = persistentAgentName(name.trim()) ?? name.trim();
  const locked = busy || isUnfinished;
  const draft: AgentDraft | null =
    cleanName &&
    job.trim() &&
    machine &&
    settings &&
    (ownFolder || project) &&
    model &&
    available(model) &&
    !(schedule && (!canSchedule || scheduleProblem(schedule)))
      ? {
          name: cleanName,
          job: job.trim(),
          avatar,
          environmentId: machine.id,
          projectId: id,
          model,
          runtimeMode: settings.defaultRuntimeMode,
          schedule,
        }
      : null;
  const noRole = gt`No role`;
  const scratchLabel = gt`No project, own folder`;
  const selectedProjectLabel = ownFolder ? scratchLabel : project?.title;

  function edit(change: Partial<RoleFields>) {
    setEdits((all) => ({ ...all, [roleName]: { ...all[roleName], ...change } }));
  }

  function selectMachine(value: EnvironmentId) {
    setMachineValue(value);
    setProjectValue(null);
    setPicked(null);
    clearError();
  }

  function selectProject(value: string) {
    setProjectValue(value);
    setPicked(null);
    clearError();
  }

  return (
    <DialogPopup
      initialFocus={isUnfinished ? submitButton : nameInput}
      showCloseButton={!busy}
      className="max-w-md"
    >
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void createAgent(draft);
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isUnfinished
              ? gt`The agent exists, but setup didn’t finish.`
              : gt`An agent is a pinned thread that remembers its job. T3 Code sends the job as its first message.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-1.5">
            <Label htmlFor={roleFieldId}>{gt`Start from a role`}</Label>
            <Select<string>
              value={roleName}
              onValueChange={(value) => {
                setRoleName(value ?? "");
                clearError();
              }}
              disabled={locked}
            >
              <SelectTrigger id={roleFieldId} aria-describedby={`${roleFieldId}-hint`}>
                <SelectValue>{role ? messages(role.name) : noRole}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="">{noRole}</SelectItem>
                {AGENT_ROLES.map((r) => (
                  <SelectItem key={r.name} value={r.name}>
                    {messages(r.name)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <p id={`${roleFieldId}-hint`} className="text-xs text-muted-foreground">
              {gt`Fills in the name, job, and schedule. You can still change them.`}
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={nameId}>{gt`Name`}</Label>
            <Input
              ref={nameInput}
              id={nameId}
              value={name}
              onChange={(event) => edit({ name: event.target.value })}
              placeholder={gt`Agent name`}
              disabled={locked}
            />
          </div>
          <AvatarPicker avatar={avatar} onChange={setAvatar} disabled={locked} />
          <div className="grid gap-1.5">
            <Label htmlFor={jobId}>{gt`Job`}</Label>
            <Textarea
              id={jobId}
              value={job}
              onChange={(event) => edit({ job: event.target.value })}
              placeholder={gt`What should the agent take care of?`}
              disabled={locked}
            />
          </div>
          <div className="grid gap-1.5">
            {machines.length > 1 ? (
              <Label htmlFor={machineId}>{gt`Machine`}</Label>
            ) : (
              <span className="text-sm font-medium">{gt`Machine`}</span>
            )}
            {machines.length > 1 ? (
              <Select
                value={machine?.id ?? null}
                onValueChange={(value) => {
                  if (value && value !== machine?.id) selectMachine(value);
                }}
                disabled={locked}
              >
                <SelectTrigger id={machineId}>
                  <SelectValue placeholder={gt`Choose a machine`}>{machine?.label}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {machines.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            ) : machine ? (
              <p className="text-sm">{machine.label}</p>
            ) : singleMachine ? (
              <Button
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => selectMachine(singleMachine.id)}
              >
                {gt`Use ${singleMachine.label}`}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">{gt`Connect to a machine with permission to create threads.`}</p>
            )}
          </div>
          <div className="grid gap-1.5">
            {projectChoiceCount > 1 ? (
              <Label htmlFor={projectId}>{gt`Default workspace`}</Label>
            ) : (
              <span className="text-sm font-medium">{gt`Default workspace`}</span>
            )}
            {projectChoiceCount > 1 ? (
              <Select<string>
                value={ownFolder ? "" : (project?.id ?? null)}
                onValueChange={(value) => {
                  if (value !== null && value !== selectedProjectValue) selectProject(value);
                }}
                disabled={locked}
              >
                <SelectTrigger id={projectId}>
                  <SelectValue placeholder={gt`Choose a workspace`}>
                    {selectedProjectLabel}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {scratchAvailable && <SelectItem value="">{scratchLabel}</SelectItem>}
                  {choices.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            ) : selectedProjectLabel !== undefined ? (
              <p className="text-sm">{selectedProjectLabel}</p>
            ) : defaultProjectValue !== null ? (
              <Button
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => selectProject(defaultProjectValue)}
              >
                {gt`Use ${singleProject?.title ?? scratchLabel}`}
              </Button>
            ) : server ? (
              <p className="text-sm text-muted-foreground">{gt`Add a project on this machine before creating an agent.`}</p>
            ) : null}
          </div>
          <div className="grid justify-items-start gap-1.5">
            <span className="text-sm font-medium">{gt`Model`}</span>
            {machine && settings && model ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <ProviderModelPicker
                  environmentId={machine.id}
                  disabled={locked}
                  activeInstanceId={model.instanceId}
                  model={model.model}
                  lockedProvider={null}
                  triggerAriaLabel={gt`Model`}
                  instanceEntries={entries}
                  modelOptionsByInstance={getCustomModelOptionsByInstance(
                    mergeEnvironmentSettings(settings, clientSettings),
                    providers,
                    model.instanceId,
                    model.model,
                  )}
                  isComposerOwned={false}
                  onInstanceModelChange={(instanceId, slug) =>
                    setPicked(pickModelSelection(model, instanceId, slug))
                  }
                />
                {activeEntry && (
                  <TraitsPicker
                    provider={activeEntry.driverKind}
                    models={activeEntry.models}
                    model={model.model}
                    modelOptions={model.options ?? []}
                    allowPromptInjectedEffort={false}
                    disabled={locked}
                    onModelOptionsChange={(options) =>
                      setPicked(createModelSelection(model.instanceId, model.model, options))
                    }
                  />
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{gt`No model available on this machine.`}</p>
            )}
          </div>
          {server && (
            <AgentScheduleFields
              key={roleName}
              schedule={schedule}
              initialSchedule={role?.schedule ?? DEFAULT_AGENT_SCHEDULE}
              onChange={(next) => edit({ schedule: next })}
              supported={canSchedule}
              disabled={locked}
            />
          )}
        </DialogPanel>
        {error && (
          <p role="alert" className="px-6 pt-2 pb-4 text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setUnfinished(null);
              close();
            }}
          >
            {isUnfinished ? gt`Leave as is` : gt`Cancel`}
          </Button>
          <Button ref={submitButton} type="submit" disabled={busy || (!isUnfinished && !draft)}>
            {isUnfinished
              ? busy
                ? gt`Finishing setup…`
                : gt`Retry setup`
              : busy
                ? gt`Adding agent…`
                : gt`Add agent`}
          </Button>
        </DialogFooter>
      </form>
    </DialogPopup>
  );
}
