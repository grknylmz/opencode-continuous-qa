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
| `/factory-status` | What is in production, shipped, waiting for you or blocked. |
| `/factory-stop` | Stop. The backlog and all work are kept. |

The factory uses the model of the session where you start it. If that model is not known yet, it asks you in the chat.

The **Software Factory** panel shows the production line, each agent with its own live log, and the backlog. Select an agent to read its log or open its session. Select an item for its acceptance criteria, screenshots before and after, and the changed code. Without the panel, the same progress streams into the chat.

![A finished feature with criteria, screenshots and code, waiting for Ship](docs/item.jpg)

## The agents

| Agent | Job |
| --- | --- |
| Scout | Explores the project behind your goal and fills the backlog. |
| Planner | Turns an item you added into a journey with acceptance criteria. |
| Test Designer | Writes the test before the code exists. |
| Builder | Writes the code, including new files. |
| Tester | Runs the app in a sandbox and the tests in a real browser. A program, not a model. |
| Inspector | Looks at the desktop and phone screenshots. |
| Verifier | Reviews the code and, for features, screenshots of the feature in use on desktop and phone. Approves the work or sends it back with what is missing. |
| Shipper | Commits and merges. A program, not a model. |
| UX, Architect, Performance | Take measured problems: narrow layouts, duplicate code, slow loading. |

An item moves through **Plan, Test first, Build, Inspect, Approve** and **Ship**. Its test must fail before the build and pass after it, and every earlier test and the project's own tests must still pass. For fixes, the factory also removes each changed part in turn to see whether it was needed. When the Verifier sends a feature back, the Builder gets the reason and up to three extra turns. A later attempt continues from the best earlier build instead of starting over. After two failed attempts an item moves to **Needs you**, with the reason, and the next one starts. These checks lower the risk. They do not replace your review.

### What the browser tests can do

Tests use the app through its visible controls, with up to 40 steps each. They can fill forms, click, press Enter on buttons and links, go back, reload, and return to an address they visited earlier, such as a record they just created. That lets them check that saved work is still there after a reload.

Controls that only appear on hover cannot be tested. File uploads, downloads and external services are not supported either. See [Scope](docs/configuration.md#scope).

## How items ship

The factory works in its own Git worktree on a branch named `factory/<goal>`. Your checkout is not touched while it works.

- **Bug fixes and improvements** merge into your local branch once they pass.
- **Features** wait under **To approve** until you select **Ship**. Later work builds on them, so it waits too.
- New commits on your branch are merged in between items. An agent resolves conflicts, and all checks must pass afterwards.
- Uncommitted edits are never stashed or overwritten. If they touch the same files, shipping waits until you commit them.

The receiving branch is the one checked out in the project folder. Set `"target"` in the [project settings](docs/configuration.md) to choose another, or `"deliver": false` to only produce patches. Folders without their own Git repository always produce patches.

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
| "No credit left" | The model account needs credit, or start again from a session with another model. |
| Work is verified but not shipped | Commit your own edits to the files the floor names. Shipping retries by itself. |
| An item needs you | Open it to read the reason, then retry it or describe it more precisely. |
| The app does not start | Add a `serve` command to the [project settings](docs/configuration.md). |

[Contributing](CONTRIBUTING.md) covers development. Released under the [MIT License](LICENSE).
