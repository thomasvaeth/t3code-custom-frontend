import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { agentSetupMessage, scheduledCheckPrompt } from "./agentMessages";

const agent = { name: "Design", threadId: ThreadId.make("t-1") };
const job = "Never rename tokens.";

it("keeps notes in an agent's own folder, or outside the repository for a project agent", () => {
  const scratch = agentSetupMessage({ ...agent, job, ownFolder: true, scheduled: false });
  const project = agentSetupMessage({ ...agent, job, ownFolder: false, scheduled: false });
  expect(scratch).toContain("NOTES.md in this thread’s own folder");
  expect(scratch).not.toContain("~/.t3-agents");
  expect(project).toContain("~/.t3-agents/t-1/NOTES.md, outside the repository");
  for (const message of [scratch, project]) {
    expect(message).toContain(job);
    expect(message).toContain("Reread the file at the start of every assignment");
    expect(message).not.toContain("schedule");
  }
});

it("links an agent and its scheduled checks through the same notes", () => {
  const setup = agentSetupMessage({ ...agent, job, ownFolder: false, scheduled: true });
  const check = scheduledCheckPrompt({ ...agent, ownFolder: false });
  for (const message of [setup, check]) {
    expect(message).toContain("~/.t3-agents/t-1/NOTES.md");
    expect(message).toContain("“Open reports”");
  }
  expect(check).toMatch(/Never post.+ as me/);
});
