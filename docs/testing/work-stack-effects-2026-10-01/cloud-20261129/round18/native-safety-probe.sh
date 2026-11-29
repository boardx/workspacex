#!/usr/bin/env bash
set -euo pipefail
# Inspection only. available=false is NOT native execution passing.
pnpm --filter @repo/skill-sandbox exec tsx -e 'import {BubblewrapProvider} from "./src/session/provider"; import {access} from "node:fs/promises"; void(async()=>{const paths=["/usr/bin/bwrap","/opt/sandbox/session-seccomp.bpf","/opt/sandbox/node_modules"]; const present=await Promise.all(paths.map(async path=>({path,present:await access(path).then(()=>true,()=>false)}))); const available=await new BubblewrapProvider().probe(); console.log(JSON.stringify({scope:"Unchanged default native provider fixed safety probe only; no method execution or policy override",available,present},null,2));})();'
