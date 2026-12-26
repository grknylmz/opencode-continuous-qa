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
base="$HOME/.local/share/software-factory"
./install.sh
test -x "$HOME/.local/bin/oc-factory"
test -x "$base/plugin/factory-stream"
test -f "$base/actors/.opencode/agents/factory-builder.md"
node --input-type=module - "$base/plugin" <<'JS'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
const f=process.argv[2]
// Exercise the installed worker, including its transitive imports, without a provider.
const {home,read,save}=await import(pathToFileURL(f+'/state.mjs'))
const demo=process.cwd()+'/examples/print-studio',root=home(demo)
save(root+'/profile.json',{runSeconds:60,keepRuns:1,model:'test/model',focus:'demo'})
save(root+'/control.json',{mode:'sprint',epoch:'install'})
execFileSync(process.execPath,[f+'/worker.mjs',demo,'install'],{timeout:60000})
assert.equal(read(root+'/control.json').mode,'complete')
assert.match(read(root+'/status.json').detail,/^scout: /)
await import(pathToFileURL(f+'/replay.mjs'))
const {dashboard}=await import(pathToFileURL(f+'/dashboard.mjs'))
const panel=await dashboard(process.cwd())
try{
  const res=await fetch(panel.url)
  assert.match(await res.text(),/Software Factory/)
}finally{panel.close()}
const {chromium}=await import(pathToFileURL(f+'/node_modules/playwright/index.mjs'))
const b=await chromium.launch()
await b.close()
JS
./install.sh --uninstall
test ! -L "$HOME/.local/bin/oc-factory"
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
# An installation from before the rename moves over with its projects.
old="$HOME/.local/share/continuous-qa"
mkdir -p "$old/plugin" "$old/projects/abc"
printf '%s' "{\"run\":\"$old/projects/abc/runs/1\"}" > "$old/projects/abc/team.json"
ln -s "$old/plugin/qa.mjs" "$HOME/.local/bin/oc-qa"
node -e 'const fs=require("fs"),f=process.argv[1],c=JSON.parse(fs.readFileSync(f));c.plugins=["existing",process.argv[2]];fs.writeFileSync(f,JSON.stringify(c))' "$config" "$old/plugin"
./install.sh
test ! -e "$old/plugin"; test ! -L "$HOME/.local/bin/oc-qa"
grep -q "$base/projects/abc/runs/1" "$base/projects/abc/team.json"
node - "$config" "$base/plugin" <<'JS'
require('node:assert/strict').deepEqual(require(process.argv[2]).plugins,['existing',process.argv[3]])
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
