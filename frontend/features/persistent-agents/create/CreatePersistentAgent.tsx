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
import { AVATAR_IDS, AVATARS, randomAvatar } from "../avatars/avatars";
import { PersistentAgentAvatar } from "../avatars/PersistentAgentAvatar";
import { type AgentSchedule, scheduleProblem, supportsAgentSchedules } from "./agentSchedule";
import { AgentScheduleFields } from "./AgentScheduleFields";
import { defaultAgentModel } from "./agentSetup";
import { type AgentDraft, type UnfinishedAgent, useCreateAgent } from "./useCreateAgent";

interface AgentProps {
  readonly machines: readonly { id: EnvironmentId; label: string }[];
  readonly preferredMachine: EnvironmentId | null;
  readonly projects: readonly EnvironmentProject[];
  readonly onCreated: (ref: ScopedThreadRef) => void;
}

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
  const nameId = useId();
  const avatarGroupId = useId();
  const jobId = useId();
  const machineId = useId();
  const projectId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState(randomAvatar);
  const [job, setJob] = useState("");
  const [machineValue, setMachineValue] = useState(
    () => machines.find((m) => m.id === preferredMachine)?.id ?? machines[0]?.id,
  );
  // An empty string denotes Scratch. null lets the machine supply the initial choice.
  const [projectValue, setProjectValue] = useState<string | null>(null);
  const [picked, setPicked] = useState<ModelSelection | null>(null);
  const [schedule, setSchedule] = useState<AgentSchedule | null>(null);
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
  const scratchLabel = gt`No project, own folder`;
  const selectedProjectLabel = ownFolder ? scratchLabel : project?.title;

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
            <Label htmlFor={nameId}>{gt`Name`}</Label>
            <Input
              ref={nameInput}
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={gt`Design System`}
              disabled={locked}
            />
          </div>
          <fieldset disabled={locked} className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium">{gt`Avatar`}</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {AVATAR_IDS.map((id) => (
                <label key={id} className="relative min-w-0">
                  <input
                    className="peer sr-only"
                    type="radio"
                    name={avatarGroupId}
                    value={id}
                    checked={avatar === id}
                    onChange={() => setAvatar(id)}
                  />
                  <span className="flex h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-border text-muted-foreground hover:bg-muted/50 peer-checked:border-ring peer-checked:bg-accent peer-checked:text-accent-foreground peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-ring peer-disabled:cursor-default peer-disabled:opacity-60">
                    <PersistentAgentAvatar avatar={id} className="size-12 shrink-0" />
                    <span className="w-full truncate px-1 text-center text-2xs">
                      {messages(AVATARS[id].label)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor={jobId}>{gt`Job`}</Label>
            <Textarea
              id={jobId}
              value={job}
              onChange={(event) => setJob(event.target.value)}
              placeholder={gt`Coordinate component builds and get two independent reviews for each change.`}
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
              schedule={schedule}
              onChange={setSchedule}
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
