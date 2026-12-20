import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {ok} from './api.mjs'
import {reconcile,one,byPrefix} from './ledger.mjs'
import {blocked} from './scenarios.mjs'

export async function exercise(env,mode){
  const {call,rows}=env, {W,R,V01}=await env.sessions(mode)
  const state=await rows(), ref=one(state,'WH')
  assert.equal(byPrefix(state,'TRIP').length,0)
  const river=byPrefix(state,'ORDER').find(o=>o.siteId==='RIVER')
  const north=byPrefix(state,'ORDER').find(o=>o.siteId==='NORTH')
  const reason='QA fixture', stock=async(delta,reference,kind)=>call(W,'/stock',{
    expectedVersion:one(await rows(),'WH').version,delta,reference,reason,kind})
  const preview=async()=>{
    const {expectedVersion,validUntil,winners}=await ok(call(W,'/allocation-preview'))
    return {expectedVersion,validUntil,winners}
  }
  const pair=async(requests,win)=>{
    const responses=await Promise.all(requests)
    assert.deepEqual(responses.map(a=>a.status).sort(),[win,409])
    assert.equal(responses.find(r=>r.status===409).data.retryable,false)
    return responses.find(a=>a.status===win)
  }
  assert.equal(ref.net,20)
  if(mode==='slot'){
    await ok(stock(20,'second','INTAKE'))
    const proposal=await preview()
    assert.deepEqual(proposal.winners,[north.id,river.id])
    const {tripIds}=await ok(call(W,'/allocate',proposal))
    const d2=await env.relogin('V01')
    assert(V01.sub===d2.sub)
    const before=await rows()
    const intents=proposal.winners.map((o,i)=>({path:'/trips/'+tripIds[o]+'/claim',
      actor:[V01,d2][i],body:{expectedVersion:one(before,'TRIP#'+tripIds[o]).version},key:randomUUID()}))
    const winner=await pair(intents.map(t=>call(t.actor,t.path,t.body,t.key)),200)
    const chosen=intents.find(t=>t.key===winner.key)
    const repeated=await ok(call(chosen.actor,chosen.path,chosen.body,chosen.key))
    assert.deepEqual(repeated,winner.data)
    await blocked(env,()=>call(chosen.actor,chosen.path,{expectedVersion:9999},chosen.key),[409],'KEY_REUSED')
    const result=await rows(), trips=byPrefix(result,'TRIP')
    assert.equal(trips.filter(t=>t.state==='RESERVED').length,1)
    assert.equal(trips.filter(t=>t.state==='CLAIMED').length,1)
    assert.equal(byPrefix(result,'SLOT').length,1)
    assert.equal(byPrefix(result,'EVT').filter(e=>e.op==='claim').length,1)
    assert.deepEqual(reconcile(result),reconcile(before))
    return {mode,actors:1,sessions:2,claims:1,slots:1,replay:true,counts:reconcile(result)}
  }
  await blocked(env,()=>stock(20,'demo-20','INTAKE'),[409])
  const stale=await preview()
  await ok(call(R,'/orders/'+river.id+'/cancel',{expectedVersion:river.version,reason}))
  await blocked(env,()=>call(W,'/allocate',stale),[409])
  const valid={quantity:20,urgency:'STANDARD',receiveBy:river.receiveBy}
  for(const bad of [{quantity:0},{quantity:501},{quantity:1.5},{receiveBy:'2000-01-01T00:00:00.000Z'},{urgency:'URGENT'}])
    await blocked(env,()=>call(R,'/orders',{...valid,...bad}),[400,409])
  const second=await env.relogin('R')
  await pair([call(R,'/orders',valid),call(second,'/orders',valid)],201)
  assert.equal(one(await rows(),'WH').waitingIds.length,2)
  await ok(stock(-10,'minus10','CORRECTION'))
  assert.deepEqual((await preview()).winners,[])
  await ok(stock(30,'plus30','INTAKE'))
  assert.equal((await preview()).winners.length,2)
  await ok(stock(-20,'minus20','CORRECTION'))
  const plan=await preview()
  assert.deepEqual(plan.winners,[north.id])
  await pair([call(W,'/allocate',plan),call(W,'/allocate',plan)],200)
  await blocked(env,()=>stock(-1,'invalid','CORRECTION'),[400,409])
  const final=await rows()
  assert.equal(byPrefix(final,'TRIP').length,1)
  assert.equal(reconcile(final).reserved,20)
  return {mode,duplicateIntakeBlocked:true,invalidInputs:5,stalePlanBlocked:true,approvals:1,counts:reconcile(final)}
}
