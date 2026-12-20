import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {api} from '../scripts/api.mjs'
import {initialRows,roster} from '../scripts/demo.mjs'
import {reconcile,touchesTrip,verifyRace} from '../scripts/ledger.mjs'
import {runScenario} from '../scripts/scenarios.mjs'

const boards=JSON.parse(readFileSync(new URL('../../fixtures/boards.json',import.meta.url)))
const siteActors=mode=>roster(mode).map(u=>({...u,sub:'local-'+u.actorRef,alias:u.actorRef}))
const id='BR-101'
function rows(scene,noRiver=false){
  const b=structuredClone(boards[scene])
  if(noRiver){
    b.wh.waitingIds=b.wh.waitingIds.filter(x=>x!=='R')
    b.orders=b.orders.filter(x=>x.id!=='R')
  }
  const all=[{SK:'WH',...b.wh},{SK:'INTAKE#only',delta:20}]
  for(const o of b.orders){
    all.push({SK:'ORDER#'+o.id,...o})
    if(['WAITING','ASSIGNED'].includes(o.status))all.push({SK:'ACTIVE#'+o.siteId,orderId:o.id})
  }
  for(const t of b.trips){
    if(t.driverRef){
      t.driver='local-'+t.driverRef
      all.push({SK:'SLOT#'+t.driver,tripId:t.id})
    }
    all.push({SK:'TRIP#'+t.id,...t})
  }
  return all
}
test('synthetic roster and empty opening balance',()=>{
  for(const [mode,n] of [['demo',5],['race',23]]){
    const actors=siteActors(mode)
    assert.equal(actors.length,n)
    assert.equal(new Set(actors.map(a=>a.alias)).size,n)
    const state=initialRows(actors)
    assert.equal(reconcile(state).net,0)
    assert.equal(state.length,n+4)
    assert(state.every(i=>!i.password&&!i.token&&!i.ttlEpoch))
  }
})
test('all eight supplied board scenes reconcile to one net intake',()=>{
  for(const scene in boards)assert.equal(reconcile(rows(scene)).net,20)
})
test('detect missing slot, wrong totals, duplicate active and over-reservation',()=>{
  for(const corrupt of [
    state=>state.splice(state.findIndex(r=>r.SK.startsWith('SLOT#')),1),
    state=>state[0].out=1,
    state=>state.push({SK:'ACTIVE#NORTH',orderId:'N'}),
    state=>state[0].reserved=21
  ]){
    const state=rows('claimed')
    corrupt(state)
    assert.throws(()=>reconcile(state))
  }
})
function result(n=20){
  const before=rows('reserved'),after=rows('claimed')
  const attempts=siteActors('race').slice(3,3+n).map((d,i)=>({sub:d.sub,key:randomUUID(),
    status:i?409:200,data:i?{code:'TAKEN',retryable:false}:{eventId:'C'}}))
  after.push({SK:'EVT#C',op:'claim',timeline:{[id]:{op:'claim',tripId:id}}},{SK:'CMD#local-V01#'+attempts[0].key})
  return {before,after,attempts}
}
test('race validator rejects false wins and incomplete evidence',()=>{
  for(const mutate of [
    x=>x.attempts[1].status=200,x=>x.attempts[1].status=503,x=>x.attempts[1].data.retryable=true,
    x=>x.attempts[1].data.code='KEY_REUSED',x=>x.attempts[1].sub=x.attempts[0].sub,
    x=>x.attempts[1].key=x.attempts[0].key,x=>x.after[0].reserved=0,
    x=>x.after.pop(),x=>x.after.push({SK:'EVT#extra',op:'claim',timeline:{[id]:{op:'claim'}}})
  ]){
    const x=result()
    mutate(x)
    assert.throws(()=>verifyRace(x.before,x.after,x.attempts,id))
  }
})
test('unknown API origin is rejected before credentials leave the process',()=>{
  assert.throws(()=>api('https://not-the-demo.invalid'))
})
test('response loss reuses exact method, body and key',async()=>{
  const seen=[]
  const call=api('https://demo.execute-api.ap-south-1.amazonaws.com',async(url,options)=>{
    seen.push([url,options.method,options.body,options.headers['idempotency-key']])
    if(seen.length===1)throw Error('synthetic response loss')
    return Response.json({eventId:'stored'})
  })
  const r=await call({token:'synthetic'},'/orders/N',{expectedVersion:1},randomUUID(),'PATCH')
  assert.deepEqual(seen[0],seen[1])
  assert.equal(r.data.eventId,'stored')
})

