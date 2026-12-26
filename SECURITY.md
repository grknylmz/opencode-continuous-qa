# Security and data handling

Use Software Factory on trusted local projects with disposable data. Inspect the installer, configured commands, and generated patches before relying on them.

- **Model input.** Your configured OpenCode provider can receive source excerpts, text from the app, screenshots, test diagnostics and diffs. The nine agent definitions deny general tools. The local worker owns execution. OpenCode and provider logs can retain a copy.
- **Project copies.** The worker takes snapshots, skips symlinks, dotfiles, common secret names, large files and some generated directories. It scans text for several secret patterns. These filters can miss sensitive information. Use the profile's `exclude` array and remove sensitive data from a demo before running it.
- **Complete copies.** With `complete`, tracked files that match a secret pattern are copied into the local sandbox so the application can start. They are still withheld from agents and cannot be edited. Environment files and keys are never copied.
- **Network.** Sandboxed processes cannot reach the internet. With `loopback` they can reach each other on localhost, but not ports that other software was already using when they started.
- **Execution.** The runner uses macOS `sandbox-exec` for configured commands, fresh copies for tests and loopback servers for previews. Browser scripts and project commands still execute code. Do not treat the plugin as a sandbox for hostile projects. Do not connect real payment, email or production services.
- **Local access.** Anyone with access to the local dashboard or project data may see sensitive material. Never forward a dashboard port or publish a dashboard link. Keep `~/.local/share/software-factory` private. Its backup can contain your original OpenCode settings.
- **Git.** The factory commits to its own branch, with Git hooks disabled. Fixes and improvements then fast-forward your local branch without asking. Features wait for you to select Ship. It never pushes, rewrites history or changes uncommitted files.
- **Cost.** There is no limit on model calls. Pause or Stop a run, or close Desktop, to end spending.
- **Review.** Passing targeted tests is limited evidence. Inspect unexpected edits, omitted cases and verification evidence before applying a patch. Stop the loop before changing project settings or upgrading.

## Reporting a concern

Use GitHub's private vulnerability reporting option on the repository's Security tab if available. Otherwise, open a minimal issue asking for a private contact channel. Do not include an exploit, private project files, credentials, screenshots, session exports or raw logs in a public issue.
