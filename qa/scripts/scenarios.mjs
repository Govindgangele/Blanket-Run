import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {ok} from './api.mjs'
import {byPrefix,one,reconcile,touchesTrip,verifyRace} from './ledger.mjs'

const reason='Synthetic receiving change'
const route=t=>({expectedVersion:t.version,expectedRouteRevision:t.routeRevision})
const receipt=t=>({...route(t),label:t.id,countedQuantity:t.quantity})
const snapshot=rows=>rows.filter(r=>/^(WH$|TRIP#|ORDER#|SLOT#|ACTIVE#|EVT#|INTAKE#)/.test(r.SK))
  .sort((a,b)=>a.SK.localeCompare(b.SK))
function unchanged(before,after){
  assert(isDeepStrictEqual(snapshot(before),snapshot(after)),'Unexpected business mutation')
}
export async function blocked(env,submit,statuses,code){
  const before=await env.rows(), r=await submit()
  assert(statuses.includes(r.status),'Expected rejection, got HTTP '+r.status)
  if(code)assert.equal(r.data.code,code)
  unchanged(before,await env.rows())
}
export async function replay(env,actor,path,body,op,id){
  const key=randomUUID(), original=await ok(env.call(actor,path,body,key))
  // Treat the response as lost to the client. Reissue without a state refresh.
  const first=await env.rows()
  const repeated=await ok(env.call(actor,path,body,key))
  const second=await env.rows()
  assert(isDeepStrictEqual(original,repeated),'Stored result changed on replay')
  assert.equal(original.op,op)
  one(second,'CMD#'+actor.sub+'#'+key)
  const events=byPrefix(second,'EVT').filter(e=>e.op===op&&touchesTrip(e,id))
  assert.equal(events.length,1)
  assert.equal(events[0].SK,'EVT#'+original.eventId)
  unchanged(first,second)
  assert.deepEqual(reconcile(first),reconcile(second))
  await blocked(env,()=>env.call(actor,path,{...body,countedQuantity:19},key),[409],'KEY_REUSED')
  return {sameResult:true,events:1,stockUnchangedOnRetry:true,changedPayloadBlocked:true}
}

export async function runScenario(env,mode){
  assert(['race','delivery','return','expiry','hold','resume','pause','cancel','reverse','overdue'].includes(mode))
  const {call,rows}=env, users=await env.sessions(mode)
  const {W,N,R}=users, drivers=Object.values(users).filter(u=>u.alias.startsWith('V'))
  assert.equal(drivers.length,mode==='race'?20:2)
  assert.equal(new Set(drivers.map(d=>d.sub)).size,drivers.length)
  await env.guard()
  await ok(call(null,'/board'),401)
  await ok(call(drivers[0],'/allocation-preview'),403)
  const baseline=await rows(), initial=reconcile(baseline)
  assert.equal(initial.onHand,20)
  assert.equal(byPrefix(baseline,'TRIP').length,0,'This scenario needs a fresh seed')
  const north=byPrefix(baseline,'ORDER').find(o=>o.siteId==='NORTH')
  const river=byPrefix(baseline,'ORDER').find(o=>o.siteId==='RIVER')
  await blocked(env,()=>call(R,'/orders/'+north.id),[403,404])
  const {expectedVersion,winners,validUntil}=await ok(call(W,'/allocation-preview'))
  assert.deepEqual(winners,[north.id])
  const allocation=await ok(call(W,'/allocate',{expectedVersion,winners,validUntil}))
  const id=allocation.tripIds[north.id], path='/trips/'+id
  assert.equal(typeof id,'string')
  assert(/^[a-zA-Z0-9_-]+$/.test(id))
  const read=()=>ok(call(W,path))
  const before=await rows(), reserved=one(before,'TRIP#'+id)
  assert.equal(reconcile(before).reserved,20)
  const visible=await ok(call(drivers[0],'/board'))
  assert(!('wh' in visible)&&visible.trips.some(t=>t.id===id))
  for(const t of visible.trips)for(const k of ['contact','address','pickupAddress','driver','driverRef'])
    assert(!(k in t),'private field visible before claim')
  const intent={expectedVersion:reserved.version}
  const jobs=drivers.map(actor=>({actor,key:randomUUID()}))
  // All tokens and independent keys exist before any request is sent.
  const settled=await Promise.allSettled(jobs.map(j=>call(j.actor,path+'/claim',intent,j.key)))
  assert(settled.every(x=>x.status==='fulfilled'),'unresolved claims')
  const attempts=settled.map(x=>x.value), after=await rows()
  const race=verifyRace(before,after,attempts,id)
  const winner=attempts.find(a=>a.status===200)
  const driver=drivers.find(d=>d.sub===winner.sub), other=drivers.find(d=>d!==driver)
  assert((await ok(call(other,'/board'))).trips.every(t=>t.id!==id),'loser still sees claimed trip')
  const result={mode,race,roleChecks:true}
  if(mode==='race')return result
  const claimed=await read()
  if(mode==='hold'||mode==='expiry'){
    const deadline=Date.parse(mode==='hold'?claimed.expiresAt:north.receiveBy)
    const end=deadline+150000
    assert(Number.isFinite(deadline)&&end-Date.now()<19*60000,'Invalid timer')
    const target=mode==='hold'?'RESERVED':'VOID'
    while(Date.now()<=end){
      const state=await rows()
      const trip=one(state,'TRIP#'+id)
      if(trip.state===target){
        const server=await ok(call(W,'/me'))
        assert(Date.parse(server.serverTime)>=deadline,'Worker acted before deadline')
        const totals=reconcile(state)
        assert.equal(byPrefix(state,'SLOT').length,0)
        assert(trip.version>claimed.version,'No version advance at expiry')
        assert.equal(totals.reserved,mode==='hold'?20:0)
        if(mode==='expiry'){
          assert.equal(one(state,'ORDER#'+north.id).status,'EXPIRED')
          assert(!state.some(x=>x.SK==='ACTIVE#NORTH'))
        }else{
          await ok(call(other,path+'/claim',{expectedVersion:trip.version}))
          const newState=await rows()
          assert.equal(one(newState,'SLOT#'+other.sub).tripId,id)
          assert.deepEqual(reconcile(newState),totals)
        }
        return {...result,workerState:target,counts:totals}
      }
      await sleep(5000)
    }
    throw Error('Scheduled expiry not observed before test timeout')
  }
  assert(claimed.driverRef)
  const pickup=()=>call(W,path+'/pickup',{expectedVersion:claimed.version,label:id,driverRef:claimed.driverRef})
  if(mode==='pause'||mode==='cancel'){
    if(mode==='pause'){
      await ok(call(W,'/warehouse/pause',{expectedVersion:one(after,'WH').version,paused:true,reason}))
    }else{
      await ok(call(N,'/orders/'+north.id+'/cancel',{expectedVersion:one(after,'ORDER#'+north.id).version,
        expectedTripVersion:claimed.version,reason}))
    }
    await blocked(env,pickup,[409])
    const counts=reconcile(await rows())
    assert.equal(counts.reserved,mode==='pause'?20:0)
    assert.equal(counts.out,0)
    return {...result,pickupBlocked:true,counts}
  }
  await ok(pickup())
  const out={onHand:0,reserved:0,out:20,delivered:0,net:20}
  assert.deepEqual(reconcile(await rows()),out)
  const picked=await read()
  assert.equal(picked.state,'IN_TRANSIT')
  if(mode==='reverse'){
    await ok(call(N,path+'/receive',receipt(picked)))
    await blocked(env,()=>call(N,path+'/report',{...route(picked),reason}),[403,404,409])
    const counts=reconcile(await rows())
    assert.equal(counts.delivered,20)
    return {...result,lateReportBlocked:true,counts}
  }
  if(mode==='overdue'){
    const stop=Date.parse(north.receiveBy)+150000
    assert(stop-Date.now()<360000)
    while(Date.now()<stop&&(await read()).state!=='REVIEW')await sleep(5000)
    const overdue=await read()
    assert.equal(overdue.state,'REVIEW')
    await blocked(env,()=>call(W,path+'/resume',{...route(overdue),reason}),[409])
    await blocked(env,()=>call(N,path+'/receive',receipt(picked)),[409])
    assert.deepEqual(reconcile(await rows()),out)
    return {...result,cutoffEnforced:true,counts:out}
  }
  if(mode==='resume')await blocked(env,()=>call(N,path+'/receive',{...receipt(picked),countedQuantity:19}),[400,409])
  await ok(call(N,path+'/report',{...route(picked),reason}))
  const reviewed=await read()
  assert.equal(reviewed.state,'REVIEW')
  await blocked(env,()=>call(N,path+'/receive',receipt(picked)),[409])
  if(mode==='resume'){
    await ok(call(W,path+'/resume',{...route(reviewed),reason:'Synthetic count verified'}))
    const resumed=await read()
    assert.equal(resumed.routeRevision,picked.routeRevision+1)
    await blocked(env,()=>call(N,path+'/receive',receipt(resumed)),[409],'ACK_REQUIRED')
    await ok(call(driver,path+'/acknowledge',route(resumed)))
    await ok(call(N,path+'/receive',receipt(await read())))
    const counts=reconcile(await rows())
    assert.equal(counts.delivered,20)
    return {...result,ackRequired:true,counts}
  }
  const candidates=await ok(call(W,path+'/candidates'))
  if(mode==='return'){
    assert.deepEqual(candidates.orderIds,[])
    await ok(call(W,path+'/start-return',{...route(reviewed),reason}))
    const returning=await read()
    assert.equal(returning.state,'RETURNING')
    await blocked(env,()=>call(W,path+'/confirm-return',{...receipt(returning),countedQuantity:19}),[400,409])
    assert.deepEqual(reconcile(await rows()),out)
    result.replay=await replay(env,W,path+'/confirm-return',receipt(returning),'confirm-return',id)
  }else{
    assert.equal(candidates.orderIds[0],river.id)
    const redirect=q=>call(W,path+'/reroute',{...route(reviewed),reason,orderId:river.id,queueVersion:q})
    await ok(call(R,'/orders/'+river.id,{expectedVersion:river.version,quantity:20,urgency:'STANDARD',
      receiveBy:new Date(Date.parse(river.receiveBy)+60000).toISOString()},randomUUID(),'PATCH'))
    await blocked(env,()=>redirect(candidates.queueVersion),[409])
    const next=await ok(call(W,path+'/candidates'))
    assert.equal(next.orderIds[0],river.id)
    await ok(redirect(next.queueVersion))
    const revised=await read()
    assert.equal(revised.destinationId,'RIVER')
    assert.equal(revised.orderId,river.id)
    assert.equal(revised.routeRevision,picked.routeRevision+1)
    assert.equal(revised.ackRouteRevision,picked.routeRevision)
    assert.equal(revised.driverRef,claimed.driverRef)
    assert.deepEqual(reconcile(await rows()),out)
    assert((await ok(call(N,'/board'))).trips.every(t=>t.id!==id))
    await blocked(env,()=>call(N,path+'/receive',receipt(picked)),[403,404,409])
    await blocked(env,()=>call(R,path+'/receive',receipt(revised)),[409],'ACK_REQUIRED')
    await ok(call(driver,path+'/acknowledge',route(revised)))
    const ack=await read()
    assert.equal(ack.ackRouteRevision,ack.routeRevision)
    await blocked(env,()=>call(R,path+'/receive',{...receipt(ack),countedQuantity:19}),[400,409])
    result.replay=await replay(env,R,path+'/receive',receipt(ack),'receive',id)
    Object.assign(result,{rerouted:true,staleBlocked:true,earlyReceiptBlocked:true,acknowledged:true})
  }
  const final=await rows()
  assert.equal(one(final,'TRIP#'+id).state,mode==='return'?'RETURNED':'DELIVERED')
  assert.equal(byPrefix(final,'SLOT').length,0)
  assert.equal(byPrefix(final,'ACTIVE').length,0)
  result.counts=reconcile(final)
  assert.deepEqual(result.counts,{...out,out:0,onHand:mode==='return'?20:0,delivered:mode==='return'?0:20})
  return result
}
