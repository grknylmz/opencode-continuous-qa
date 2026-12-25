# Project settings and evidence

Run `oc-qa status` in your project to find its local data directory. The folder name is derived from the real project path. Stop the worker before editing `profile.json` in that directory. If no profile exists, create a JSON object and choose a model in Desktop before starting. Keep the existing fields when adding settings. A project does not need a checked-in configuration file.

## Select a project type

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
| `model` | Selected in OpenCode | Provider and model ID in `provider/model` format. |
| `visionModel` | Same as `model` | Optional model for calls with images. |
| `focus` | Empty | Project priority. Set this in **Run settings** before starting. |
| `dailyCalls` | 40 | Worker model invocations per UTC day. Retries count. Dashboard range is 1–500. |
| `intervalSeconds` | 300 | Base interval. The dashboard accepts half-minute steps from 0.5 to 1,440 minutes. |
| `runSeconds` | 600 | Active time limit per round. Time waiting for focus is excluded. |
| `requireFocus` | false | Set to true to require a visible dashboard for all team replays. A completed Desktop replay can otherwise be checked in the background. |
| `keepRuns` | 12 | Recent run directories to retain, plus the active verified team patch. |

The counter resets at UTC midnight. An exhausted budget suspends continuous work. When the task queue is empty, quiet rounds increase the delay up to 16 times the base interval. A source change can wake the loop earlier. A new source snapshot or changed test setup starts a new baseline. A changed priority invalidates queued assignments. The worker retries some transient model failures up to twice. An open dashboard connection supervises it. Recovery restarts from saved work and may repeat an unfinished test or spend another model call.

## Read the evidence

`oc-qa status` prints the project state as JSON. Look at `mode`, `phase`, `live`, `detail`, `nextRun` and `teamPatch`. A project can be enabled with no live worker while disconnected. Use Stop to disable the loop.

| Result | Meaning |
| --- | --- |
| Verified | A new patch passed checks and independent review. |
| Passed | The scenario passed. No change was accepted in this round. |
| Covered | The team found no distinct case or measurable change to pursue this round. |
| Blocked | Inspect the error. A failing check, missing configuration, model problem or resource limit can block a round. |

Local records include `plan.json` for current work, `team.json` for the regression bank and verified patch, `recoveries.json` for recovery events and `worker.log` for diagnostics. A run folder can include the following files.

- `test.json` and `baseline-checks.json` record the selected cases and original behavior.
- `before-desktop.json` and `after-1-desktop.json` record live browser results when the primary test runs in Desktop. Chromium screenshots are saved separately.
- `proof.json` records what happened when a changed region was omitted. A region can include several adjacent lines. When separating a refactor would break the module, the runner can compare the whole module against the parent instead. Technical changes that do not contribute to a gain can be removed and rechecked.
- `parent.patch` preserves the previously accepted state when present.
- `verified.patch` contains the cumulative diff. Only apply this file after review.
- `report.json`, role responses and screenshots provide supporting evidence.

To check a specific older patch, run `oc-qa replay /absolute/path/to/run-folder`. Replay requires the original source snapshot and compatible test settings. Keep evidence private. [Security and data handling](../SECURITY.md) explains why.

## Scope

Browser cases support single-page interactions, CSS selectors, form input, clicks and DOM assertions. Authentication, navigation across pages, external services, WebSockets and browser permissions can require a local demo or adapter. Architecture checks parse supported JS and TS modules up to 500 KB. Visual checks use a 390 × 844 phone viewport. Automated checks cannot assess every aspect of design, accessibility or performance.
