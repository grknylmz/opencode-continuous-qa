#!/bin/bash
# Real install with the user's OpenCode directory isolated. No model calls.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
export npm_config_cache="${npm_config_cache:-$HOME/.npm}"
export HOME="$work/test home"
mkdir -p "$HOME/bin"
# The installer only resolves this path. Invoking a model must fail the test.
printf '#!/bin/sh\nexit 1\n' > "$HOME/bin/opencode"
chmod +x "$HOME/bin/opencode"
export PATH="$HOME/bin:$PATH"
config="$HOME/.config/opencode/opencode.json"
base="$HOME/.local/share/continuous-qa"
./install.sh
test -x "$HOME/.local/bin/oc-qa"
test -f "$base/actors/.opencode/agents/qa-fixer.md"
node --input-type=module - "$base/plugin" <<'JS'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const f=process.argv[2]
const {dashboard}=await import(pathToFileURL(f+'/dashboard.mjs'))
const panel=await dashboard(process.cwd(),'test/model')
try{
  const res=await fetch(panel.url)
  assert.match(await res.text(),/Start team/)
}finally{panel.close()}
const {chromium}=await import(pathToFileURL(f+'/node_modules/playwright/index.mjs'))
const b=await chromium.launch()
await b.close()
JS
./install.sh --uninstall
test ! -L "$HOME/.local/bin/oc-qa"
printf '%s\n' '{"plugins":["existing"],"providers":{"example":{}}}' > "$config"
mkdir -p "$base/projects/example"
echo unchanged > "$base/projects/example/verified.patch"
./install.sh
./install.sh
node - "$config" "$base/plugin" <<'JS'
const assert=require('node:assert/strict')
const cfg=require(process.argv[2])
assert.deepEqual(cfg,{plugins:['existing',process.argv[3]],providers:{example:{}}})
JS
./install.sh --uninstall
node - "$config" <<'JS'
require('node:assert/strict').deepEqual(require(process.argv[2]),{plugins:['existing'],providers:{example:{}}})
JS
grep -qx 'unchanged' "$base/projects/example/verified.patch"
printf '{invalid' > "$config"
if ./install.sh; then exit 1; fi
grep -qx '{invalid' "$config"
echo 'Installer smoke checks passed.'
