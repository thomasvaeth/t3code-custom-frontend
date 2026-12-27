// oxlint-disable-next-line effecttsgo/node-builtin-import -- runs one short shell script.
import * as NodeChildProcess from "node:child_process";

import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { expect, it } from "vite-plus/test";

import {
  agentScheduleOf,
  DEFAULT_AGENT_SCHEDULE,
  ONCE_A_DAY,
  scheduledTaskTiming,
  scheduleProblem,
} from "./agentSchedule";

const workWeek = DEFAULT_AGENT_SCHEDULE;
const sundayNight = { ...workWeek, days: [0], from: "20:00", until: "00:00" };

/** Runs the script as T3 Code does, with the machine's clock held at `time`. */
function checksAt(gateScript: string, time: string) {
  const at = Date.parse(time) / 1000;
  // The first form is GNU's and the second is macOS's.
  const clock = `date() { command date -d @${at} "$@" 2>/dev/null || command date -r ${at} "$@"; }`;
  const { status } = NodeChildProcess.spawnSync("/bin/sh", ["-c", `${clock}\n${gateScript}`], {
    env: { PATH: "/usr/bin:/bin", TZ: "UTC" },
  });
  return status === 0;
}

it.each([
  { when: "before the hours start", schedule: workWeek, time: "2026-01-05T08:59Z", runs: false },
  { when: "as the hours start", schedule: workWeek, time: "2026-01-05T09:00Z", runs: true },
  { when: "just before they end", schedule: workWeek, time: "2026-01-09T16:59Z", runs: true },
  { when: "as the hours end", schedule: workWeek, time: "2026-01-09T17:00Z", runs: false },
  { when: "on a day off", schedule: workWeek, time: "2026-01-10T12:00Z", runs: false },
  { when: "up to midnight", schedule: sundayNight, time: "2026-01-11T23:59Z", runs: true },
])("checks only inside the chosen hours: $when", ({ schedule, time, runs }) => {
  expect(checksAt(scheduledTaskTiming(schedule).gateScript!, time)).toBe(runs);
});

it("keeps the hours on one line, because T3 Code's editor drops line breaks", () => {
  expect(scheduledTaskTiming(workWeek).gateScript).not.toContain("\n");
});

it.each([
  { hours: "that end before they start", from: "17:00", until: "09:00", works: false },
  { hours: "that every check could miss", from: "09:00", until: "09:29", works: false },
  { hours: "that fit one check", from: "09:00", until: "09:30", works: true },
  { hours: "that end at midnight", from: "20:00", until: "00:00", works: true },
  { hours: "with a cleared time", from: "09:00", until: "", works: false },
])("allows only hours a check can run in: $hours", ({ from, until, works }) => {
  expect(scheduleProblem({ ...workWeek, from, until }) === null).toBe(works);
});

it.each([
  { kind: "work hours", schedule: workWeek },
  { kind: "hours up to midnight", schedule: sundayNight },
  { kind: "once a day", schedule: { ...workWeek, everyMinutes: ONCE_A_DAY, from: "08:30" } },
])("reads $kind back from the saved task", ({ schedule }) => {
  expect(agentScheduleOf(scheduledTaskTiming(schedule) as ScheduledTask)).toEqual(schedule);
});

it("reads a daily time that T3 Code's own form saved", () => {
  const schedule = { type: "fixed_time", timeOfDay: "9:05" } as const;
  expect(agentScheduleOf({ schedule })).toMatchObject({
    everyMinutes: ONCE_A_DAY,
    days: [1, 2, 3, 4, 5, 6, 0],
    from: "09:05",
  });
});

const { gateScript } = scheduledTaskTiming(workWeek) as { gateScript: string };
const everyHalfHour = { type: "interval", everyMs: 1_800_000 } as const;

it.each<{ change: string; task: Pick<ScheduledTask, "schedule" | "gateScript"> }>([
  {
    change: "another interval",
    task: { schedule: { type: "interval", everyMs: 60_000 }, gateScript },
  },
  { change: "no hours", task: { schedule: everyHalfHour } },
  {
    change: "a time that doesn't exist",
    task: { schedule: everyHalfHour, gateScript: gateScript.replace("0900", "0960") },
  },
  {
    change: "an extra condition",
    task: { schedule: everyHalfHour, gateScript: `${gateScript} && true` },
  },
  {
    change: "a daily time with a script",
    task: { schedule: { type: "fixed_time", timeOfDay: "09:00" }, gateScript },
  },
])("doesn't read a task that was given $change", ({ task }) => {
  expect(agentScheduleOf(task)).toBeNull();
});
