import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const body=p=>readFileSync(p,'utf8')
const load=p=>JSON.parse(body(p))
const api=load('shared/openapi.json'), boards=load('fixtures/boards.json')
const ops=Object.values(api.paths).flatMap(p=>Object.values(p))
assert.equal(ops.length,24)
assert.equal(new Set(ops.map(x=>x.operationId)).size,ops.length)
const writes=ops.filter(x=>x.requestBody)
assert.equal(writes.length,17)
for(const op of writes)assert(op.parameters.some(p=>p.name==='Idempotency-Key'&&p.required))
for(const x of body('shared/openapi.json').matchAll(/"#\/components\/schemas\/(\w+)"/g))assert(api.components.schemas[x[1]])
stripTypeScriptTypes(body('shared/contract.ts'))
assert.equal(Object.keys(boards).length,8)
for(const [scene,b] of Object.entries(boards)){
 const w=b.wh, t=b.trips[0]
 assert.equal(w.net,20)
 assert(w.reserved>=0&&w.reserved<=w.onHand)
 assert.equal(w.onHand+w.out+w.delivered,w.net)
 assert.deepEqual(w.waitingIds,b.orders.filter(o=>o.status==='WAITING').map(o=>o.id))
 assert.equal(w.out,['IN_TRANSIT','REVIEW','RETURNING'].includes(t?.state)?20:0)
 assert.equal(w.reserved,['RESERVED','CLAIMED'].includes(t?.state)?20:0)
 assert.equal(w.delivered,t?.state==='DELIVERED'?20:0)
 if(t){
  assert.equal(t.id,'BR-101');assert.equal(t.quantity,20)
  assert(t.ackRouteRevision<=t.routeRevision)
  const o=b.orders.find(o=>o.id===t.orderId)
  assert.equal(o.siteId,t.destinationId);assert.equal(o.tripId,t.id)
  assert.equal(o.status,scene==='delivered'?'DELIVERED':'ASSIGNED')
 }
}
const previews=load('fixtures/previews.json')
assert(Date.parse(boards.reserved.serverTime)<Date.parse(previews.waiting.validUntil))
assert.equal(Date.parse(boards.claimed.trips[0].expiresAt)-Date.parse(boards.claimed.serverTime),900000)
assert.deepEqual(previews.waiting.winners,[boards.reserved.trips[0].orderId])
assert.deepEqual(previews.review.orderIds,[boards.rerouted.trips[0].orderId])
assert.equal(boards.rerouted.trips[0].ackRouteRevision,1)
assert.equal(boards.rerouted.trips[0].routeRevision,2)
assert.equal(boards.delivered.trips[0].ackRouteRevision,2)
assert.equal(boards.delivered.wh.delivered,20)
console.log('OK: 24 API operations, 17 keyed mutations, 8 synthetic board snapshots. No product tests ran.')
if(process.argv.includes('--release')){
 const required=['domain','api','web','infra','qa'].flatMap(p=>[p+'/package.json',p+'/package-lock.json']).concat(['domain/index.ts','api/dist/http.mjs','api/dist/sweep.mjs','web/dist/index.html','docs/evidence/run.json','docs/CREDITS.md','docs/AI-USE.md'])
 const missing=required.filter(f=>!existsSync(f))
 assert(!missing.length,'Still missing: '+missing.join(', '))
 assert(!body('domain/index.ts').includes('BOUNDARY_STUB'),'Remove the stub by implementing the domain module')
 const run=load('docs/evidence/run.json')
 assert.equal(run.source,'aws-demo')
 assert(run.commit&&run.scenarios?.length>=1)
 console.log('File checks complete. Inspect actual results, credits, eligibility and public links manually.')
}
