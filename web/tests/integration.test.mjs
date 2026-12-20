import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apiOrigin, checkBuildSettings, configuration } from '../src/config.ts'
import { AccessLost, createApi, InvalidResponse } from '../src/api.ts'
import { sessionReader } from '../src/session.ts'
import { membership, scopedBoard, validEvents, validPreview, utcTime } from '../src/projections.ts'
import { commandQueue, deliver, WriteHeld } from '../src/commands.ts'

const scenes=JSON.parse(readFileSync(new URL('../../fixtures/boards.json',import.meta.url)))
const env={VITE_API_URL:'https://dispatch.invalid/',VITE_USER_POOL_ID:'ap-south-1_Example',VITE_CLIENT_ID:'example123'}
const signal=new AbortController().signal
const source={origin:env.VITE_API_URL,subject:'one',token:async()=>'sample'}
const session=(sub='one',value='access')=>({userSub:sub,tokens:{accessToken:value,idToken:'unused'}})
const me={role:'WAREHOUSE',actorRef:'W',serverTime:scenes.picked.serverTime}

test('live settings reject missing values, paths, user info, local hosts and malformed IDs',()=>{
  assert.equal(configuration(env).origin,'https://dispatch.invalid')
  for(const key of Object.keys(env)) assert.throws(()=>configuration({...env,[key]:''}))
  for(const host of ['localhost:4100','127.0.0.1','[::1]','user@x.invalid','x.invalid/./','x.invalid#',
    'x.invalid?','x.invalid/api/..','x.invalid\\api','x.invalid/api','x.invalid:70000','x.invalid /'])
    assert.throws(()=>apiOrigin('https://'+host),host)
  assert.throws(()=>configuration({...env,VITE_USER_POOL_ID:'pool'}))
  assert.throws(()=>configuration({...env,VITE_CLIENT_ID:'example 1'}))
})

test('only offline CI may omit all settings and no artifact may target a reserved sample host',()=>{
  assert.doesNotThrow(()=>checkBuildSettings({},false))
  assert.throws(()=>checkBuildSettings({},true),/Supply VITE_API_URL/)
  for(const live of [false,true]){
    assert.throws(()=>checkBuildSettings({VITE_CLIENT_ID:'partial'},live),/Supply VITE_API_URL/)
    for (const host of ['dispatch.invalid','example.com','api.example.org.','api.test','api.example'])
      assert.throws(()=>checkBuildSettings({...env,VITE_API_URL:'https://'+host},live),/reserved example/)
  }
})

test('parallel reads share a lookup, a later request uses refreshed access, logout waits for renewal',async()=>{
  let finish,calls=0
  const reader=sessionReader(async()=>++calls===1?new Promise(resolve=>finish=resolve):session('one','new'))
  const a=reader.token('one'),b=reader.token('one')
  const drained=reader.drain()
  assert.equal(calls,1)
  finish(session())
  await drained
  assert.deepEqual(await Promise.all([a,b]),['access','access'])
  assert.equal(await reader.token('one'),'new')
  assert.equal(calls,2)
})

test('missing, changed and revoked sessions deny access before an API request',async t=>{
  const network=t.mock.method(globalThis,'fetch',async()=>Response.json({}))
  for(const load of [async()=>({}),async()=>session('other'),async()=>({userSub:'one',tokens:{idToken:'unused'}}),
    async()=>{throw Object.assign(Error('private'),{name:'TokenRevokedException'})}]) {
    const reader=sessionReader(load)
    let denied=0
    await assert.rejects(reader.token('one'),AccessLost)
    const api=createApi({...source,token:()=>reader.token('one')},()=>denied++)
    await assert.rejects(api.me(signal),/Sign in/)
    assert.equal(denied,1)
  }
  assert.equal(network.mock.callCount(),0)
})

