# OpenCode Continuous QA

[![macOS tests](https://github.com/grknylmz/opencode-continuous-qa/actions/workflows/test.yml/badge.svg)](https://github.com/grknylmz/opencode-continuous-qa/actions/workflows/test.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-14624b.svg)](LICENSE)

An independent plugin for **OpenCode Desktop on macOS**. Give the team a goal, start it once, and review its work as a cumulative Git patch. Eight specialist agents plan tests, reproduce failures, inspect mobile screenshots and propose changes. The runner works in disposable copies. It leaves your project files and Git history alone.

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
> Use trusted projects with synthetic data. Your selected model provider receives source excerpts, test results and screenshots. Model calls can incur charges. The plugin never merges, pushes or deploys a patch. Read [Security and data handling](SECURITY.md) before running it on sensitive code.

## Try the demo

The [print estimator](examples/print-studio) has three intentional bugs, duplicate pricing logic, a layout that overflows a narrow screen, and unnecessary work during startup. Copy it to a disposable directory so you can also experiment with applying patches.

```sh
demo="$(mktemp -d)/print-studio"
cp -R examples/print-studio "$demo"
cd "$demo"
printf 'Open this directory in OpenCode Desktop\n%s\n' "$PWD"
```

1. Open that directory in Desktop, choose a model with image input and send **`/qa-live`**. Open the returned loopback URL in the built-in browser if the tab does not open automatically.
2. Check the project name and model. Under **Run settings**, set the interval to one minute for the demo. Try this priority.
   > Reproduce one reported defect per round. Start with the price of three prints. Then check Reset after invalid input and the delivery fee. Once the workflows pass, improve mobile layout, duplicate pricing logic and startup work.
3. Click **Start team** once. Leave the dashboard open. The live frame exercises the primary case. The runner compares each assertion with a second run in Chromium, which supplies the screenshots. Select the dashboard tab if it says **Waiting for focus**.
4. Watch **Work plan**, **Measurements** and **Checks**. For the pricing bug, three prints should change from €24 to €36 while one print stays €12. The team can accept a patch, reject it, or add coverage without changing code.
5. Click **Stop** before closing the dashboard to disable future runs. **Pause** and **Resume** preserve verified progress. The previous patch remains available even if a later round fails.

In this demo run, the review panel shows the same three-print order before and after the fix. The only change in this round was the quantity calculation.

![Verified print estimator patch with the original €24 total and corrected €36 total](docs/print-studio.png)

## Review a patch

Run these commands from the same project directory. A verified team patch must exist first.

```sh
oc-qa status
oc-qa replay
patch_path="$(oc-qa status | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).teamPatch')"
git apply --stat "$patch_path"
git apply --check "$patch_path"
```

Inspect the diff in Desktop or open the file printed by `oc-qa status`. Replay checks the source snapshot and the saved evidence, rebuilds the patch independently, runs the retained cases twice and runs the configured project tests. Apply **only the latest cumulative patch** if you decide to integrate it. Each accepted patch includes earlier fixes against the same starting snapshot. Applying a patch changes that snapshot.

## How it works

| Role | Decision or evidence |
| --- | --- |
| Coordinator | Selects a documented workflow and saves the remaining tasks for later rounds. |
| Test designer | Writes a primary test and a distinct passing control before the product code changes. |
| Visual reviewer | Examines the mobile screenshot and records visible problems. |
| Fixer | Proposes a scoped change for a reproduced failure. |
| Architect | Targets measured duplication, import cycles or excessive branching in JS and TS. |
| UX specialist | Checks narrow layouts, accessible control names and target sizes. |
| Performance engineer | Targets blocking scripts, DOM replacements, script transfer size or a configured benchmark. |
| Independent verifier | Reviews the cumulative diff, locked cases and evidence for this round. |

The runner invokes specialists in separate OpenCode sessions as needed. It schedules measured layout, architecture and performance tasks separately from behavioral tests. Where possible those tasks reuse the saved cases. Each round assigns a single editing role. For a functional repair the failure must repeat. For a technical change a metric must improve. The runner omits changed regions in turn to check whether they contribute, reconstructs the patch in a clean copy, and repeats validation before accepting it. These checks reduce risk. A passing test or a model review can still miss a defect.

**Recovery.** An open browser connection keeps the supervisor active even if browser timers slow down. The supervisor checks worker health, attempts to wake a stalled worker and replaces a dead one. It resumes from saved plans and verified work. Unverified edits can be discarded. If the tab disconnects, the worker exits after about 15 seconds. Reopening an enabled project dashboard can restart it. The team can compare completed browser results in the background. Native screenshots still need a visible tab. To make every Desktop replay wait for the tab, set `"requireFocus": true` in the [project profile](docs/configuration.md).

**Limits.** Defaults are 40 worker model calls per project per UTC day, five minutes between rounds and ten active minutes per round. Quiet rounds with an empty queue increase the interval. Token charges vary by provider and request size. Opening the dashboard can also use your OpenCode session. See [settings and evidence](docs/configuration.md) for supported projects and controls.

## Terminal commands

Run `oc-qa` from the directory you want to test.

| Command | Purpose |
| --- | --- |
| `oc-qa sprint provider/model` | Run one engineering round and exit. Replace the placeholder with your OpenCode model ID. |
| `oc-qa once provider/model` | Run a focused QA cycle for one case. |
| `oc-qa dashboard provider/model` | Print a dashboard URL to open in Desktop. |
| `oc-qa status` | Inspect the current phase, remaining queue, recovery events and patch path. |
| `oc-qa replay` | Recheck the latest verified change without new model calls. |
| `oc-qa pause`, `oc-qa resume`, `oc-qa stop` | Control the current project. Keep the dashboard open for continuous work. |

## Update or uninstall

Stop active workers first. From the cloned repository, update with `git pull --ff-only` and rerun `./install.sh`. To unregister the plugin and remove its CLI link, run `./install.sh --uninstall`. Restart Desktop to unload a cached plugin. The uninstaller preserves local files, configuration backups and reviewable patches under `~/.local/share/continuous-qa`. Review that directory before deleting any data.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Missing `/qa-live` | Check `opencode --version`, open a fresh local session, and confirm the installer registered the plugin in the same user's global configuration. |
| Installer rejects settings | It supports a regular JSON file with a `plugins` array. It refuses to overwrite a symlink, conflicting JSONC file, invalid JSON or an unrelated CLI link. |
| No dashboard or expired URL | Run `/qa-live` again. Use the newest link. Leave the tab open during work. |
| Waiting for focus | Select the live tab and keep it visible for the screenshot. |
| Blocked or no accepted change | Inspect `oc-qa status`, the latest `report.json`, model budget and [project settings](docs/configuration.md). A green case alone does not require an edit. |
| Stale patch | Your project changed. Let the team evaluate the new snapshot before applying anything. |

## Development

[Contributing](CONTRIBUTING.md) covers local tests, installer checks and how to report bugs. Released under the [MIT License](LICENSE).
