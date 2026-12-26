# Contributing

Start with a small reproducible case using synthetic data. Include the macOS, Node.js and OpenCode versions, the expected behavior and the observed behavior. Keep screenshots, session exports and private configuration out of issues and commits.

## Local checks

Use a Mac with Git, Node.js 24 or newer and npm. The default tests do not need an OpenCode account or a model.

```sh
npm ci --ignore-scripts
node_modules/.bin/playwright install chromium --only-shell
npm run typecheck
npm test
npm run test:bun
tests/install-smoke.sh
```

The supervisor test runs a worker with no runnable project in a temporary home. It verifies the PID and command line before suspending and terminating that test worker. It checks automatic recovery and confirms that a stopped worker stays stopped.

The smoke test installs under a temporary home, uses a placeholder CLI that cannot call a model, and reuses the Chromium download. It runs the installed worker until its first model call fails and checks installation, reinstallation, preservation of existing settings, removal and invalid JSON handling. GitHub Actions runs the same checks on macOS.

`tests/rehearse.sh` runs the whole factory on the demo project with scripted answers and prints the address of its floor. Use it to see interface changes. The page draws the same view as the Desktop panel, so check the panel in Desktop too.

## What to change

| Area | Files |
| --- | --- |
| Desktop integration and CLI | `server.ts`, `gui/init.ts`, `factory.mjs` |
| Factory floor | `gui/floor.ts` (shared view), `floor.mjs` (its data), `web/`, `dashboard.mjs` |
| Team orchestration | `backlog.mjs`, `activity.mjs`, `worker.mjs`, `planning.mjs`, `engineering.mjs`, `agents/` |
| Verification | `lab.mjs`, `web.mjs`, `metrics.mjs`, `proof.mjs`, `replay.mjs` |
| Isolation, persistence and recovery | `workspace.mjs`, `state.mjs`, `recovery.mjs` |
| Installation | `install.sh`, `scripts/setup.mjs` |

Keep changes focused. Add a regression test for bug fixes. Preserve the review boundary, the original project snapshot, saved tests and explicit stop behavior. Describe your verification and any limitations in the pull request. By contributing, you agree to license your contribution under the [MIT License](LICENSE).