test('network renewal errors do not leak SDK details or cause involuntary sign out',async t=>{
  let fails=true
  const reader=sessionReader(async()=>{if(fails) throw Error('sensitive diagnostic');return session()})
  const api=createApi({...source,token:()=>reader.token('one')},()=>assert.fail())
  const network=t.mock.method(globalThis,'fetch',async()=>Response.json(me))
  await assert.rejects(api.me(signal),{message:'Check the connection and try again.'})
  fails=false
  assert.deepEqual(await api.me(signal),me)
  assert.equal(network.mock.callCount(),1)
  const options=network.mock.calls[0].arguments[1]
  assert.equal(options.headers.get('Authorization'),'Bearer access')
  assert.equal(options.redirect,'error')
  assert.equal(options.credentials,'omit')
})

test('a request cancelled while the session renews never reaches the API',async t=>{
  const controller=new AbortController()
  const network=t.mock.method(globalThis,'fetch',async()=>Response.json(me))
  const api=createApi({...source,token:async()=>{controller.abort();return 'sample'}},()=>assert.fail())
  await assert.rejects(api.me(controller.signal),{name:'AbortError'})
  assert.equal(network.mock.callCount(),0)
})

test('a stale handoff during token renewal is held before the network call',async t=>{
  let fresh=true
  const network=t.mock.method(globalThis,'fetch',async()=>Response.json({}))
  const api=createApi({...source,token:async()=>{fresh=false;return 'sample'}},()=>assert.fail())
  const records=new Map()
  const queue=commandQueue({getItem:k=>records.get(k),setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)},'one')
  const send=(intent,s)=>api.send(intent,s,()=>fresh)
  assert.equal((await queue.run(claim,send,signal,now)).kind,'held')
  assert.equal(queue.pending(),undefined)
  assert.equal(network.mock.callCount(),0)
  await queue.run(claim,async()=>{throw Error('lost reply')},signal,now)
  const prior=queue.pending()
  assert.equal((await queue.run(undefined,send,signal,now)).kind,'unknown')
  assert.deepEqual(queue.pending(),prior)
  assert.equal(network.mock.callCount(),0)
})

test('stopping an automatic retry cannot resolve an earlier 503',async()=>{
  let calls=0
  const out=await deliver({command:claim,created:0,key:'one'},async()=>{
    if (++calls===1) return Response.json({retryable:true},{status:503})
    throw new WriteHeld()
  },signal,now,async()=>{})
  assert.equal(calls,2)
  assert.equal(out.kind,'unknown')
})

test('every warehouse fixture passes while corrupt records and ledger mismatches fail closed',()=>{
  for(const [name,board] of Object.entries(scenes)) assert.ok(scopedBoard(board,me),name)
  const b=scenes.picked
  for(const change of [{trips:[null]},{orders:[...b.orders,b.orders[0]]},{trips:[{...b.trips[0],receiveBy:'?'}]},
    {wh:{...b.wh,net:0}},{wh:{...b.wh,reserved:1}},{wh:undefined},{paused:'false'}])
    assert.ok(!scopedBoard({...b,...change},me))
})

test('dates must be UTC instants, including valid submillisecond deadlines',()=>{
  for(const invalid of ['2026-02-29T10:30:00Z','2026-12-19T10:30:00','2026-12-19','0','2026-12-19T24:00:00Z'])
    assert.equal(utcTime(invalid),false,invalid)
  assert.ok(utcTime('2028-02-29T10:30:00.000456Z'))
  assert.ok(!membership({...me,actorRef:'../other'}))
})

test('invalid labels, quantities, revisions and contradictory previews block approval',()=>{
  const b=scenes.picked
  for(const change of [{id:'..'},{orderId:'invalid/id'},{quantity:501},{routeRevision:0},{ackRouteRevision:20}])
    assert.ok(!scopedBoard({...b,trips:[{...b.trips[0],...change}]},me))
  const preview={expectedVersion:1,validUntil:me.serverTime,winners:['N'],remainingAvailable:0,skipped:[]}
  assert.ok(validPreview(preview))
  assert.ok(!validPreview({...preview,skipped:[{orderId:'N',reason:'Waiting'}]}))
  assert.ok(!validPreview({...preview,winners:['N','N']}))
})

