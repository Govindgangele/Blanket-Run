import {readdirSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
for(const folder of ['scripts','test'])for(const f of readdirSync(folder).filter(f=>f.endsWith('.mjs')))
  execFileSync(process.execPath,['--check',folder+'/'+f],{stdio:'inherit'})
const plan=JSON.parse(readFileSync('test-plan.json'))
assert.equal(new Set(plan.scenarios.map(s=>s.id)).size,18)
assert(plan.scenarios.every(s=>s.status==='NOT_RUN'))
const api=JSON.parse(readFileSync('../shared/openapi.json'))
assert.equal(api.info.version,'4.0.0')
for(const path of ['claim','pickup','report','reroute','acknowledge','receive','start-return','confirm-return'])
  assert(api.paths['/trips/{tripId}/'+path].post)
console.log('Syntax, v4 contract and unexecuted QA matrix verified')
