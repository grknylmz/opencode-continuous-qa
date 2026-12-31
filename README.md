# Software Factory for OpenCode

[![macOS tests](https://github.com/grknylmz/opencode-software-factory/actions/workflows/test.yml/badge.svg)](https://github.com/grknylmz/opencode-software-factory/actions/workflows/test.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-14624b.svg)](LICENSE)

Give it a goal. A team of agents plans a backlog, then builds it one item at a time: test first, code, real browser check, independent review, ship. It keeps going for as long as OpenCode Desktop is open. An independent plugin for **OpenCode Desktop on macOS**.

![The factory floor while the Builder reworks a feature the Verifier sent back](docs/floor.jpg)

[Install](#install) · [Use it](#use-it) · [The agents](#the-agents) · [How items ship](#how-items-ship) · [Project settings](docs/configuration.md) · [Troubleshooting](#troubleshooting)

## Install

You need a Mac with Git, Node.js 24 or newer, npm, OpenCode Desktop and the `opencode` CLI. Sign in to a model that can read images.

```sh
git clone https://github.com/grknylmz/opencode-software-factory.git
cd opencode-software-factory
./install.sh
```

Then restart Desktop and approve the panel under **Settings > Extensions > Plugins**. The plugin is available in every local project, but only works in projects where you start it. For the terminal commands, add `~/.local/bin` to your `PATH`.

> [!IMPORTANT]
> Use trusted projects with synthetic data. Your model provider receives source excerpts, test results and screenshots. **There is no limit on model calls**, so a run costs money until you pause it, stop it or close Desktop. Bug fixes merge into your local branch without asking. Nothing is ever pushed or deployed. Read [Security and data handling](SECURITY.md) first.

## Use it

```text
/factory add CSV export to the order list and fix the reported chat errors
```

| Command | What it does |
| --- | --- |
| `/factory <goal>` | Start the factory, or restart it with a new goal. Verified work is kept. |
| `/factory` | Resume a paused run, or follow a running one in this chat. |
| `/factory-add <item>` | Put a feature, bug or check at the top of the backlog. |
| `/factory-sessions <1 to 3>` | How many sessions build at the same time. See [Parallel sessions](#parallel-sessions). |
| `/factory-status` | Opens the **Status** page in the panel right away, and says in the chat what is in production, shipped, waiting for you or blocked. |
| `/factory-stop` | Stop. The backlog and all work are kept. |

The factory uses the model of the session where you start it. If that model is not known yet, it asks you in the chat.

The **Software Factory** panel is a canvas with a card for every session: its item, the agent at work, the latest events, and the steps before and after. Drag the canvas or scroll to move around, hold Command and scroll to zoom, and drag the dots on a card to place it. **Tidy up** and **Fit everything** put it back. **Work** opens the backlog and **Agents** each agent with its own live log. Select an agent to read its log or open its session. Select an item for its acceptance criteria, screenshots before and after, and the changed code. Without the panel, the same progress streams into the chat.

### Parallel sessions

The factory normally builds one item at a time. `/factory-sessions 2`, or **+** on the canvas, lets several sessions work on the same goal, each on an item of its own. Select a session in the panel to see its agents. You can change the number at any time. A session that is no longer wanted finishes and ships its item first.

To choose what is built at the same time, tick items under **Work** in the panel or on the page and select **Build in parallel**. They go to the front of the backlog, and the number of sessions rises to match, up to 3. Further items follow as sessions become free. The number stays until you change it.

- Each session has its own branch, worktree and app server. They share the backlog, the saved tests and the records.
- Items that touch the same files, or that build on work another session has not shipped yet, wait. The item says what it waits for. A check does not wait for work in progress, and nothing waits for it, until it finds a defect to repair.
- If everything open waits for another session, a free session looks once for work in other files. It looks again after half an hour at the earliest.
- Items you chose together do not wait because of shared files. If their changes overlap, an agent combines them and all checks run again. If that fails, the later item is built again on top of the other. They still wait if one builds on the other, or if both are technical work.
- Sessions ship one after another. Each merges the work of the others and repeats all checks before it ships.
- A further session needs about 10 GB of free memory if the project runs on a development server, otherwise about 2 GB. It needs as much free disk space, because macOS moves memory there. Without that it waits and says so. A session without work closes its app after two minutes.
- Expect less than double the speed and up to double the model use per hour with two sessions.

This needs a project with its own Git repository.

### Review what was done

The **Status** page lists the work by day, newest first. Filter it by result or agent, or search it. Open an item to see:

- **Who did what:** each agent with its model, time, duration, answer and reasons. In the panel you can also open its session.
- **Every attempt**, including failed ones and those the Verifier sent back, each with its own screenshots and code.
- The checks, the Verifier's reasoning, measurements, commit, and when you approved it.

**Save report** writes the item, with its screenshots and code, to one HTML file. The panel saves it in `~/Downloads`.

The factory keeps the records of the **last 20 finished items** and permanently deletes older ones with their screenshots. Save a report first if you need one for longer. Work that is waiting, in production or needs you does not count and is not deleted. Commits stay in Git.

![A finished feature with criteria, screenshots and code, waiting for Ship](docs/item.jpg)

## The agents

| Agent | Job |
| --- | --- |
| Scout | Explores the project behind your goal and fills the backlog. |
| Planner | Turns an item you added into a journey with acceptance criteria. Decides how to go on when an item fails. |
| Test Designer | Writes the test before the code exists. |
| Builder | Writes the code, including new files. |
| Tester | Runs the app in a sandbox and the tests in a real browser. A program, not a model. |
| Inspector | Looks at the desktop and phone screenshots. |
| Verifier | Reviews the code and, for features, screenshots of the feature in use on desktop and phone. Approves the work or sends it back with what is missing. |
| Shipper | Commits and merges. A program, not a model. |
| UX, Architect, Performance | Take measured problems: narrow layouts, duplicate code, slow loading. |

An item moves through **Plan, Test first, Build, Inspect, Approve** and **Ship**. Its test must fail before the build and pass after it, and every earlier test and the project's own tests must still pass. For fixes, the factory also removes each changed part in turn to see whether it was needed. When the Verifier sends a feature back, the Builder gets the reason and up to three extra turns. A later attempt continues from the best earlier build instead of starting over. These checks lower the risk. They do not replace your review.

### When an item fails

A failed item gets a second attempt. After that the Planner reads every attempt, every rejected test and the log, and decides:

- **Try it differently**, with specific instructions for the Test Designer and the Builder.
- **Rewrite or split it**, if the criteria were unclear, too large or not testable.
- **Set it aside**, with the reason. It appears under **Set aside**, never as passed. You can retry it, but you do not have to.
- **Ask you**, only about what the product should do, missing access, or something that is hard to undo.

The Planner can send an item back to work twice. If it still fails, it is set aside or becomes a question. This also applies to items you added.

A question appears under **Needs you** with two to four answers and a recommendation. Choose one or write your own. The item then moves to the front of the backlog. Other items continue while a question waits. The exception is your project's own tests: if the factory cannot repair them, it asks you and waits, because nothing can be verified until they pass.

### What the browser tests can do

Tests use the app through its visible controls, with up to 40 steps each. They can fill forms, click, press Enter on buttons and links, go back, reload, and return to an address they visited earlier, such as a record they just created. They can also remember a text the program wrote, such as generated content, and compare it later. That lets them check that saved work is still there after a reload.

Controls that only appear on hover cannot be tested. File uploads, downloads and external services are not supported either. See [Scope](docs/configuration.md#scope).

If a part of an item cannot be tested this way, the factory still builds it and the Verifier reviews that part in the code. The item then names it under **Not covered by a test**, and the change waits for your Ship.

## How items ship

The factory works in its own Git worktree on a branch named `factory/<goal>`. Further sessions add `-session-2` or `-session-3` to the name. Your checkout is not touched while it works.

- **Bug fixes and improvements** merge into your local branch once they pass.
- **Features** wait under **To approve** until you select **Ship**. Later work builds on them, so it waits too.
- New commits on your branch are merged in between items. An agent resolves conflicts, and all checks must pass afterwards.
- Uncommitted edits are never stashed or overwritten. If they touch the same files, shipping waits until you commit them.

The receiving branch is the one checked out in the project folder. Set `"target"` in the [project settings](docs/configuration.md) to choose another, or `"deliver": false` to only produce patches. Folders without their own Git repository change only when you select Ship. If a project cannot run on your Mac, its changes are marked as not tested and also wait for Ship.

A stalled or killed worker is replaced and continues with its saved item. When Desktop closes, work stops within about 15 seconds and continues after Desktop opens again.

## Try it without a model

The rehearsal runs the real factory on a copy of the [print estimator demo](examples/print-studio) with scripted answers in place of a model. It costs nothing and prints the address of its floor.

```sh
npm ci --ignore-scripts
tests/rehearse.sh
```

## Terminal commands

Run these in the project directory.

| Command | What it does |
| --- | --- |
| `oc-factory team provider/model "goal"` | Start the factory. It needs Desktop to stay open. |
| `oc-factory sprint provider/model "goal"` | Build one item and exit. |
| `oc-factory add "item"` | Add to the backlog. |
| `oc-factory sessions 2` | Set how many sessions build at the same time. |
| `oc-factory dashboard` | Print the address of the floor as a local page. |
| `oc-factory status` | Print the state as JSON. |
| `oc-factory finish` | Ship everything that is waiting. |
| `oc-factory replay` | Repeat the checks of the latest verified change without a model. For a feature, it also takes new screenshots of it in use and prints their folder. |
| `oc-factory pause`, `resume`, `stop` | Control the run. |

## Update or uninstall

Stop running factories first. To update, run `git pull --ff-only` and `./install.sh`. To remove the plugin, run `./install.sh --uninstall`. Your data and patches stay in `~/.local/share/software-factory`.

Version 4 replaces Continuous QA. The installer moves its projects, tests and history over and removes the old plugin. The `/qa-*` commands are gone.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No `/factory` command | Restart Desktop and open a local project session. |
| No panel | Approve it under **Settings > Extensions > Plugins**. Desktop asks again after an update. |
| "No credit left" or "reached its limit" | The model account needs credit or a higher limit, or start again from a session with another model. The factory asks again when the limit ends, or every 30 minutes. Select **Try again now** once it is solved. |
| Work is verified but not shipped | Commit your own edits to the files the floor names. Shipping retries by itself. |
| An item needs you | Open it and choose or write an answer. |
| An item was set aside | Open it to read the reason. Retry it if you still want it, or add it again in other words. |
| The app does not start | Add a `serve` command to the [project settings](docs/configuration.md). |

[Contributing](CONTRIBUTING.md) covers development. Released under the [MIT License](LICENSE).