test('shelter site and volunteer slot boundaries are rechecked on every board',()=>{
  const {wh,...data}=scenes.picked
  const north={...me,role:'SHELTER',siteId:'NORTH'}
  const own={...data,role:'SHELTER',orders:data.orders.filter(o=>o.siteId==='NORTH')}
  assert.ok(membership(north))
  assert.ok(!membership({...north,siteId:undefined}))
  assert.ok(scopedBoard(own,north))
  assert.ok(!scopedBoard({...own,orders:data.orders},north))
  assert.ok(!scopedBoard(own,{...north,siteId:'RIVER'}))
  const driver={...me,role:'VOLUNTEER',actorRef:'V01'}
  const b={...data,role:'VOLUNTEER',orders:[],slotTripId:data.trips[0].id}
  assert.ok(scopedBoard(b,driver))
  assert.ok(!scopedBoard({...b,wh},driver))
  assert.ok(!scopedBoard(b,{...driver,actorRef:'V02'}))
  assert.ok(!scopedBoard({...b,slotTripId:undefined},driver))
  assert.ok(!scopedBoard({...b,slotTripId:undefined,trips:[{...scenes.reserved.trips[0],address:'private'}]},driver))
})

test('malformed detail, preview, candidate, history and HTML responses become retryable read errors',async t=>{
  const api=createApi(source,()=>assert.fail())
  const network=t.mock.method(globalThis,'fetch',async()=>Response.json({}))
  for(const get of [()=>api.preview(signal),()=>api.order('N',signal),()=>api.trip('t',signal),
    ()=>api.events('t',signal),()=>api.candidates('t',signal)]) await assert.rejects(get(),InvalidResponse)
  network.mock.mockImplementationOnce(async()=>new Response('<html>'))
  await assert.rejects(api.board(signal),InvalidResponse)
  const items=[{tripId:'t',eventId:'e',role:'VOLUNTEER',op:'claim',at:me.serverTime,routeRevision:1,quantity:20}]
  assert.ok(validEvents({items,nextCursor:'page'},'t'))
  assert.ok(!validEvents({items},'other'))
  assert.ok(!validEvents({items,nextCursor:'page'},'t','page'))
})

const claim={op:'claim',id:'BR-101',body:{expectedVersion:1}}
const now=()=>1000
test('an unchanged version or invalid receipt does not resolve a write',async()=>{
  const valid={op:claim.op,resourceId:claim.id,eventId:'event-1',serverTime:me.serverTime,version:2}
  for(const patch of [{version:1},{version:0},{serverTime:'2026-12-19'},{eventId:' '},{expiresAt:'yesterday'}]){
    const outcome=await deliver({command:claim,created:0,key:'one'},async()=>Response.json({...valid,...patch}),signal,now)
    assert.equal(outcome.kind,'unknown')
  }
})

test('wrong resource, duplicate allocated trip or non-API rejection retains the original intent',async()=>{
  const receipt={op:'claim',resourceId:'other',eventId:'e',version:2,serverTime:me.serverTime}
  const allocate={op:'allocate',body:{winners:['N','R'],validUntil:me.serverTime,expectedVersion:1}}
  for(const [command,reply] of [[claim,Response.json(receipt)],[claim,new Response('gateway',{status:400})],
    [allocate,Response.json({...receipt,op:'allocate',resourceId:'WH',tripIds:{N:'a',R:'a'}})]]) {
    const out=await deliver({command,created:0,key:'original'},async()=>reply,signal,now)
    assert.equal(out.kind,'unknown')
  }
})

test('an investigation survives reload and a corrupt record cannot dispatch',async()=>{
  const records=new Map()
  const store={getItem:k=>records.get(k),setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)}
  const queue=()=>commandQueue(store,'scope')
  await queue().run(claim,async()=>Response.json({code:'KEY_REUSED'},{status:409}),signal,now)
  assert.equal(queue().pending().blocked,true)
  const outcome=await queue().run(undefined,async()=>assert.fail(),signal,now)
  assert.equal(outcome.kind,'investigate')
  store.setItem('blanket-run:pending:scope',JSON.stringify({command:{...claim,body:null},key:'bad',created:2}))
  assert.throws(()=>queue().pending(),/Invalid saved/)
})
