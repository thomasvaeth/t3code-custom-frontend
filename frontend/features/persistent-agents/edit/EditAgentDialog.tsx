import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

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
import { useServerConfigs } from "~/state/entities";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { pinnedAgentName } from "../agentName";
import { AvatarPicker } from "../avatars/AvatarPicker";
import { saveAvatar, useThreadAvatar } from "../avatars/avatars";
import {
  type AgentSchedule,
  agentScheduledTaskId,
  agentScheduleOf,
  DEFAULT_AGENT_SCHEDULE,
  scheduleProblem,
  supportsAgentSchedules,
} from "../schedule/agentSchedule";
import { AgentScheduleFields } from "../schedule/AgentScheduleFields";
import { useSaveAgentSchedule } from "./useSaveAgentSchedule";

export function EditAgentDialog({
  thread,
  close,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly close: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { environmentId, id: threadId } = thread;
  const ref = scopeThreadRef(environmentId, threadId);
  const connected = useConnectedEnvironmentIds().includes(environmentId);
  const server = useServerConfigs().get(environmentId);
  const supported = server !== undefined && supportsAgentSchedules(server.environment);
  const { data, error: loadError } = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
    messages,
  );
  const task = data?.tasks.find((task) => task.id === agentScheduledTaskId(threadId));
  const savedTimes = task && agentScheduleOf(task);
  const saveSchedule = useSaveAgentSchedule(ref, task);

  const inFlight = useRef(false);
  const { avatar: savedAvatar } = useThreadAvatar(ref);
  const [avatar, setAvatar] = useState(savedAvatar);
  // undefined until the user changes the schedule, so the fields show the saved one until then.
  const [edited, setEdited] = useState<{ schedule: AgentSchedule | null; hadTask: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const schedule = edited ? edited.schedule : (task?.enabled && savedTimes) || null;

  function scheduleNote() {
    if (!connected) return gt`Connect to the agent’s machine to change the schedule.`;
    if (supported && loadError) return gt`Could not load the schedule: ${loadError}`;
    if (!server || (supported && !data)) return gt`Loading the schedule…`;
    if (edited?.hadTask && !task) return gt`This schedule no longer exists.`;
    if (task && task.threadId !== threadId) {
      return gt`This schedule no longer runs in the agent’s thread. To bring it back, choose the agent’s project and thread in Settings → Scheduled tasks.`;
    }
    if (savedTimes === null) {
      return gt`This schedule has custom times. Edit or pause it under Automations in the agent’s thread.`;
    }
    return null;
  }
  const note = scheduleNote();
  const problem = edited?.schedule && scheduleProblem(edited.schedule);

  async function submit() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (edited) await saveSchedule(edited.schedule);
      saveAvatar(ref, avatar);
      close();
    } catch (cause) {
      setError(thrownErrorMessage(cause, messages) ?? gt`Could not save the agent.`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) close();
      }}
    >
      <DialogPopup showCloseButton={!busy} className="max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Edit agent`}</DialogTitle>
            <DialogDescription>
              {gt`Change the avatar and schedule of ${pinnedAgentName(thread)}. To change its job, send it a message.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <AvatarPicker avatar={avatar} onChange={setAvatar} disabled={busy} />
            {note ? (
              <div className="grid gap-1">
                <span className="text-sm font-medium">{gt`Schedule`}</span>
                <p className="text-xs text-muted-foreground">{note}</p>
              </div>
            ) : (
              <AgentScheduleFields
                schedule={schedule}
                initialSchedule={savedTimes ?? DEFAULT_AGENT_SCHEDULE}
                onChange={(schedule) => setEdited({ schedule, hadTask: task !== undefined })}
                supported={supported}
                disabled={busy}
              />
            )}
          </DialogPanel>
          {error ? (
            <p role="alert" className="px-6 pt-2 pb-4 text-sm text-destructive">
              {error}
            </p>
          ) : (
            !note &&
            !task &&
            schedule && (
              <p className="px-6 pt-2 pb-4 text-xs text-muted-foreground">{gt`Saving also sends the agent a message, so it can get its notes ready for the checks.`}</p>
            )
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              {gt`Cancel`}
            </Button>
            <Button type="submit" disabled={busy || Boolean(problem) || Boolean(edited && note)}>
              {busy ? gt`Saving…` : gt`Save`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
