import { weekdayShortLabel } from "@t3tools/client-runtime/weekday-label";
import { useGT, useLocale, useMessages } from "gt-react";
import { type Ref, useId, useState } from "react";

import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import {
  type AgentSchedule,
  FREQUENCIES,
  ONCE_A_DAY,
  scheduleProblem,
  WEEK,
} from "./agentSchedule";

export function AgentScheduleFields({
  schedule,
  initialSchedule,
  onChange,
  supported,
  disabled,
}: {
  /** null when the agent only works when asked. */
  readonly schedule: AgentSchedule | null;
  /** What turning the switch on starts with. */
  readonly initialSchedule: AgentSchedule;
  readonly onChange: (schedule: AgentSchedule | null) => void;
  /** Whether the chosen machine can run schedules. One that is already set has to be turned off. */
  readonly supported: boolean;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const id = useId();
  const [turnedOn, setTurnedOn] = useState(false);
  const blocked = schedule !== null && !supported;
  return (
    <>
      <div
        ref={blocked ? scrollIntoView : undefined}
        className="flex items-center justify-between gap-3"
      >
        <div className="grid gap-1">
          <Label htmlFor={`${id}-on`}>{gt`Schedule`}</Label>
          <p
            id={`${id}-about`}
            aria-live="polite"
            className={cn("text-xs", blocked ? "text-destructive" : "text-muted-foreground")}
          >
            {supported
              ? gt`The agent does its job at set times and reports in its thread when there’s something new.`
              : gt`This machine can’t run schedules. They need macOS or Linux and T3 Code 0.1.17 or later.`}
            {blocked && <> {gt`Turn this off or choose another machine.`}</>}
          </p>
        </div>
        <Switch
          id={`${id}-on`}
          aria-describedby={`${id}-about`}
          checked={schedule !== null}
          onCheckedChange={(on) => {
            setTurnedOn(on);
            onChange(on ? initialSchedule : null);
          }}
          disabled={disabled || (!supported && !schedule)}
        />
      </div>
      {schedule && supported && (
        <TimeFields
          ref={turnedOn ? scrollIntoView : undefined}
          schedule={schedule}
          onChange={onChange}
          disabled={disabled}
        />
      )}
    </>
  );
}

/** The schedule comes last, so a short window could hide its fields or the problem with it. */
function scrollIntoView(element: HTMLElement | null) {
  element?.scrollIntoView({ block: "nearest" });
}

function TimeFields({
  ref,
  schedule,
  onChange,
  disabled,
}: {
  readonly ref: Ref<HTMLDivElement> | undefined;
  readonly schedule: AgentSchedule;
  readonly onChange: (schedule: AgentSchedule) => void;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const id = useId();
  const daily = schedule.everyMinutes === ONCE_A_DAY;
  const problem = scheduleProblem(schedule);
  const frequency = FREQUENCIES.find(({ minutes }) => minutes === schedule.everyMinutes);

  function timeInput(field: "from" | "until", label: string) {
    return (
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-${field}`}>{label}</Label>
        <Input
          nativeInput
          type="time"
          id={`${id}-${field}`}
          value={schedule[field]}
          onChange={(event) => onChange({ ...schedule, [field]: event.target.value })}
          aria-describedby={`${id}-hint`}
          aria-invalid={problem !== null || undefined}
          disabled={disabled}
        />
      </div>
    );
  }

  return (
    <div ref={ref} className="space-y-4">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-frequency`}>{gt`How often`}</Label>
        <Select
          value={schedule.everyMinutes}
          onValueChange={(everyMinutes) => {
            if (everyMinutes !== null) onChange({ ...schedule, everyMinutes });
          }}
          disabled={disabled}
        >
          <SelectTrigger id={`${id}-frequency`}>
            <SelectValue>{frequency && messages(frequency.label)}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {FREQUENCIES.map(({ minutes, label }) => (
              <SelectItem key={minutes} value={minutes}>
                {messages(label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <span id={`${id}-days`} className="text-sm font-medium">{gt`Days`}</span>
        <ToggleGroup
          multiple
          variant="outline"
          size="sm"
          className="w-full"
          aria-labelledby={`${id}-days`}
          value={schedule.days.map(String)}
          onValueChange={(values) => {
            const days = WEEK.filter((day) => values.includes(String(day)));
            if (days.length > 0) onChange({ ...schedule, days });
          }}
          disabled={disabled}
        >
          {WEEK.map((day) => (
            <Toggle key={day} value={String(day)} className="min-w-0 flex-1">
              {weekdayShortLabel(day, locale)}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      <div className="grid gap-1.5">
        <div className="grid grid-cols-2 gap-3">
          {timeInput("from", daily ? gt`At` : gt`From`)}
          {!daily && timeInput("until", gt`Until`)}
        </div>
        <p
          id={`${id}-hint`}
          aria-live="polite"
          className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}
        >
          {problem ? messages(problem) : gt`Times use the clock on the agent’s machine.`}
        </p>
      </div>
    </div>
  );
}
