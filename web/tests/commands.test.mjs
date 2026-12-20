import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { commandQueue, deliver, wire } from '../src/commands.ts'
import { createApi } from '../src/api.ts'

const spec=JSON.parse(readFileSync(new URL('../../shared/openapi.json',import.meta.url)))
const claim={op:'claim',id:'BR-101',body:{expectedVersion:1}}
const intent={command:claim,key:'test-key',created:0}
const signal=new AbortController().signal
const result={op:'claim',resourceId:'BR-101',version:2,eventId:'e',serverTime:'2026-12-19T12:04:00Z'}
const ok=()=>Response.json(result)
const failure=(status,code)=>Response.json({code,retryable:true},{status})
const clock=()=>1000
function memory(){
  const map=new Map()
  return {getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k)}
}
test('routes and methods match every OpenAPI write operation',()=>{
  for(const op of Object.values(spec.paths).flatMap(path=>[path.post,path.patch]).filter(Boolean).map(x=>x.operationId)) {
    const {method,path}=wire({op,id:'r_1',body:{}})
    const template=path.replace('/r_1',path.startsWith('/trips/')? '/{tripId}':'/{orderId}')
    assert.equal(spec.paths[template][method.toLowerCase()].operationId,op)
  }
  assert.throws(()=>wire({...claim,id:'../bad'}))
})
test('dropped write survives reload only for the same identity with unchanged body and key',async()=>{
  const db=memory()
  const queue=commandQueue(db,'A',()=> 'key-a')
  const original=structuredClone(claim)
  const seen=[]
  const drop=async i=>{seen.push(JSON.stringify(i));throw new TypeError('offline')}
  assert.equal((await queue.run(original,drop,signal,clock)).kind,'unknown')
  original.body.expectedVersion=99
  assert.equal(commandQueue(db,'B').pending(),undefined)
  const restored=commandQueue(db,'A',()=> 'key-b')
  await assert.rejects(restored.run(original,ok,signal,clock),/previous/)
  const replay=await restored.run(undefined,async i=>{seen.push(JSON.stringify(i));return ok()},signal,clock)
  assert.equal(seen[0],seen[1])
  assert.deepEqual(replay.result,result)
  assert.equal(restored.pending(),undefined)
  await restored.run(original,drop,signal,clock)
  assert.equal(restored.pending().key,'key-b')
})
test('one in-flight action and no concurrent replay',async()=>{
  const queue=commandQueue(memory(),'A')
  let finish
  const running=queue.run(claim,()=>new Promise(resolve=>finish=resolve),signal,clock)
  await assert.rejects(queue.run(claim,ok,signal,clock),/sending/)
  await assert.rejects(queue.run(undefined,ok,signal,clock),/sending/)
  finish(ok())
  assert.equal((await running).kind,'confirmed')
})
test('429 then 503 use two increasing delays and identical wire requests',async t=>{
  const responses=[failure(429,'BUSY'),failure(503,'UNAVAILABLE'),ok()]
  const fetch=t.mock.method(globalThis,'fetch',async()=>responses.shift())
  const api=createApi({origin:'https://example.test',token:async()=>'dummy'},()=>{})
  const waits=[]
  assert.equal((await deliver(intent,api.send,signal,clock,async ms=>waits.push(ms))).kind,'confirmed')
  assert.equal(waits.length,2)
  assert.ok(waits[0]<waits[1])
  for (const call of fetch.mock.calls) {
    const [url,init]=call.arguments
    assert.equal(url,'https://example.test/api/trips/BR-101/claim')
    assert.equal(init.headers.get('Idempotency-Key'),intent.key)
    assert.equal(init.headers.get('Authorization'),'Bearer dummy')
    assert.equal(init.method,'POST')
    assert.equal(init.body,'{"expectedVersion":1}')
  }
  assert.equal(fetch.mock.calls.length,3)
  await assert.rejects(createApi({fixtureUrl:()=>'/mock'},()=>{}).send(intent,signal),/Read-only/)
  assert.equal(fetch.mock.calls.length,3)
})
test('unavailable, incomplete, wrong-status and mismatched success remain unresolved',async()=>{
  let calls=0
  const out=await deliver(intent,async()=>{calls++;return new Response('',{status:502})},signal,clock,async()=>{})
  assert.equal(calls,3)
  assert.equal(out.kind,'unknown')
  for(const r of [Response.json(result,{status:201}),Response.json({}),Response.json({...result,op:'pickup'}),new Response('html')])
    assert.equal((await deliver(intent,async()=>r,signal,clock)).kind,'unknown')
})
test('definite rejections refresh instead of replaying, key conflicts require investigation',async()=>{
  for(const code of ['TAKEN','EXPIRED','WRONG_STATE','QUEUE_CHANGED','PAUSED','KEY_REUSED','REPLAY_EXPIRED']) {
    const queue=commandQueue(memory(),'A')
    const outcome=await queue.run(claim,async()=>failure(409,code),signal,clock)
    const blocked=['KEY_REUSED','REPLAY_EXPIRED'].includes(code)
    assert.equal(outcome.kind,blocked?'investigate':'rejected')
    assert.equal(!!queue.pending(),blocked)
    if(code==='TAKEN') assert.match(outcome.message,/Already claimed/)
  }
})
test('replay expires after seven days, unavailable storage blocks dispatch',async()=>{
  const queue=commandQueue(memory(),'A')
  await queue.run(claim,async()=>{throw Error()},signal,clock)
  let calls=0
  const send=async()=>{calls++;return ok()}
  assert.equal((await queue.run(undefined,send,signal,()=>1000+7*86400000)).kind,'investigate')
  const full=commandQueue({...memory(),setItem(){throw Error('full')}},'A')
  await assert.rejects(full.run(claim,send,signal,clock),/full/)
  assert.equal(calls,0)
})
test('receipt conflicts give a specific recovery step and never auto-replay',async()=>{
  const receive={op:'receive',id:'BR-101',body:{expectedVersion:6,expectedRouteRevision:2,label:'BR-101',countedQuantity:20}}
  for (const [code,expected] of [['ROUTE_CHANGED',/review the new destination/],
    ['ACK_REQUIRED',/driver to acknowledge/],['COUNT_MISMATCH',/Report the count discrepancy/]]) {
    let calls=0
    const queue=commandQueue(memory(),'shelter')
    const outcome=await queue.run(receive,async()=>{calls++;return failure(409,code)},signal,clock)
    assert.equal(calls,1)
    assert.equal(outcome.kind,'rejected')
    assert.match(outcome.message,expected)
    assert.equal(queue.pending(),undefined)
  }
})
