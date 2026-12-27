import { CommandId, ScheduledTaskId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import type { ScheduledTask, ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import { msg } from "gt-react";

/** When an agent does its job without being asked. Times are HH:MM on the agent's machine. */
export interface AgentSchedule {
  readonly everyMinutes: (typeof FREQUENCIES)[number]["minutes"];
  /** At least one. 0 is Sunday. */
  readonly days: readonly number[];
  readonly from: string;
  /** Checks stop at this time, and 00:00 is the end of the day. Once a day ignores it. */
  readonly until: string;
}

export const ONCE_A_DAY = 1440 as const;

export const FREQUENCIES = [
  { minutes: 15, label: msg("Every 15 minutes") },
  { minutes: 30, label: msg("Every 30 minutes") },
  { minutes: 60, label: msg("Every hour") },
  { minutes: ONCE_A_DAY, label: msg("Once a day") },
] as const;

export const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

export const DEFAULT_AGENT_SCHEDULE: AgentSchedule = {
  everyMinutes: 30,
  days: [1, 2, 3, 4, 5],
  from: "09:00",
  until: "17:00",
};

/** Older servers ignore the session mode and hours, and Windows can't run the hours script. */
export function supportsAgentSchedules({ capabilities, platform }: ExecutionEnvironmentDescriptor) {
  return (
    capabilities.scheduledTaskThreadModes === true &&
    capabilities.scheduledTaskGateScripts === true &&
    platform.os !== "windows"
  );
}

const endTime = ({ until }: AgentSchedule) => (until === "00:00" ? "24:00" : until);
const minuteOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The reason these times can't work, or null when they can. */
export function scheduleProblem(schedule: AgentSchedule) {
  const { everyMinutes, from, until } = schedule;
  if (!from) return msg("Enter a time.");
  if (everyMinutes === ONCE_A_DAY) return null;
  if (!until) return msg("Enter a time.");
  const minutes = minuteOfDay(endTime(schedule)) - minuteOfDay(from);
  if (minutes <= 0) return msg("Choose an end time after the start time.");
  // T3 Code doesn't line intervals up with the hours, so every check could miss a shorter window.
  if (minutes < everyMinutes)
    return msg("Choose hours at least as long as the time between checks.");
  return null;
}

/**
 * T3 Code intervals run around the clock, so a gate script keeps them inside the chosen hours.
 * T3 Code runs it with /bin/sh before each check and skips the check unless it exits with 0.
 * T3 Code edits the script in a one-line field that drops line breaks, so it has to work as one
 * line, with the values to edit first.
 */
export function scheduledTaskTiming(
  schedule: AgentSchedule,
): Pick<ScheduledTaskUpsertInput, "schedule" | "gateScript"> {
  const { everyMinutes, days, from } = schedule;
  if (everyMinutes === ONCE_A_DAY) {
    // T3 Code keeps an earlier interval's script unless null clears it.
    return { schedule: { type: "fixed_time", timeOfDay: from, weekdays: days }, gateScript: null };
  }
  // `date` numbers Sunday 7 instead of 0.
  const dateDays = days.map((day) => day || 7).join("");
  const [start, end] = [from, endTime(schedule)].map((time) => time.replace(":", ""));
  return {
    schedule: { type: "interval", everyMs: everyMinutes * 60_000 },
    gateScript: `days=${dateDays} from=${start} until=${end}; set -- $(date '+%u %H%M'); case $1 in [$days]) [ $2 -ge $from ] && [ $2 -lt $until ];; *) false;; esac`,
  };
}

/**
 * Reads the times back from an agent's task, or returns null if someone edited it into something
 * the schedule fields can't show, such as another interval or gate script.
 */
export function agentScheduleOf({
  schedule,
  gateScript,
}: Pick<ScheduledTask, "schedule" | "gateScript">): AgentSchedule | null {
  if (schedule.type === "fixed_time" && !gateScript) {
    const { timeOfDay, weekdays } = schedule;
    return {
      ...DEFAULT_AGENT_SCHEDULE,
      everyMinutes: ONCE_A_DAY,
      // T3 Code's own form leaves the days out for every day and allows times like 9:05.
      days: weekdays?.length ? weekdays : WEEK,
      from: timeOfDay.padStart(5, "0"),
    };
  }
  const script =
    /^days=([1-7]+) from=([01]\d|2[0-3])([0-5]\d) until=([01]\d|2[0-4])([0-5]\d);/.exec(
      gateScript ?? "",
    );
  if (schedule.type !== "interval" || !script) return null;
  const frequency = FREQUENCIES.find(({ minutes }) => minutes * 60_000 === schedule.everyMs);
  if (!frequency) return null;
  const [, days = "", fromHour, fromMinute, untilHour, untilMinute] = script;
  const times: AgentSchedule = {
    everyMinutes: frequency.minutes,
    days: Array.from(days, (day) => Number(day) % 7),
    from: `${fromHour}:${fromMinute}`,
    until: untilHour === "24" ? "00:00" : `${untilHour}:${untilMinute}`,
  };
  return scheduledTaskTiming(times).gateScript === gateScript ? times : null;
}

const scheduleCommandId = (threadId: ThreadId) =>
  CommandId.make(`persistent-agent-schedule-${threadId}`);

/** T3 Code derives a new task's ID from the command that saves it. */
export const agentScheduledTaskId = (threadId: ThreadId) =>
  ScheduledTaskId.make(`scheduled-task:${scheduleCommandId(threadId)}`);

/**
 * The scheduled task that has an agent do its job at set times. Its fixed ID means that saving it
 * again updates the task instead of adding another.
 */
export function agentScheduledTask({
  schedule,
  threadId,
  ...task
}: Pick<
  ScheduledTaskUpsertInput,
  "title" | "prompt" | "projectId" | "modelSelection" | "runtimeMode"
> & {
  readonly schedule: AgentSchedule;
  readonly threadId: ThreadId;
}): ScheduledTaskUpsertInput {
  return {
    ...task,
    ...scheduledTaskTiming(schedule),
    commandId: scheduleCommandId(threadId),
    enabled: true,
    threadId,
    threadMode: "fresh_session",
    workspaceStrategy: { type: "root" },
    interactionMode: "default",
    creationSource: "web",
  };
}
