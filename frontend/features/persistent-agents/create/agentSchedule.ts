import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import type { ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import { msg } from "gt-react";

/** When an agent does its job without being asked. Times are HH:MM on the agent's machine. */
export interface AgentSchedule {
  readonly everyMinutes: number;
  /** 0 is Sunday. */
  readonly days: readonly number[];
  readonly from: string;
  /** Checks stop at this time, and 00:00 is the end of the day. Once a day ignores it. */
  readonly until: string;
}

export const ONCE_A_DAY = 24 * 60;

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
    return { schedule: { type: "fixed_time", timeOfDay: from, weekdays: days } };
  }
  // `date` numbers Sunday 7 instead of 0.
  const dateDays = days.map((day) => day || 7).join("");
  const [start, end] = [from, endTime(schedule)].map((time) => time.replace(":", ""));
  return {
    schedule: { type: "interval", everyMs: everyMinutes * 60_000 },
    gateScript: `days=${dateDays} from=${start} until=${end}; set -- $(date '+%u %H%M'); case $1 in [$days]) [ $2 -ge $from ] && [ $2 -lt $until ];; *) false;; esac`,
  };
}
