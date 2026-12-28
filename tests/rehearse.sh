#!/bin/bash
# Runs the real factory on a copy of the demo with a scripted model, and prints
# the address of its floor. Costs nothing. Press Ctrl+C to end it.
# REHEARSAL_SESSIONS=2 lets two sessions build at the same time.
# REHEARSAL_MEMORY=1 starts them with 1 GB of free memory each.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d); work=$(cd "$work" && pwd -P); trap 'kill 0 2>/dev/null; rm -rf "$work"' EXIT
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}" HOME="$work"
mkdir -p "$work/.local/share/software-factory/actors" "$work/engine"
cp -R ./*.mjs gui web package.json "$work/engine/"; ln -s "$PWD/node_modules" "$work/engine/node_modules"; cp tests/rehearsal.mjs "$work/engine/rehearsal.mjs"
cp -R examples/print-studio "$work/print-studio"
git -C "$work/print-studio" init -qb main; git -C "$work/print-studio" config user.name Demo; git -C "$work/print-studio" config user.email demo@example.invalid
git -C "$work/print-studio" add .; git -C "$work/print-studio" commit -qm start
printf '{"cli":"%s","node":"%s"}' "$work/engine/rehearsal.mjs" "$(node -p process.execPath)" > "$work/engine/runtime.json"
cat > "$work/engine/run.mjs" <<'JS'
import {dashboard} from './dashboard.mjs'
import {control,pulseAll} from './state.mjs'
import {act} from './backlog.mjs'
import {home,save} from './state.mjs'
const dir=process.argv[2]
if(process.env.REHEARSAL_ADD)act(home(dir),{op:'add',text:process.env.REHEARSAL_ADD})
if(process.env.REHEARSAL_MEMORY)save(home(dir)+'/profile.json',{sessionMemoryGB:Number(process.env.REHEARSAL_MEMORY)})
if(process.env.REHEARSAL_SESSIONS)control(dir,{action:'sessions',count:Number(process.env.REHEARSAL_SESSIONS)})
control(dir,{action:'team',model:'rehearsal/scripted',focus:'Fix the reported defects and offer gift wrapping',owner:'desktop:rehearsal'})
setInterval(()=>pulseAll('desktop:rehearsal'),2000)
console.log('Floor: '+(await dashboard(dir)).url)
console.log('Project: '+dir)
JS
node "$work/engine/run.mjs" "$work/print-studio"
