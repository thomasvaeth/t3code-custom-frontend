import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { makeThreadFixture } from "~/test-fixtures";
import { render } from "../../../../../test/render";
import { PersistentAgentTiles } from "./PersistentAgentTiles";

it("outlines only the active agent tile in the light theme", async () => {
  const design = makeThreadFixture({ id: ThreadId.make("design"), title: "Agent: Design" });
  const review = makeThreadFixture({ id: ThreadId.make("review"), title: "Agent: Review" });
  await using view = await render(
    <PersistentAgentTiles
      agents={[
        { name: "Design", thread: design, crew: [] },
        { name: "Review", thread: review, crew: [] },
      ]}
      activeThreadKey={scopedThreadKey(scopeThreadRef(design.environmentId, design.id))}
      expanded
      onToggle={() => {}}
      createButton={null}
      crewAvailability={() => "ready"}
      onOpen={() => {}}
      onContextMenu={() => {}}
      onNewCrewThread={async () => {}}
    />,
  );
  const active = view.getByRole("button", { name: "Design", exact: true });
  const inactive = view.getByRole("button", { name: "Review", exact: true });
  await expect.element(active).toHaveAttribute("aria-current", "page");
  expect(getComputedStyle(active.element()).boxShadow).toContain("inset");
  expect(getComputedStyle(inactive.element()).boxShadow).not.toContain("inset");
  view.container.classList.add("dark");
  expect(getComputedStyle(active.element()).boxShadow).not.toContain("inset");
});

it("keeps work threads open when moving from the agent tile into the popup", async () => {
  const agent = makeThreadFixture({ id: ThreadId.make("design"), title: "Agent: Design" });
  const onOpen = vi.fn();
  await using view = await render(
    <PersistentAgentTiles
      agents={[{ name: "Design", thread: agent, crew: [] }]}
      activeThreadKey={null}
      expanded
      onToggle={() => {}}
      createButton={null}
      crewAvailability={() => "ready"}
      onOpen={onOpen}
      onContextMenu={() => {}}
      onNewCrewThread={async () => {}}
    />,
  );
  const tile = view.getByRole("button", { name: "Design", exact: true });
  const workThreads = page.getByRole("region", { name: "Design’s work threads" });
  await tile.hover();
  await expect.element(workThreads).toBeVisible();
  await workThreads.getByRole("button", { name: "New thread under Design" }).hover();
  await expect.element(workThreads).toBeVisible();
  await tile.click();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(scopeThreadRef(agent.environmentId, agent.id));
});
