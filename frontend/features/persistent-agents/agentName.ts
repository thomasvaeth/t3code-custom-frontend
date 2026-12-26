export const agentPrefix = "Agent: ";

/** The name after the prefix, or null when the title doesn't name an agent. */
export function persistentAgentName(title: string): string | null {
  if (!title.startsWith(agentPrefix)) return null;
  return title.slice(agentPrefix.length).trim() || null;
}

/**
 * The rule that makes a thread an agent: it's pinned and its title starts with the prefix. T3 Code
 * keeps no other record of agents, so renaming or unpinning the thread turns it back into a regular
 * one.
 */
export function pinnedAgentName(thread: {
  readonly title: string;
  readonly pinnedAt: string | null;
}) {
  return thread.pinnedAt != null ? persistentAgentName(thread.title) : null;
}
