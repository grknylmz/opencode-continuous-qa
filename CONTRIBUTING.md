# Contributing

Start with a small reproducible case using synthetic data. Include the macOS, Node.js and OpenCode versions, the expected behavior and the observed behavior. Keep screenshots, session exports and private configuration out of issues and commits.

## Local checks

Use a Mac with Git, Node.js 24 or newer and npm. The default tests do not need an OpenCode account or a model.

```sh
npm ci --ignore-scripts
node_modules/.bin/playwright install chromium --only-shell
npm run typecheck
npm test
tests/install-smoke.sh
```

The supervisor test runs a budget-exhausted worker in a temporary home. It verifies the PID and command line before suspending and terminating that test worker. It checks automatic recovery and confirms that a stopped worker stays stopped.

The smoke test installs under a temporary home, uses a placeholder CLI that cannot call a model, and reuses the Chromium download. It starts the installed worker with an exhausted model budget and checks installation, reinstallation, preservation of existing settings, removal and invalid JSON handling. GitHub Actions runs the same checks on macOS.

For an end-to-end test, follow the [print estimator demo](README.md#try-the-demo). It uses the chosen provider and counts towards your budget. The optional scripts in `tests/live.mjs` and `tests/team-live.mjs` use a local Playwright dashboard with simulated focus. Use the actual Desktop app to verify its browser integration.

## What to change

| Area | Files |
| --- | --- |
| Desktop integration and CLI | `server.ts`, `dashboard.mjs`, `dashboard.html`, `gui/`, `qa.mjs` |
| Team orchestration | `worker.mjs`, `planning.mjs`, `engineering.mjs`, `agents/` |
| Verification | `lab.mjs`, `web.mjs`, `metrics.mjs`, `proof.mjs`, `replay.mjs` |
| Isolation, persistence and recovery | `workspace.mjs`, `state.mjs`, `recovery.mjs` |
| Installation | `install.sh`, `scripts/setup.mjs` |

Keep changes focused. Add a regression test for bug fixes. Preserve the review boundary, the original project snapshot, saved tests and explicit stop behavior. Describe your verification and any limitations in the pull request. By contributing, you agree to license your contribution under the [MIT License](LICENSE).
