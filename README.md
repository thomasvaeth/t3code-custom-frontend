# T3 Code Custom Frontend

Extra features for the [T3 Code](https://github.com/pingdotgg/t3code) desktop app, built into one custom frontend.

- **[Persistent Agents](#persistent-agents):** Keep agents that remember their job in a sidebar grid, and let them work on a schedule.
- **[Skills](#skills):** Choose which skills your agents load, for all projects or just one.
- **[Sidebar subagents](#sidebar-subagents):** See how many subagents and side chats a thread has, and list them in its row.
- **[Move to Threads](#move-to-threads):** Turn a side chat into a thread of its own.
- **[Sidebar headings](#sidebar-headings):** Collapse the thread list or the project folders.
- **[Sidebar pages](#sidebar-pages):** Open Workflows and Scheduled tasks from the sidebar, and see when a workflow needs you.
- **[Right panel maximize](#right-panel-maximize):** Close a maximized right panel and it reopens maximized.
- **[No project icon](#no-project-icon):** See the icon you chose for No project when you start or move a thread.

## Build and load

The build targets **T3 Code 0.1.18** and runs on macOS or Linux. You need Vite+ 1.9.0, pnpm 12.26.0, and Node 24 (24.11 or later) or 26. Put `vp` on your PATH or set `T3CODE_VP_BIN` to its absolute path.

```sh
./scripts/build-frontend.sh
```

T3 Code asks for one exact Node version, so with the versions above you can ignore an `Unsupported engine` warning.

In T3 Code, choose **View → Use Custom Frontend…**, select the `dist/` folder, and click **Trust and Use**. T3 Code reloads after every successful build. If the script fails before the new build is ready, the previous build stays in place. To switch back, choose **View → Restore Bundled Frontend**. [T3 Code custom frontend docs](https://t3.codes/docs/custom-frontends)

The script downloads the T3 Code source it needs. To use a local checkout instead, pass its path. The checkout must contain the commit pinned in [the build script](scripts/build-frontend.sh), and the build uses only that commit.

```sh
./scripts/build-frontend.sh /path/to/t3code
```

## Persistent Agents

A persistent agent is a pinned T3 Code thread with a name, a standing job, and its own notes. You go back to the same agent instead of explaining the job again in every new thread.

Agents are tiles in the **Agents** grid above the thread list. They stay visible when you filter to another project. Click a tile to open its thread, or click the **Agents** heading to collapse the grid. The open agent and any agent waiting for you stay visible.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/agents-grid-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/agents-grid-light.png" />
    <img src="./assets/agents-grid-light.png" width="800" alt="The Agents grid in the T3 Code sidebar, with six agent tiles in two rows above the Threads heading" />
  </picture>
</p>

### Add an agent

Click **+** next to **Agents** and enter a **Name** and a **Job**. The other fields usually start with a default:

- **Start from a role** fills in the name, job, and schedule. The three roles are placeholders with dummy text. Put your own in [agentRoles.ts](frontend/features/persistent-agents/create/agentRoles.ts) and [build again](#build-and-load).
- **Avatar** is picked at random. Your choice is saved on this device.
- **Default workspace** is **No project, own folder**. The agent gets a Scratch folder, and you name the repository in each assignment. Select a project to have it work in that project's checkout instead.
- **Model** is Claude Opus 5.6 at Medium effort, even if the project has another default. If no Claude account on the machine can run it, the project's default applies.
- **Schedule** is off. See [Schedules](#schedules).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/agents-add-dialog-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/agents-add-dialog-light.png" />
    <img src="./assets/agents-add-dialog-light.png" width="906" alt="The Add agent dialog, with a role, name, avatar, job, machine, default workspace, model, and schedule" />
  </picture>
</p>

**Add agent** sends the job as the first message and asks the agent to save it in its notes and wait. Setup also pins the thread and turns off auto-settle. If a step fails, **Retry setup** continues with the same agent.

To turn an existing thread into an agent, put `Agent: ` in front of its title and pin it. It has no notes until you ask it to keep some or give it a schedule. Remove the prefix or unpin the thread to turn an agent back into a regular thread.

### Edit an agent

Right-click an agent's tile and choose **Edit agent…** to change its avatar or schedule. Change the rest where T3 Code already has it:

- **Name:** Choose **Rename…** in the same menu and keep the `Agent: ` prefix.
- **Job:** Send the agent a message with the change. It updates its notes, which scheduled checks read too.
- **Model:** Pick another one in the thread's composer. Scheduled checks use it too. A model from another provider applies once you send a message.

### Notes

Each agent keeps its job, your preferences, decisions, and open work in `NOTES.md`, so they survive when T3 Code compacts a long thread. The agent is told to reread the file at the start of every assignment and to update it when something changes. You can read and edit it too.

The file is in the agent's Scratch folder. An agent created in a project keeps it in `~/.t3-agents/<thread id>/` on its machine instead, outside the repository. Depending on its permissions, it may need your approval to write there.

If you move an agent from its own folder to a project, keep the old folder, even if T3 Code's storage cleanup lists it as unused. The notes are still in it. If you give the agent its first schedule after the move, it's asked to move them to `~/.t3-agents/<thread id>/`.

### Schedules

With **Schedule** on, the agent does its job at set times without a message from you. Choose how often it checks, on which days, and between which hours. With an interval such as every 30 minutes, the first check comes 30 minutes after you save, if that's within the days and hours you chose. Turning **Schedule** off in **Edit agent…** pauses the checks and keeps the times.

Each check runs in the agent's thread as a new session that can't see the conversation. It reads the job from `NOTES.md`, covers what is new since the last check, and uses a model turn.

- **Something to report:** The agent replies in its thread and saves the report in its notes, so you can answer later. Its tile shows an unread dot until you open it. For the dot, T3 Code has to be open on this device before the next check.
- **Nothing new:** The agent is told to end the check without a message. A silent check adds no dot and sends no notification.
- **Sending:** Checks are told to write drafts for you to send, and never to post or send anything as you. That covers checks only. If the agent shouldn't post as you in its conversation either, say so in its job.
- **Permissions:** These are instructions, not limits. The thread's permission mode decides what the agent can do. A check that needs your approval waits for it.

The schedule is a T3 Code scheduled task. Open the agent and use **Automations** in the thread details card to run a check now, even outside its hours, or to set other times, such as every 45 minutes. Keep the task's **Gate script**, which skips interval checks outside the hours. The task keeps running if you rename or unpin the agent. Deleting the thread deletes any schedule still attached to it.

T3 Code 0.1.17 or later has to be running on the agent's machine, on macOS or Linux. If the machine was asleep, an overdue interval check runs when it wakes, if that is within the hours. A once-a-day check is skipped when it's more than 10 minutes late.

### Work threads

An agent can have its own group of threads. Turn on **Settings → Labs → Thread groups** on the agent's machine, then hover over its tile to see them. Threads on a linked machine can join if the setting is on there too.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/agents-work-threads-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/agents-work-threads-light.png" />
    <img src="./assets/agents-work-threads-light.png" width="890" alt="Hovering over the Review agent's tile opens its work threads panel, which lists three threads marked Working, Done, and Settled" />
  </picture>
</p>

- **Start one:** Ask the agent to **launch a new thread** for a task, or click **+** in the panel to open a draft in the agent's workspace.
- **Move one:** Right-click a thread and choose **Move to agent**. It keeps its conversation, project, and worktree. **Remove from group** takes it away again.
- **Hand one off:** Choose **Hand off with a brief** from the same menu to also send the agent a link to the thread and what you want done.

## Skills

**Settings → Skills** lists the skills your agents load, grouped by where they come from: the repo, your teams, your own folders, or the agents themselves. Turn each one on or off for all projects, or pick a project at the top. The switches work for Claude, Codex, GitHub Copilot, and OpenCode. Skills that are off don't show up in the `$` menu either.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/skills-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/skills-light.png" />
    <img src="./assets/skills-light.png" width="800" alt="The Skills page for one project, with skills in this repo, team skills from two folders, and personal skills. Two of them are marked New and are off" />
  </picture>
</p>

An open chat takes a change with your next message, once nothing runs in it anymore.

After your first visit, every skill that's added to a repo or to your own folders starts off. T3 Code has to find it first, so the next session may still load it.

For a team that keeps its skills in a repo of their own, clone the repo, click **Add folder**, and choose its folder. The skills you turn on are linked into your own skills folders, such as `~/.claude/skills`:

- Agents read them straight from the clone, so they follow the branch that's checked out there. **Pull all** updates every team's clone.
- Other agents, and those that you start outside T3 Code, such as in a terminal, load every team skill that's on in at least one project.

The switches change `disabledSkills` in T3 Code's settings, which its bundled frontend has no page for. Before you go back to it, turn on the skills you still want, or they stay off.

## Sidebar subagents

A thread's row shows how many subagents and side chats it has. T3 Code's own count covers only running subagents and disappears when they finish. This one stays. While subagents are running, a blue circle replaces the robot icon and the number counts only those.

Click the count to list them in the row, side chats first, with a line from each one to what started it. Subagents on a linked machine aren't listed, and are counted only while they run. Click one to open it, or right-click it to choose where. **Settings → Chat → Open subagents and side chats in** sets the default.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/sidebar-subagents-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/sidebar-subagents-light.png" />
    <img src="./assets/sidebar-subagents-light.png" width="760" alt="The sidebar with counts of subagents and side chats on its threads. Clicking a count lists them inside the thread's row, with a line to each" />
  </picture>
</p>

If a side chat is still running after you've read its thread's reply, the thread appears under **Working** with a **Side chat** label. When the side chat finishes, the label changes to **Side chat done** until you open it. If it hits an error or a usage limit, the label says **failed** or **limited** instead. As for threads in T3 Code, **limited** stays until the side chat runs again, or you snooze, settle, or archive it. The list in the row marks which side chat it is. T3 Code's own sidebar [doesn't count side chats as work yet](https://github.com/pingdotgg/t3code/issues/28659).

Rows with a single line, such as settled threads, don't show the count. For threads in project folders, turn on **Settings → Labs → Two-line folder rows**. To hide the count everywhere, open **Settings → Appearance → Sidebar thread rows**, click **Customize**, and drag **Subagents and side chats** to **Hidden**.

## Move to Threads

When a side chat turns into its own task, right-click it in the sidebar and choose **Move to Threads**, or click the button next to **Add to chat** in the open side chat. The new thread gets the conversation and any unsent message, and takes over the side chat's scheduled tasks and pull request watches.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/move-to-threads-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/move-to-threads-light.png" />
    <img src="./assets/move-to-threads-light.png" width="920" alt="A side chat open in the right panel, with the Move to Threads button in its header, and the same conversation as its own thread at the top of the sidebar" />
  </picture>
</p>

This forks the side chat and deletes the original, which stops anything it left running, such as a dev server. The threads of any subagents it started are deleted too.

## Sidebar headings

Click **Threads** to collapse the thread list, including pinned threads. The open thread and any thread waiting for you stay visible. With **Settings → Labs → Boring sidebar (group by project)** on, the heading is **Projects**. It collapses the project folders and leaves pinned threads visible above them.

Each heading remembers its state on this device.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/sidebar-headings-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/sidebar-headings-light.png" />
    <img src="./assets/sidebar-headings-light.png" width="760" alt="The sidebar with the Threads heading expanded and collapsed. The open thread and one with a question stay visible when the heading is collapsed" />
  </picture>
</p>

## Sidebar pages

**Workflows** and **Scheduled tasks** are right under Search, so you can open them without the command palette or Settings. The **Workflows** row also counts the questions and paused runs that need you, on all connected machines. It appears once **Settings → Labs → Workflows** is on for at least one machine.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/sidebar-pages-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/sidebar-pages-light.png" />
    <img src="./assets/sidebar-pages-light.png" width="800" alt="Workflows and Scheduled tasks under Search in the sidebar. The Workflows row says 1 needs you" />
  </picture>
</p>

## Right panel maximize

T3 Code returns a maximized right panel to its regular width when you close it. Here it reopens maximized until you click **Restore panel size**. Each thread remembers its own choice. The Pull Requests page forgets it when you leave the page.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/right-panel-maximize-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/right-panel-maximize-light.png" />
    <img src="./assets/right-panel-maximize-light.png" width="920" alt="The right panel at its regular width and maximized, with the Maximize panel and Restore panel size buttons" />
  </picture>
</p>

## No project icon

You can choose an icon for **No project**, but T3 Code [always shows the same one](https://github.com/pingdotgg/t3code/issues/23757) when you start or move a thread. This feature shows yours.

To choose an icon, open **Settings → Projects** and select **No project**, which is listed once you've started a thread without a project. Each machine has its own icon, and you see the one for the thread's machine.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/no-project-icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/no-project-icon-light.png" />
    <img src="./assets/no-project-icon-light.png" width="800" alt="A brain emoji chosen as the project icon for No project in settings, and the same emoji next to No project in the list of projects when starting a thread" />
  </picture>
</p>

## Development

Each feature has its own folder, and small patches connect the features to T3 Code's UI. The build applies the patches to T3 Code's source and copies `frontend/` to `apps/web/src/custom/` there.

```text
frontend/
  features/      One folder for each feature
  integration/   Combines the features used by T3 Code's sidebar, and tests them there
patches/         Changes to T3 Code's source for the pinned version, split by feature
scripts/         Build script, and a script that tries the patches on another T3 Code version
assets/          Pictures in this README, in dark and light
dist/            The build that T3 Code loads, ignored by Git
```

### Add a feature

1. Put its code, assets, and tests in a folder under `frontend/features/`. Give each part of a larger feature its own folder, as `persistent-agents/` does. Export what T3 Code needs from the feature's `index.ts`.
2. Import it into T3 Code through a [patch](#change-a-patch), and keep its behavior in its own folder. If one part of T3 Code combines several features, compose them in `frontend/integration/`, as [sidebar.tsx](frontend/integration/sidebar.tsx) does.
3. [Run the checks](#run-the-checks), then try the feature in T3 Code.
4. Add it to the list at the top of this README and give it a short section.

### Change a patch

Each T3 Code file belongs to one patch only, so you can leave out a patch and still build the rest. The sidebar features change the same files, so they share `sidebar.patch`.

Edit a patch through a T3 Code checkout instead of by hand. These commands add a separate worktree at the pinned version, so your own checkout stays as it is. Apply one patch at a time, because the patch you save contains every change in the worktree.

```sh
patch=/path/to/t3code-custom-frontend/patches/t3code-v0.1.18/sidebar.patch
cd /path/to/t3code
git worktree add --detach ../t3code-patch v0.1.18
cd ../t3code-patch
git apply "$patch"
```

Edit the T3 Code files in `t3code-patch`, then save the result. If you add a new file there, run `git add -N <file>` first, or the patch leaves it out.

```sh
git diff HEAD --full-index > "$patch"
```

Keep `--full-index`. It records the exact file versions that Git needs to merge the patch into a later release. Run `git worktree remove --force ../t3code-patch` when you finish.

### Run the checks

Build with `./scripts/build-frontend.sh --keep-staging` to keep the staged T3 Code source and its dependencies. Set `source_dir` to the staged source path that the build prints, then run the tests. The first command installs the Chromium version they use.

```sh
(
  cd "$source_dir/apps/web" || exit 1
  ./node_modules/.bin/playwright install chromium
  ./node_modules/.bin/vp test run src/custom src/components/Sidebar \
    src/reactCompilerCoverage.test.ts
)
```

This runs the custom tests, T3 Code's own sidebar tests, and its check that React Compiler can optimize the code. They don't cover the layout of a maximized right panel or the Pull Requests page, so check those in T3 Code after you change that feature.

Then check types and run T3 Code's linter, which needs one more package. The linter catches React mistakes that the tests and type check can miss, such as an effect with an incomplete dependency list.

```sh
(
  cd "$source_dir" || exit 1
  ./node_modules/.bin/effect-tsgo tsc -p apps/web/tsconfig.json --noEmit
  "${T3CODE_VP_BIN:-vp}" install --frozen-lockfile --filter @t3tools/oxlint-plugin-t3code
  ./node_modules/.bin/effect-tsgo vp lint apps/web/src
)
```

In 0.1.18, the type check reports errors in two of T3 Code's own files, `packages/client-runtime/src/connection/routes.ts` and `packages/shared/src/wrappedReport.ts`. The linter reports nothing. When you're done, delete the folder that contains `source`.

### Update to a new T3 Code release

1. Run `./scripts/try-patches.sh v<version>`. It shows which patches fit the release and where the others have conflicts, without changing anything.
2. In your T3 Code checkout, run `git fetch --no-tags https://github.com/pingdotgg/t3code.git tag v<version>`. Then add a worktree for that tag as in [Change a patch](#change-a-patch), and create the folder `patches/t3code-v<version>/`.
3. Move the patches to the new folder one at a time. In the worktree, run `git apply --3way` with the old patch, resolve any conflicts, and run `git add -u`. Save the patch in the new folder with the `git diff` command from [Change a patch](#change-a-patch), delete the old one, and run `git reset --hard` before the next.
4. If Git reports that a file doesn't exist, T3 Code moved or removed it and nothing was applied. Run the command again with `--exclude=<path>` for that file, then make its change by hand.
5. To leave a feature out of this release, keep its patch in the old folder. The build skips it, and `try-patches.sh` still tries it. The feature's own tests fail until its patch is back.
6. In [the build script](scripts/build-frontend.sh), set `t3code_version` to the new version and `t3code_commit` to the output of `git rev-parse 'v<version>^{commit}'`.
7. Update the version numbers in this README. T3 Code's `package.json` lists pnpm, its `pnpm-workspace.yaml` lists Vite+, and Vite+'s own `package.json` lists the Node versions it accepts.
8. [Run the checks](#run-the-checks), then try the features in T3 Code. A patch without conflicts can still break a feature, and a release can add lint rules that report code you haven't changed.
