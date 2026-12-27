import { msg } from "gt-react";

import type { AgentSchedule } from "../schedule/agentSchedule";

interface AgentRole {
  readonly name: string;
  readonly job: string;
  /** Times such as `DEFAULT_AGENT_SCHEDULE`, or null when the agent only works when asked. */
  readonly schedule: AgentSchedule | null;
}

/** Placeholders for ready-made agents. Replace them with real ones that have different names. */
export const AGENT_ROLES: readonly AgentRole[] = [
  {
    name: msg("Role 1"),
    job: "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
    schedule: null,
  },
  {
    name: msg("Role 2"),
    job: "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
    schedule: null,
  },
  {
    name: msg("Role 3"),
    job: "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.",
    schedule: null,
  },
];
