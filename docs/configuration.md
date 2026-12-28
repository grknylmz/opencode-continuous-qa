# Project settings and evidence

Run `oc-factory status` in your project to find its local data directory. The folder name is derived from the real project path. Stop the worker before editing `profile.json` in that directory. Keep the existing fields when adding settings. A project does not need a checked-in configuration file.

## Any folder works

Most projects need no settings. On the first run the factory looks for a way to start the project: common dev servers, static pages and test runners. If none works, an agent reads the scripts and your goal, and proposes a command. An app in a subfolder never replaces a main app that has its own start script. A command is used only after it worked in the sandbox. The result is kept in `setup.json`. Settings in `profile.json` always win.

- **Large projects.** There is no size limit. Copies share disk space with the original on APFS volumes.
- **Projects that cannot run here.** The work is planned, built and reviewed in the code. It is marked *Not tested*, with the reason, and never merges until you select Ship.
- **Folders without Git commits, or inside a larger repository.** The factory keeps a private repository in its own data directory. Your folder changes only when you select Ship. A file you changed in the meantime keeps your version.
- **Empty folders.** The first item creates the project.

Your home folder, `/` and the factory's own data are refused. Dependencies are never installed for you.

## Set the project type yourself

| Local project | What to provide |
| --- | --- |
| Static page | An `index.html` at the project root. For a nested entry point, set `"route": "/demo/"`. |
| Vite or Next.js | A standard `dev` script beginning with `vite` or `next dev`, and dependencies already installed. |
| Other web server | An argument array in `serve` and a local readiness path in `health`. |
| CLI | A `command` argument array. The test runner appends one generated argument and checks stdout and exit status. |
| Library | A `test` argument array. In engineering mode an unchanged suite can supply the regression check. |

The runner looks for Node's built-in tests under `test/` and `tests/` with names ending in `.test.js`, `.test.cjs` or `.test.mjs` and an import of `node:test`. Set an explicit command for other runners. Use a single executable followed by arguments. Shell syntax, pipes and environment variable expansion are not interpreted.

### Web application

```json
{
  "serve": ["node", "server.mjs", "{port}"],
  "route": "/",
  "health": "/",
  "test": ["node", "--test"],
  "dependencies": true,
  "exclude": ["archives", "customer-data"]
}
```

The example assumes your server reads the port from its first argument. Bind to `127.0.0.1`. The runner replaces `{port}` with an available port. Enabling `dependencies` clones a local `node_modules` into disposable workspaces on supported volumes. It does not install dependencies for you.

### Large web application

```json
{
  "serve": ["node", "scripts/start-e2e.mjs", "--port", "{port}"],
  "services": [["node", "tests/fixtures/model-server.mjs"]],
  "env": {"MODEL_PORT": "{port2}", "MODEL_URL": "http://127.0.0.1:{port2}/v1"},
  "health": "/api/ready",
  "login": {"path": "/api/test/auth", "headers": {"x-test-auth": "local"}, "body": {"role": "admin"}},
  "test": [["node", "node_modules/typescript/bin/tsc", "--noEmit"], ["node", "node_modules/vitest/vitest.mjs", "run", "tests/chat"]],
  "reuse": true, "complete": true, "dependencies": true, "loopback": true,
  "clean": [".next"],
  "startSeconds": 420, "stepSeconds": 15,
  "notes": "Answers come from a local fixture model. No external systems exist."
}
```

| Field | Meaning |
| --- | --- |
| `reuse` | Keep sandboxed servers warm across checks and rounds. Records persist, so tests create distinct ones with `{unique}`. |
| `complete` | Copy every tracked file except environment files and keys. Files that contain credentials run in the sandbox but are never sent to a model or edited. |
| `env`, `services` | Environment for the server, and helper processes started before it. `{port}`, `{port2}` and `{port3}` are free ports. |
| `login` | A local test endpoint that returns session cookies, as `Set-Cookie` or a `cookies` array. Use test accounts only. |
| `loopback` | Let sandboxed processes connect to each other on localhost. Ports already used by other software stay blocked. The internet is always blocked. |
| `clean` | Build caches to delete before each server start. |
| `startSeconds`, `stepSeconds` | Time limits for server start and for a single test step. |
| `test` | One argument array, or a list of them. All must pass on your unmodified code. |
| `notes` | Facts about the test environment for every agent, such as what is simulated or missing. |
| `scope` | Directories to work in. By default the Scout chooses them from your goal. |

### Command-line application

```json
{
  "command": ["node", "index.js"],
  "test": ["node", "--test"]
}
```

For a library with no generated CLI cases, omit `command`. To measure performance, add `"benchmark": ["node", "tests/benchmark.mjs"]`. Print a single positive number where a smaller value is better. The runner compares medians of five samples. A benchmark gain requires a reduction of at least 10%. An increase above 5% blocks acceptance. A script size gain requires at least 1 KiB and 5% saved.

## Schedule and models

