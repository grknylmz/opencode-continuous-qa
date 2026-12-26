#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin || ! -x /usr/bin/sandbox-exec ]]; then
  echo 'Software Factory currently requires macOS and /usr/bin/sandbox-exec.' >&2
  exit 1
fi
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)'; then
  echo 'Install Node.js 24 or newer before running this installer.' >&2
  exit 1
fi
if [[ "${1:-}" == --uninstall ]]; then
  exec node scripts/setup.mjs --uninstall
fi
if [[ $# != 0 ]]; then echo 'Usage: ./install.sh [--uninstall]' >&2; exit 1; fi
for program in npm opencode git; do
  command -v "$program" >/dev/null || { echo "Missing $program in PATH" >&2; exit 1; }
done
/usr/bin/git --version >/dev/null
exec node scripts/setup.mjs "$(command -v opencode)"
