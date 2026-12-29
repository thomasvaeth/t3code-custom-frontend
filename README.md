# T3 Code Custom Frontend

Build multiple frontend features into one custom frontend for T3 Code. Each feature lives in its own directory, and a small patch connects the features to T3 Code's UI. T3 Code loads the combined build from `dist/`.

[Persistent Agents](#persistent-agents) adds an Agents grid to the sidebar. [Sidebar headings](#sidebar-headings) adds collapse controls to the Threads and Projects sections. [Sidebar subagents](#sidebar-subagents) counts the subagents and side chats of each thread and lists them when you click the count. It also shows a thread as working while one of its side chats is. [Right panel maximize](#right-panel-maximize) keeps a maximized right panel maximized when you close and reopen it. [No project icon](#no-project-icon) shows the icon you chose for No project when you start or move a thread.

## Build and load

The build targets **T3 Code 0.1.18**. Use Vite+ 1.9.0 and pnpm 12.26.0 on macOS or Linux, with Node 24 (24.11 or later) or Node 26. T3 Code asks for one exact Node version, so on any other the install prints an `Unsupported engine` warning and carries on. Put `vp` on your PATH or set `T3CODE_VP_BIN` to its absolute path.

```sh
./scripts/build-frontend.sh
```

The script downloads the pinned T3 Code source by default. To build from an existing local T3 Code checkout, pass its path. The checkout must contain the commit pinned in [the build script](scripts/build-frontend.sh). The build uses a Git archive of that commit and ignores working-tree edits.

```sh
./scripts/build-frontend.sh /path/to/t3code
```

In T3 Code, choose **View → Use Custom Frontend…**, select the gitignored `dist/` folder, and click **Trust and Use**. Each successful build replaces the folder, including stale assets. A failed build leaves the previous output available. The script stages T3 Code's source in the system temp directory and removes it on exit by default. Choose **View → Restore Bundled Frontend** to switch back. [T3 Code custom frontend docs](https://t3.codes/docs/custom-frontends)

## Project layout

```text
frontend/
  features/
    persistent-agents/
      index.ts              Exports used by sidebar integration
      agentName.ts          Agent thread title rules
      sidebarThreads.ts     Thread selection and ordering
      useAgentThreadMenu.tsx  Edit and handoff actions in the thread menu
      create/               Add agent dialog, ready-made roles, setup steps, and prompts
      edit/                 Edit agent dialog and the steps that save a schedule
      schedule/             Schedule fields and the scheduled task they describe
      tiles/                Agents grid, its open state, and unread dots
      work-threads/         Work threads panel, thread groups, and handoffs
      avatars/              Avatar component and picker, images, animations, and saved choices
    sidebar-sections/       Collapsible Threads and Projects headings and their Labs setting
    sidebar-subagents/      Subagent and side chat counts, the list they open, and side chat status
    right-panel-maximize/   Keeps a maximized right panel maximized when it reopens
    no-project-icon/        Shows the icon chosen for No project when you start or move a thread
  integration/
    sidebar.tsx             Composes the features used by T3 Code's sidebar
    sidebar.browser.test.tsx  Tests T3 Code's sidebar with the patch applied
patches/                    Changes to T3 Code source for the pinned version
scripts/                    Build entry point
assets/                     Pictures in this README, in dark and light
dist/                       Generated frontend selected in T3 Code
```

## Add a frontend feature

1. Add a directory under `frontend/features/` for its code, assets, and tests. In a larger feature, give each part its own folder and keep only shared files at the top, as `persistent-agents/` does. Export what T3 Code needs from the feature's `index.ts`.
2. Connect it to T3 Code in the [patch](#change-the-patch). If one import is enough, import the feature directly, as T3 Code's right panel files do. If a part of T3 Code combines several features, compose them in an integration module, as [sidebar.tsx](frontend/integration/sidebar.tsx) does.
3. Keep feature behavior in the feature directory and use the patch only for the connection. For example, the patch adds the **Collapsible sidebar headings** row to Labs and registers it in settings search.
4. Run the build to bundle the features together. The script applies the patch for the pinned version to the staged T3 Code source and copies `frontend/` to `apps/web/src/custom/`.

## Change the patch

Edit the patch through a T3 Code checkout instead of by hand. These commands add a separate worktree at the pinned version, so your own checkout stays as it is.

```sh
custom=/path/to/t3code-custom-frontend
cd /path/to/t3code
git worktree add --detach ../t3code-patch v0.1.18
cd ../t3code-patch
git apply "$custom/patches/t3code-v0.1.18.patch"
```

Edit the T3 Code files in `t3code-patch`, then save the result. If you add a new file there, run `git add -N <file>` first, or the patch leaves it out.

```sh
git diff HEAD --full-index > "$custom/patches/t3code-v0.1.18.patch"
```

Keep `--full-index`. It records the exact file versions that Git needs to merge the patch into a later release. Run `git worktree remove --force ../t3code-patch` when you finish.

## Update to a new T3 Code release

1. Run `git fetch --tags` in your T3 Code checkout, then add a worktree at the new release tag as shown above.
2. In that worktree, run `git apply --3way "$custom/patches/t3code-v0.1.18.patch"`. Resolve any conflicts and run `git add -u`.
3. If Git reports that a file doesn't exist, T3 Code moved or removed it and nothing was applied. Run the command again with `--exclude=<path>` for that file, then make its change by hand.
4. Save the patch under the new version's name with the `git diff` command above, and delete the old patch.
5. In [the build script](scripts/build-frontend.sh), set `t3code_version` to the new version and `t3code_commit` to the output of `git rev-parse 'v<version>^{commit}'`.
6. Update the version numbers in this README. T3 Code's `package.json` lists pnpm, its `pnpm-workspace.yaml` lists Vite+, and Vite+'s own `package.json` lists the Node versions it accepts.
7. [Run the tests, type check, and linter](#test-the-custom-frontend), then build and check the features in T3 Code. A release can add lint rules that report code you haven't changed.

## No project icon

When you start or move a thread, you see the icon you chose for **No project**: in the list of projects, next to **New thread without a project** in the command palette, and in the **Move thread to project** dialog. T3 Code itself [always shows the same icon](https://github.com/pingdotgg/t3code/issues/23757) there.

To choose an icon, open **Settings → Projects**, select **No project**, and click **Choose icon** or **Choose file**. Each machine has its own **No project**, which appears in settings once you've started a thread without a project there. You see the icon from the machine your thread will start on, or from the one it's on when you move it. [Feature source](frontend/features/no-project-icon/NoProjectIcon.tsx)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/no-project-icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/no-project-icon-light.png" />
    <img src="./assets/no-project-icon-light.png" width="800" alt="A brain emoji chosen as the project icon for No project in settings, and the same emoji next to No project in the list of projects when starting a thread" />
  </picture>
</p>

## Right panel maximize

Click **Maximize panel** in the right panel controls in a thread or on the Pull Requests page. The panel reopens maximized after you close it, even with no tabs open. Click **Restore panel size** before closing to reopen at the regular width. Each thread saves its own choice. The Pull Requests page forgets it when you leave the page. [Feature source](frontend/features/right-panel-maximize/index.ts)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/right-panel-maximize-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/right-panel-maximize-light.png" />
    <img src="./assets/right-panel-maximize-light.png" width="920" alt="The right panel at its regular width and maximized, with the Maximize panel and Restore panel size buttons" />
  </picture>
</p>

## Sidebar headings

Use **Settings → Labs → Collapsible sidebar headings** to show or hide the headings. The setting is on by default. **Threads** collapses regular threads in the flat sidebar, including pinned threads, and keeps the open thread visible if it belongs to that section. With **Boring sidebar** on, **Projects** collapses project folders and leaves pinned threads visible above them. Drafts, Agents, and the existing shelves stay accessible. Each heading remembers its own expanded state on this device.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/sidebar-headings-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/sidebar-headings-light.png" />
    <img src="./assets/sidebar-headings-light.png" width="760" alt="The sidebar with the Threads heading expanded and collapsed. The open thread stays visible when the heading is collapsed" />
  </picture>
</p>

## Sidebar subagents

A thread that started subagents shows how many next to a robot icon on its row in the sidebar. T3 Code's own count covers only the running ones and disappears when they finish. This one stays. While some are running, a blue circle replaces the robot and the number shows how many are running. The number next to the chat icon counts the thread's side chats, such as the ones you start with `/side` or `/btw`.

Click the count to list both inside the thread's row, side chats first. Each one has a line to what it was started from: the thread itself, or a side chat or subagent above it. Those that are running, or have a running one below them, come first in their part of the list. The rest follow, most recent first. A long list starts with the first five rows of each part and a button that shows the rest. Lists close when you reload T3 Code.

Subagents show their status in front of their name. Side chats show theirs at the end of the line, and only while they are working, need you, or have failed.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/sidebar-subagents-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/sidebar-subagents-light.png" />
    <img src="./assets/sidebar-subagents-light.png" width="760" alt="The sidebar with counts of subagents and side chats on its threads. Clicking a count lists them inside the thread's row, with a line to each" />
  </picture>
</p>

Click a subagent or side chat to open it. **Settings → Chat → Open subagents and side chats in** decides whether it opens in the right panel, next to the thread it is listed under, or in the main view. Right-click it to choose either one.

If a side chat is still running after you've read its thread's reply, the thread goes under **Working** like any other working thread and says **Side chat**, or **2 side chats** if there are more. The label is gray while they only wait for something, such as a subagent. An unread reply stays **Done** until you open the thread, and anything that needs you comes first. T3 Code's own sidebar [doesn't count side chats as work yet](https://github.com/pingdotgg/t3code/issues/28659).

Rows with a single line don't show the count. Those are settled and snoozed threads outside a group, and threads in project folders unless **Settings → Labs → Two-line folder rows** is on. Agent tiles don't show it either. Subagents on a linked machine count only while they run and aren't in the list. To hide the count everywhere, open **Settings → Appearance → Sidebar thread rows**, click **Customize**, and drag **Subagents and side chats** to **Hidden**.

## Persistent Agents

A persistent agent is a pinned T3 Code thread with a name, a standing job, and its own notes. You go back to the same agent instead of explaining the job again in every new thread.

Agents appear as tiles in the **Agents** grid above the thread list in both sidebar layouts. The tiles replace those threads' pinned rows and stay visible when you filter to another project. Click the **Agents** heading to collapse or expand the grid independently of **Threads** and **Projects**. When collapsed, the grid keeps the open agent's tile visible, and **+** stays available. The heading remembers its state on this device.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/agents-grid-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/agents-grid-light.png" />
    <img src="./assets/agents-grid-light.png" width="800" alt="The Agents grid in the T3 Code sidebar, with six agent tiles in two rows above the Threads heading" />
  </picture>
</p>

**Settings → Labs → Boring sidebar (group by project)** controls whether the list below uses project folders. [T3 Code sidebar docs](https://github.com/pingdotgg/t3code/blob/main/docs/user/thread-sidebar.md)

Click **+** next to **Agents**. Enter a **Name** and **Job**, choose the **Machine** and **Model**, and leave **Default workspace** set to **No project, own folder**. T3 Code creates a dedicated Scratch folder. You can name the target repository later in each assignment. Select a project instead to give the agent that project's checkout as its default workspace. Machines without Scratch support require a project.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/agents-add-dialog-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/agents-add-dialog-light.png" />
    <img src="./assets/agents-add-dialog-light.png" width="906" alt="The Add agent dialog, with a role, name, avatar, job, machine, default workspace, model, and schedule" />
  </picture>
</p>

**Model** defaults to Claude Opus 5.6 at Medium effort, ahead of the project's default model. If no Claude account on the machine can run it, the project's default applies. You can change the model and effort before creating the agent.

A built-in **Avatar** is preselected at random for the agent's sidebar tile. The frontend saves your choice on this device and honors the reduced-motion setting.

Turn on **Schedule** to have the agent do its job at set times without a message from you. It's off by default. See [Schedules](#schedules).

**Add agent** starts a model turn with the job and a request to save it to a notes file, acknowledge it, and wait. This uses the selected provider and the workspace's normal permissions. Setup then pins the thread, turns off auto-settle, and saves the schedule if you set one. If one of those steps fails, click **Retry setup** to finish the existing agent, or **Leave as is** to keep it without the missing steps. If you close the dialog first, **+** brings the unfinished setup back until you reload the page.

### Ready-made roles

**Start from a role** in **Add agent** fills in the name, job, and schedule, which you can still change. Choose **No role** to go back to what you had typed.

The three roles are placeholders with dummy text. Put your own in [agentRoles.ts](frontend/features/persistent-agents/create/agentRoles.ts) and [build again](#build-and-load). Set a role's `schedule` to `null` for none, or to `DEFAULT_AGENT_SCHEDULE` from [agentSchedule.ts](frontend/features/persistent-agents/schedule/agentSchedule.ts) for every 30 minutes from 9 to 5 on weekdays. Existing agents keep the job they were created with.

### Edit an agent

Right-click an agent's tile and choose **Edit agent…** to change its avatar or schedule. Change the rest where T3 Code already has it:

- **Name:** Choose **Rename…** in the same menu and keep the `Agent: ` prefix.
- **Job:** Send the agent a message with the change. It updates its notes, which scheduled checks read too.
- **Model:** Pick another one in the thread's composer. Scheduled checks use it too. A model from another provider applies once you send a message.

### Durable memory

Each new agent keeps its standing job, your preferences, decisions, and open work in `NOTES.md`, so they survive when T3 Code compacts a long thread. The setup message tells the agent to reread the file at the start of every assignment and update it when something changes. You can read and edit the file yourself. If you move the agent's thread to a project, the file stays where it is and the agent keeps using it. Keep that folder, even if T3 Code's storage cleanup lists it as unused. An agent that gets its first schedule after the move also moves its notes to the location for projects.

| Default workspace | Notes file |
| --- | --- |
| No project, own folder | `NOTES.md` in the agent's Scratch folder |
| A project | `~/.t3-agents/<thread id>/NOTES.md` on the agent's machine, outside the repository |

A project agent, or one you moved to a project, may need your approval to write outside the checkout, depending on the workspace's permissions. Agents created before this feature, and existing threads you rename and pin, have no notes file until you ask them to keep one or give them a schedule.

### Schedules

Turn on **Schedule** in **Add agent** or **Edit agent…**. Choose how often the agent checks, on which days, and between which hours. Times use the clock on the agent's machine. The first interval check comes one interval after the schedule is saved, if that time is within the hours.

Turning **Schedule** off in **Edit agent…** pauses the checks and keeps the times for when you turn it on again. The first schedule you give an existing agent also sends it a message, so it can get its notes ready for the checks. That uses a model turn.

Each check runs in the agent's thread as a new session, which can't see the conversation there. It reads the standing job from `NOTES.md`, covers what is new since the last check, and uses the thread's current model.

- **Something to report:** The agent replies in its thread, and its tile shows an unread dot until you open it, even if later checks find nothing. For that, T3 Code has to be open on this device between the report and the next check. The agent also saves the report and any drafts in its notes, so you can answer later, even after more checks have run.
- **Nothing new:** The agent is told to end the check without writing anything, which adds no dot and sends no notification. The check still uses a model turn.
- **Sending:** During a check, the agent is told to write drafts and never post or send anything as you, even if its job asks for it. Approving a draft later isn't a request to send it. This covers checks only. If the agent shouldn't post as you in its conversation either, say so in its job.
- **Permissions:** These are instructions, not permission limits. The workspace's permissions decide what the agent is able to do. A check that needs your approval for something, such as a project agent saving its notes, waits for it.

T3 Code stores the schedule as a scheduled task on the agent's thread. Open the agent and use **Automations** in the thread details card to run a check now, which ignores the hours, or to edit the task yourself, for example to check every 45 minutes. The task's **Gate script** keeps an interval schedule within its hours. If **Edit agent…** can't show the times you set there, or you choose another destination, it says so and leaves the schedule as it is. It also leaves any other scheduled tasks on the thread alone. Unpinning or renaming the agent leaves its schedule running. Deleting its thread deletes the schedule too.

T3 Code has to be running on the agent's machine. A check that comes due while the agent is busy waits its turn, so it can start after the hours end. If the machine was asleep, an overdue interval check runs when it wakes, if that is within the hours. T3 Code skips a once-a-day check that is more than 10 minutes late.

**Schedule** works on macOS and Linux machines that run T3 Code 0.1.17 or later.

### Existing threads

To add an existing thread, put `Agent: ` in front of its title and pin it. The thread keeps its current auto-settle setting. The grid hides the prefix and puts three tiles on each row. Click a tile to open its thread, or right-click it for **Edit agent…** and T3 Code's thread actions. Remove the prefix or unpin the thread to remove the tile.

### Work threads

Enable **Settings → Labs → Thread groups** on the agent's machine. Hover over an agent tile to see its work threads. Ask the agent to **launch a new thread** for a task and T3 Code will group it with the agent. Threads launched on a linked machine can join when Thread groups is enabled there too.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/agents-work-threads-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/agents-work-threads-light.png" />
    <img src="./assets/agents-work-threads-light.png" width="890" alt="Hovering over the Review agent's tile opens its work threads panel, which lists three threads marked Working, Done, and Settled" />
  </picture>
</p>

Use **+** in the work threads panel to start a draft in the agent's existing worktree, project checkout, or Scratch workspace. It appears under the agent when you send it. You can also open work threads from their usual sidebar locations.

### Handoffs

Right-click a thread in the sidebar or a work threads panel, then choose **Move to agent** and select an agent. The thread appears under that agent and keeps its conversation, project, and worktree. On linked machines, both the thread and the agent need **Thread groups** enabled. Use **Remove from group** to take a work thread away from its agent.

Choose **Hand off with a brief** from the same menu. Choose the agent, write what you want it to do, and click **Send brief**. T3 Code moves the thread first, then sends a message with a link to it. The message queues if the agent is busy. If sending fails after the move, the thread stays with the agent and **Retry send** retries delivery. For example, hand an audit thread to a maintainer with the instruction "Review the overlap findings and remove only the duplicate tests."

## Test the custom frontend

Build with `./scripts/build-frontend.sh --keep-staging` to keep the staged T3 Code source and its dependencies in the system temp directory for debugging or tests. You can pass a local T3 Code checkout after the flag.

Set `source_dir` to the staged source path printed by the build and run these commands. The first one installs the Chromium version the browser tests use. Afterward, you can remove the stage containing that source directory to reclaim its disk space.

```sh
(
  cd "$source_dir/apps/web" || exit 1
  ./node_modules/.bin/playwright install chromium
  ./node_modules/.bin/vp test run src/custom src/components/Sidebar.browser.test.tsx \
    src/reactCompilerCoverage.test.ts
)
```

This runs the custom tests, T3 Code's own sidebar tests, and its check that React Compiler can optimize every file. The right panel test covers the saved state in threads, so check the layout and the Pull Requests page in T3 Code after you change that feature.

Run `./node_modules/.bin/effect-tsgo tsc -p apps/web/tsconfig.json --noEmit` from the staged source root to check types. The 0.1.18 release reports upstream diagnostics in `packages/client-runtime/src/connection/routes.ts` and `packages/shared/src/wrappedReport.ts`.

Then run T3 Code's linter. It catches React mistakes that the tests and type check can miss, such as an effect with an incomplete dependency list. The first command installs a package that only the linter needs.

```sh
(
  cd "$source_dir" || exit 1
  "${T3CODE_VP_BIN:-vp}" install --frozen-lockfile --filter @t3tools/oxlint-plugin-t3code
  ./node_modules/.bin/effect-tsgo vp lint apps/web/src
)
```

This checks the custom code and the web app files that the patch changes. The 0.1.18 release reports no problems.
