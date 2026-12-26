# OpenCode Continuous QA

[![macOS tests](https://github.com/grknylmz/opencode-continuous-qa/actions/workflows/test.yml/badge.svg)](https://github.com/grknylmz/opencode-continuous-qa/actions/workflows/test.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-14624b.svg)](LICENSE)

An independent plugin for **OpenCode Desktop on macOS**. Give the team a focus and start it once. Eight specialist agents explore your running app, write tests, reproduce failures, inspect screenshots and fix what is broken, round after round, for as long as OpenCode Desktop is open. Verified fixes collect on a separate local branch and merge into your branch when the list is done. Nothing is pushed.

[Install](#install) · [Try the demo](#try-the-demo) · [Review a patch](#review-a-patch) · [How it works](#how-it-works) · [Project settings](docs/configuration.md) · [Troubleshooting](#troubleshooting)

## Install

You need a Mac with Git, Node.js 24 or newer, npm, and `/usr/bin/sandbox-exec`. Install OpenCode Desktop and make the `opencode` CLI available in your shell. Sign in to an image-capable model in OpenCode. The Desktop workflow uses the built-in browser, the plugin RPC interface and the `opencode api` command.

```sh
opencode --version
node --version
git clone https://github.com/grknylmz/opencode-continuous-qa.git
cd opencode-continuous-qa
./install.sh
export PATH="$HOME/.local/bin:$PATH"
```

The installer stages the locked npm dependencies and Playwright Chromium, installs the plugin and its eight roles under `~/.local/share/continuous-qa`, registers the plugin in `~/.config/opencode/opencode.json`, and links `~/.local/bin/oc-qa`. It backs up an existing configuration before its first edit. Use your normal account without sudo. Add the PATH line to your shell profile if needed.

Open a new local project session in Desktop. If the command list is cached, restart Desktop after saving other work. Installation makes the plugin available globally for your user. **Start team** enables continuous work only in the project you select.

> [!IMPORTANT]
> Use trusted projects with synthetic data. Your selected model provider receives source excerpts, test results and screenshots. Model calls can incur charges. **There is no limit on model calls.** Work continues until you select Pause or Stop, or close Desktop. The plugin merges verified fixes into the local branch you have checked out. It never pushes or deploys. Read [Security and data handling](SECURITY.md) before running it on sensitive code.

## Try the demo

The [print estimator](examples/print-studio) has three intentional bugs, duplicate pricing logic, a layout that overflows a narrow screen, and unnecessary work during startup. Copy it to a disposable directory so you can also experiment with applying patches.

```sh
demo="$(mktemp -d)/print-studio"
cp -R examples/print-studio "$demo"
cd "$demo"
printf 'Open this directory in OpenCode Desktop\n%s\n' "$PWD"
```

1. Open that directory in Desktop, choose a model with image input and send **`/qa-live`** followed by what the team should focus on.
   > /qa-live Reproduce one reported defect per round. Start with the price of three prints. Then check Reset after invalid input and the delivery fee. Once the workflows pass, improve mobile layout, duplicate pricing logic and startup work.
2. The whole team starts at once with the model of that session. If OpenCode has not stored a model for the session yet, the command uses the one in Desktop's model picker, or asks you in the chat. To use another model, change it in the session and run `/qa-live` again.
3. The team's work appears live in that chat, in blocks of under a minute: preparation, who is working, what they decided, test results and the outcome. The stream itself makes no model calls, and you can keep chatting. OpenCode adds finished blocks to the chat's context with your next message. If a block ends while the chat's model is answering, it may add a short reply about it.
4. Send **`/qa-status`** for progress. For the pricing bug, three prints should change from €24 to €36 while one print stays €12. The team can accept a fix, reject it, or add coverage without changing code.
5. Send **`/qa-stop`** to end the run.

| Command | Purpose |
| --- | --- |
| `/qa-live <focus>` | Start the team. If it already runs, restart it with the new focus. Verified fixes are kept. |
| `/qa-live` | Resume a paused run, or show a running team in the current chat. |
| `/qa-status` | Show the current task, fixes and unresolved tasks. |
| `/qa-stop` | Stop the team in this project. |

The dashboard is optional. `/qa` opens a side panel with a button for it, and `oc-qa dashboard` prints its address. Approve the Desktop panel, or open the dashboard, to watch tests in the built-in browser. Otherwise tests run in a separate Chromium.

In this demo run, the review panel shows the same three-print order before and after the fix. The only change in this round was the quantity calculation.

![Verified print estimator patch with the original €24 total and corrected €36 total](docs/print-studio.png)

## Where fixes go

In a Git repository the team works in its own worktree on a branch named `continuous-qa/<focus>`. Your checkout is not touched while it works.

- Each verified fix is one commit by `Continuous QA`.
- New commits on your branch are merged into the fix branch between rounds. An agent resolves conflicts from both versions and the reason for each fix. All saved checks and the project tests must pass afterwards. After three failed attempts the newest project code wins, and any fix that no longer works returns to the task list.
- When no task is queued and two rounds in a row fixed nothing, or when you select **Finish and merge**, the complete result is checked once more and your branch moves forward to it.
- Uncommitted edits are never stashed or overwritten. If they touch the same files, the merge waits and retries after you commit them.
- The team then continues within the same focus on a new branch.

The receiving branch is the one checked out in the project folder, usually `main`. Set `"target"` in the project profile to choose another, or `"deliver": false` to only produce patches. Folders without their own Git repository always produce patches.

```sh
oc-qa status
oc-qa replay
git log --oneline main..continuous-qa/your-focus
```

Replay rebuilds the latest verified fix from the commit it was based on and repeats its checks without model calls.

## How it works

| Role | Decision or evidence |
| --- | --- |
| Coordinator | Finds the parts of the project behind your focus, picks a workflow and queues the rest. |
| Test designer | Explores the running app, then writes a primary test and a distinct passing control before the product code changes. |
| Visual reviewer | Examines the desktop result of the journey and the phone layout. |
| Fixer | Proposes a scoped change for a reproduced failure. |
| Architect | Targets measured duplication, import cycles or excessive branching in JS and TS. |
| UX specialist | Checks narrow layouts, accessible control names and target sizes. |
| Performance engineer | Targets blocking scripts, DOM replacements, script transfer size or a configured benchmark. |
| Independent verifier | Decides whether a failure is a real defect or a wrong test. Reviews the cumulative diff, locked cases and evidence for this round. |

The runner invokes specialists in separate OpenCode sessions as needed. It schedules measured layout, architecture and performance tasks separately from behavioral tests. Where possible those tasks reuse the saved cases. Each round assigns a single editing role. For a functional repair the failure must repeat. For a technical change a metric must improve. The runner omits changed regions in turn to check whether they contribute, reconstructs the patch in a clean copy, and repeats validation before accepting it. These checks reduce risk. A passing test or a model review can still miss a defect.

**Tireless operation.** Rounds follow each other without a pause. The plugin supervises every started project while Desktop is open, whichever session you are viewing. A stalled or killed worker is replaced and resumes its saved plan. A failed task gets one retry with fresh context, then it is listed as unresolved and the team moves on. Waits of 5 seconds to 5 minutes occur only when the model service fails, a round cannot do anything, or several rounds in a row find nothing new to test. When Desktop closes, the worker stops within about 15 seconds and continues after Desktop opens again.

**Large applications.** Set `"reuse": true` to keep sandboxed servers running between checks instead of starting one for each. See [project settings](docs/configuration.md#large-web-application).

## Terminal commands

Run `oc-qa` from the directory you want to test.

| Command | Purpose |
| --- | --- |
| `oc-qa sprint provider/model "focus"` | Run one engineering round and exit. Replace the placeholder with your OpenCode model ID. |
| `oc-qa once provider/model "focus"` | Run a focused QA cycle for one case. |
| `oc-qa dashboard provider/model "focus"` | Print a dashboard URL to open in Desktop. |
| `oc-qa status` | Inspect the current phase, remaining queue, recovery events and patch path. |
| `oc-qa replay` | Recheck the latest verified change without new model calls. |
| `oc-qa finish` | Check and merge the verified fixes after the current round. |
| `oc-qa pause`, `oc-qa resume`, `oc-qa stop` | Control the current project. |

## Update or uninstall

Stop active workers first. From the cloned repository, update with `git pull --ff-only` and rerun `./install.sh`. To unregister the plugin and remove its CLI link, run `./install.sh --uninstall`. Desktop asks you to approve the changed panel after an update. The uninstaller preserves local files, configuration backups and reviewable patches under `~/.local/share/continuous-qa`. Review that directory before deleting any data.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Missing `/qa-live` | Check `opencode --version`, open a fresh local session, and confirm the installer registered the plugin in the same user's global configuration. |
| Installer rejects settings | It supports a regular JSON file with a `plugins` array. It refuses to overwrite a symlink, conflicting JSONC file, invalid JSON or an unrelated CLI link. |
| Expired dashboard URL | Open it again from the `/qa` panel. The run itself continues without it. |
| The team does not start | Add a focus after `/qa-live` and pick a model in the session that can read images. |
| Fixes are ready but not merged | Commit your own edits to the files named in the dashboard. The merge retries by itself. |
| Blocked or no accepted change | Inspect `oc-qa status`, the latest `report.json`, `slots/stable.log` for a warm server and [project settings](docs/configuration.md). A green case alone does not require an edit. |
| Stale patch | The project changed since a patch was made without a branch. Let the team evaluate the new snapshot. |

## Development

[Contributing](CONTRIBUTING.md) covers local tests, installer checks and how to report bugs. Released under the [MIT License](LICENSE).
