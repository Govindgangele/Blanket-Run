import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canNavigate, findTrips, volunteer, expired, guidance, linkedTrip, remaining } from '../src/model.ts'
import { createApi, apiOrigin } from '../src/api.ts'

const scenes = JSON.parse(readFileSync(new URL('../../fixtures/boards.json',import.meta.url)))
const trip = name => scenes[name].trips[0]
const driver = t => ({role:'VOLUNTEER',slotTripId:t.id,trips:[t]})
const now = Date.parse(scenes.review.serverTime)

test('distinct incoming, outbound, exception, closed and void filters',()=>{
  const rows = [trip('picked'),{...trip('review'),id:'problem'}, {...trip('picked'),id:'back',state:'RETURNING'},
    {...trip('delivered'),id:'done'}, {...trip('picked'),id:'restocked',state:'RETURNED'},
    {...trip('picked'),id:'canceled',state:'VOID'}]
  const ids = (f,q='')=>findTrips(rows,f,q,now).map(t=>t.id)
  assert.deepEqual(ids('Active'),['problem','BR-101','back'])
  assert.deepEqual(ids('Incoming'),['back'])
  assert.deepEqual(ids('Outgoing'),['problem','BR-101'])
  assert.deepEqual(ids('Completed'),['done','restocked'])
  assert.deepEqual(ids('Void'),['canceled'])
  assert.deepEqual(ids('Needs attention',' north '),['problem'])
  assert.deepEqual(ids('All','br-10'),['BR-101'])
  assert.deepEqual(ids('All','missing'),[])
  assert.deepEqual(findTrips([], 'Active','',now),[])
})
test('hold expires exactly at earlier server cutoff and fails closed if expiry is absent',()=>{
  const t = trip('claimed')
  const end = Date.parse(t.expiresAt)
  assert.equal(remaining(end-(end-1)),'0:01')
  assert.ok(canNavigate(driver(t),t,end-1,true))
  assert.ok(!canNavigate(driver(t),t,end,true))
  assert.ok(expired({...t,receiveBy:scenes.review.serverTime},now))
  assert.ok(expired({...t,expiresAt:undefined},now))
  assert.match(guidance(t,end,false),/expired/)
})
test('directions require the current, fresh, acknowledged holder',()=>{
  for (const name of ['review','rerouted','reserved','delivered']) {
    const t = trip(name)
    assert.ok(!canNavigate(driver(t),t,now,true))
  }
  const t = trip('acknowledged')
  assert.ok(canNavigate(driver(t),t,now,true))
  assert.ok(!canNavigate(driver(t),t,now,false))
  assert.ok(!canNavigate({...driver(t),slotTripId:'other'},t,now,true))
  assert.ok(!canNavigate({...driver(t),role:'SHELTER'},t,now,true))
  assert.ok(!canNavigate(driver(t),t,Date.parse(t.receiveBy),true))
  assert.match(guidance(trip('rerouted'),now,false),/Stop safely/)
})
test('slot, pause and late reservations suppress further offers',()=>{
  const t = trip('claimed')
  const offer = {...trip('reserved'),id:'second'}
  const b = {...driver(t),trips:[t,offer]}
  assert.equal(volunteer(b,now).active,t)
  assert.deepEqual(volunteer(b,now).eligible,[])
  assert.deepEqual(volunteer({...b,slotTripId:'missing'},now).eligible,[])
  const free = {...b,slotTripId:undefined}
  assert.deepEqual(volunteer(free,now).eligible,[offer])
  assert.deepEqual(volunteer({...free,paused:true},now).eligible,[])
  assert.deepEqual(volunteer(free,Date.parse(offer.receiveBy)).eligible,[])
})
test('previous shelter cannot follow a redirected trip even with a retained id',()=>{
  const {orders,trips} = scenes.rerouted
  const old = orders.find(o=>o.siteId==='NORTH')
  assert.equal(linkedTrip(old,trips),undefined)
  assert.equal(linkedTrip({...old,status:'ASSIGNED'},trips),undefined)
  assert.equal(linkedTrip(orders.find(o=>o.siteId==='RIVER'),trips),trips[0])
})
test('API origin rejects paths and insecure schemes',()=>{
  assert.equal(apiOrigin('https://example.test/'),'https://example.test')
  for (const bad of ['https://example.test/api','https://example.test/?as=W','http://example.test']) {
    assert.throws(()=>apiOrigin(bad))
  }
})
const signal = new AbortController().signal
test('fake transport sends bearer only to configured live origin and escapes cursors',async t=>{
  const fetch = t.mock.method(globalThis,'fetch',async ()=>Response.json({items:[]}))
  const api = createApi({origin:'https://example.test/',token:async()=>'dummy'},()=>{})
  await api.events('id/1',signal,'a+b=')
  const [url,options] = fetch.mock.calls[0].arguments
  assert.equal(url,'https://example.test/api/trips/id%2F1/events?cursor=a%2Bb%3D')
  assert.equal(options.headers.get('Authorization'),'Bearer dummy')
  assert.equal(options.cache,'no-store')
  await createApi({fixtureUrl:path=>'http://localhost'+path},()=>{}).board(signal)
  assert.equal(fetch.mock.calls[1].arguments[1].headers.has('Authorization'),false)
})
test('dropped read and non-JSON failure allow retry, denied session clears access',async t=>{
  let denied = 0
  const steps = [()=>{throw new TypeError('network')},()=>new Response('',{status:503}),
    ()=>Response.json(scenes.review),()=>new Response('',{status:403}),()=>new Response('',{status:401})]
  t.mock.method(globalThis,'fetch',async()=>steps.shift()())
  const api = createApi({origin:'https://example.test',token:async()=>'dummy'},()=>denied++)
  await assert.rejects(api.board(signal),/connection/)
  await assert.rejects(api.board(signal),/503/)
  assert.equal((await api.board(signal)).wh.out,20)
  assert.equal(denied,0)
  await assert.rejects(api.board(signal),/Sign in/)
  await assert.rejects(api.board(signal),/Sign in/)
  assert.equal(denied,2)
})