// A scripted adapter validates the harness only. It cannot prove the deployed API is atomic.
function scripted(mode){
  let scene='waiting', edited=false, returned=false, returning=false
  let paused=false,voided=false,timerElapsed=false,reclaimed=false
  const due=new Date(Date.now()-1000).toISOString()
  const users=Object.fromEntries(siteActors(mode).map(u=>[u.alias,u]))
  const extra=[], stored=new Map(), noRiver=mode==='return'
  const state=()=>{
    const current=rows(scene,noRiver)
    if(mode==='expiry')current.find(r=>r.SK==='ORDER#N').receiveBy=due
    if(paused)current[0].paused=true
    if(timerElapsed&&mode==='hold'&&!reclaimed){
      const next=rows('reserved')
      next.find(x=>x.SK==='TRIP#'+id).version=3
      return structuredClone([...next,...extra])
    }
    if(reclaimed){
      current.find(r=>r.SK==='TRIP#'+id).driver='local-V02'
      current.find(r=>r.SK==='SLOT#local-V01').SK='SLOT#local-V02'
    }
    if(voided||timerElapsed&&mode==='expiry'){
      const trip=current.find(r=>r.SK==='TRIP#'+id)
      trip.state='VOID'
      trip.version=3
      current[0].reserved=0
      current.find(r=>r.SK==='ORDER#N').status=voided?'CANCELED':'EXPIRED'
      for(const k of ['ACTIVE#NORTH','SLOT#local-V01'])current.splice(current.findIndex(r=>r.SK===k),1)
    }
    if(returning||returned){
      const t=current.find(x=>x.SK==='TRIP#'+id)
      t.state=returned?'RETURNED':'RETURNING'
      t.routeRevision=2
      current.find(x=>x.SK==='ORDER#N').status='CANCELED'
      current.splice(current.findIndex(x=>x.SK==='ACTIVE#NORTH'),1)
      if(returned){
        current[0].onHand=20
        current[0].out=0
        current.splice(current.findIndex(x=>x.SK.startsWith('SLOT#')),1)
      }
    }
    return structuredClone([...current,...extra])
  }
  const call=async(u,path,body,key=randomUUID(),method)=>{
    const op=path.split('/').at(-1)
    const response=(data={},status=200)=>({data,status,key,sub:u?.sub})
    const reject=code=>response({code,retryable:false},409)
    if(!u)return response({},401)
    if(op==='allocation-preview')return u.alias==='W'?response({winners:['N'],expectedVersion:1}):response({},403)
    if(path==='/orders/N')return response({},404)
    if(op==='board')return response({trips:scene==='reserved'?[{id}]:[]})
    if(op==='me')return response({serverTime:new Date().toISOString()})
    if(op===id){
      const trip=state().find(r=>r.SK==='TRIP#'+id)
      if(['hold','expiry'].includes(mode)&&scene==='claimed'){
        trip.expiresAt=due
        timerElapsed=true
      }
      return response(trip)
    }
    if(op==='pause'){paused=true;return response()}
    if(op==='cancel'){voided=true;return response()}
    if(op==='pickup'&&(paused||voided))return reject('WRONG_STATE')
    if(op==='claim'&&timerElapsed&&mode==='hold'){reclaimed=true;return response()}
    if(op==='report'&&scene==='delivered')return reject('WRONG_STATE')
    if(op==='receive'&&mode==='reverse') {scene='delivered';return response()}
    if(op==='candidates')return response({orderIds:noRiver?[]:['R'],queueVersion:edited?4:3})
    if(method==='PATCH'){edited=true;return response()}
    if(stored.has(key))return body.countedQuantity===19?reject('KEY_REUSED'):stored.get(key)
    if(op==='allocate'){scene='reserved';return response({tripIds:{N:id}})}
    if(op==='claim'&&scene!=='reserved')return reject('TAKEN')
    if(op==='reroute'&&body.queueVersion!==4)return reject('QUEUE_CHANGED')
    if(op==='receive'&&u.alias==='N')return reject('WRONG_STATE')
    if(op==='receive'&&scene==='rerouted')return reject('ACK_REQUIRED')
    if(body.countedQuantity===19)return reject('COUNT')
    if(op==='start-return')returning=true
    else if(op==='confirm-return')returned=true
    else scene={claim:'claimed',pickup:'picked',report:'review',reroute:'rerouted',
      acknowledge:'acknowledged',receive:'delivered'}[op]
    const eventId=randomUUID()
    extra.push({SK:'EVT#'+eventId,op,timeline:{[id]:{op}}},{SK:'CMD#'+u.sub+'#'+key})
    const reply=response({op,eventId})
    stored.set(key,reply)
    return reply
  }
  return {guard:async()=>{},sessions:async()=>users,rows:async()=>state(),call}
}
for(const mode of ['race','delivery','return'])test('scripted '+mode+' exercises the QA harness only',async()=>{
  const result=await runScenario(scripted(mode),mode)
  assert.equal(result.race.rejections,mode==='race'?19:1)
  if(mode!=='race')assert(result.replay.sameResult)
})

for(const mode of ['hold','expiry','pause','cancel','reverse'])test('scripted '+mode+' fixture checks custody guards',async()=>{
  const r=await runScenario(scripted(mode),mode)
  if(mode==='hold')assert.equal(r.workerState,'RESERVED')
  if(mode==='expiry')assert.equal(r.workerState,'VOID')
  if(mode==='pause'||mode==='cancel')assert(r.pickupBlocked)
  if(mode==='reverse')assert.equal(r.counts.delivered,20)
})
test('a stale acknowledgment or unknown trip state cannot count as delivery',()=>{
  const state=rows('delivered')
  const trip=state.find(x=>x.SK==='TRIP#'+id)
  trip.ackRouteRevision=1
  assert.throws(()=>reconcile(state))
  trip.ackRouteRevision=2
  trip.state='IMAGINARY'
  assert.throws(()=>reconcile(state))
})

test('events match a trip by the merged API timeline or by a legacy tripId',()=>{
  assert(touchesTrip({timeline:{[id]:{op:'claim'}}},id))
  assert(touchesTrip({tripId:id},id))
  assert(!touchesTrip({timeline:{'BR-999':{}}},id))
  assert(!touchesTrip({op:'claim'},id))
})