| Profile field | Default | Meaning |
| --- | --- | --- |
| `model` | None | Taken from the session where you run `/factory`, with its variant. Set at every start. |
| `focus` | None | The goal. Required at every start. Every agent receives it. |
| `target` | Checked-out branch | Local branch that receives shipped work. |
| `deliver` | true | Set to false to produce patches without a branch or merge. |
| `runSeconds` | 7200 | Watchdog for a single round. Time waiting for focus is excluded. |
| `modelSeconds` | 900 | Time limit for one model call. |
| `requireFocus` | false | Set to true to require a visible dashboard for all team replays. A completed Desktop replay can otherwise be checked in the background. |
| `parallel` | 4 | How many saved tests run side by side, from 1 to 8. Each has its own browser session. A test that fails in company runs again alone before it counts. Set to 1 if tests of the project disturb each other. |
| `sessions` | 1 | How many sessions build at the same time, from 1 to 3. Set by `/factory-sessions` and the panel, and raised by **Build in parallel**. Needs a Git project with delivery switched on. |
| `sessionMemoryGB` | 10 or 2 | Free memory, and free disk space, a further session needs before it starts. 10 if the development server is reused between rounds, otherwise 2. |
| `serverMemoryGB` | an eighth of the memory, at least 3 | A development server that uses more than this is closed between rounds and starts again when it is needed. |
| `keepRuns` | 12 | Recent run directories to retain for each session, plus the active verified team patch. |

The dashboard counts model calls for information. There is no cap. Rounds run back to back. A new source snapshot keeps the saved tests and tasks when the project uses a branch, and starts a new baseline otherwise. A changed focus replaces the task list. The worker retries transient model failures up to twice, then waits between 5 seconds and 5 minutes. A spent budget is not retried. The worker waits until the limit ends if the service says when, otherwise 30 minutes, and reports it once. A model failure does not count as an interruption of the item. Recovery restarts from saved work and may repeat an unfinished test or spend another model call.

A change first runs against all saved tests and the project tests. Only then does the factory check whether each edit is needed. The finished patch passes everything once more. A saved test that also fails without the change is set aside, does not count against it, and becomes an item to look at next.

While the Designer looks for the right controls, its pages stay open, so each look goes on from the last one. What it saw is kept in `seen/` for the next attempt at the same item. The tests themselves always start in a fresh session.

Bugs must contradict the documentation or the code. Features and improvements are judged by the criteria of the item, also where the documentation is silent.

## Read the evidence

`oc-factory status` prints the project state as JSON. Look at `mode`, `phase`, `live`, `detail`, `nextRun` and `teamPatch`. A project can be enabled with no live worker while Desktop is closed. Use Stop to disable the loop.

| Result | Meaning |
| --- | --- |
| Verified | A new patch passed checks and independent review. |
| Built | The project cannot run here. The change was reviewed in the code, was not tested, and waits for Ship. |
| Passed | The scenario passed. No change was accepted in this round. |
| Shipped | The final check passed and your local branch now contains the work. |
| Covered | The team found no distinct case or measurable change to pursue this round. |
| Blocked | Inspect the error. A failing check, missing configuration, model problem or resource limit can block a round. The panel shows the reason and the next attempt. Select Try again now to skip the wait. |

Local records include `setup.json` with the start command that was found, `backlog.json` for all items with their questions, answers and decisions, `attempts/` with the failures and rejected tests of each item, `evidence/<item>/record.json` with the agents, checks and result of every attempt, `evidence/<item>/<attempt>/` with its screenshots and patch, kept for open items and the last 20 finished ones, `plan.json` for current work, `team.json` for the regression bank and verified patch, `recoveries.json` for recovery events and `worker.log` for diagnostics. Sessions 2 and 3 keep their own `team.json`, `worker.log` and worktree under `sessions/<number>/`. `bank.json` holds the saved tests they all share. A run folder can include the following files.

- `test.json` and `baseline-checks.json` record the selected cases and original behavior.
- `before-desktop.json` and `after-1-desktop.json` record live browser results when the primary test runs in Desktop. Chromium screenshots are saved separately.
- `proof.json` records what happened when a changed region was omitted. A region can include several adjacent lines. When separating a refactor would break the module, the runner can compare the whole module against the parent instead. Technical changes that do not contribute to a gain can be removed and rechecked.
- `parent.patch` preserves the previously accepted state when present.
- `verified.patch` contains the cumulative diff. Only apply this file after review.
- `report.json`, role responses and screenshots provide supporting evidence.

To check a specific older patch, run `oc-factory replay /absolute/path/to/run-folder`. Replay requires the original source snapshot and compatible test settings. Keep evidence private. [Security and data handling](../SECURITY.md) explains why.

## Scope

Browser cases support navigation across local pages, CSS selectors with visible text, form input, clicks and DOM assertions. File uploads, downloads, external services and browser permissions are not supported. Sign-in needs a local test endpoint. In a Git repository the team tests committed code, not uncommitted edits. Architecture checks parse supported JS and TS modules up to 500 KB. Visual checks use a 390 × 844 phone viewport. Automated checks cannot assess every aspect of design, accessibility or performance.
