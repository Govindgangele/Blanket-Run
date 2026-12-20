import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepare, blocked } from '../src/forms.ts'
import { nextDestination } from '../src/routes.ts'
import { commandQueue, wire } from '../src/commands.ts'

const json=path=>JSON.parse(readFileSync(new URL('../../'+path,import.meta.url)))
const scenes=json('fixtures/boards.json')
const spec=json('shared/openapi.json')
const now=Date.parse(scenes.acknowledged.serverTime)
const t=name=>scenes[name].trips[0]
const task=(op,name)=>({op,route:t(name)})
const shelter=name=>({...scenes[name],role:'SHELTER'})
const driver=name=>({...scenes[name],role:'VOLUNTEER',slotTripId:t(name).id})
const candidate=json('fixtures/previews.json').review
const reroute=nextDestination(t('review'),candidate,scenes.review)
const returning={...t('review'),version:5,routeRevision:2,state:'RETURNING',issue:undefined}
const checkIn={op:'confirm-return',route:returning}
const back={...scenes.review,trips:[returning],paused:true}
const count={label:'BR-101',countedQuantity:'20'}
const fields={reason:'Verified by phone',agreement:'on',intact:'on'}
const receive=task('receive','acknowledged')

function command(action,values) {
  const form=new FormData()
  for (const [key,value] of Object.entries(values)) form.set(key,value)
  const cmd=prepare(action,form,now)
  const schema=spec.paths['/trips/{tripId}/'+cmd.op].post.requestBody.content['application/json'].schema
  assert.deepEqual(Object.keys(cmd.body).sort(),[...schema.required].sort())
  assert.equal(cmd.body.expectedVersion,action.route.version)
  assert.equal(cmd.body.expectedRouteRevision,action.route.routeRevision)
  assert.equal(cmd.id,action.route.id)
  return cmd
}

test('only involved actors can report in transit, including at cutoff',()=>{
  const action=task('report','picked')
  for (const board of [scenes.picked,shelter('picked'),driver('picked')])
    assert.equal(blocked(action,board,Date.parse(action.route.receiveBy),'NORTH'),undefined)
  assert.ok(blocked(action,shelter('picked'),now,'RIVER'))
  assert.ok(blocked(action,{...driver('picked'),slotTripId:'other'},now))
  assert.ok(blocked(action,scenes.review,now))
  assert.throws(()=>command(action,{reason:' '}))
  assert.equal(command(action,fields).op,'report')
})
test('rerouting pins first candidate, destination, queue version and exact load',()=>{
  assert.equal(blocked(reroute,scenes.review,now),undefined)
  const cmd=command(reroute,fields)
  assert.equal(cmd.body.orderId,'R')
  assert.equal(cmd.body.queueVersion,candidate.queueVersion)
  assert.throws(()=>command(reroute,{reason:'No agreement'}))
  for (const orderIds of [[],['missing','R']])
    assert.equal(nextDestination(t('review'),{...candidate,orderIds},scenes.review),undefined)
  assert.ok(blocked({...reroute,queueVersion:0},scenes.review,now))
  for (const change of [{quantity:21},{siteId:'NORTH'},{version:42},{status:'ASSIGNED'},{receiveBy:scenes.review.serverTime}]) {
    const orders=scenes.review.orders.map(o=>o.id==='R'?{...o,...change}:o)
    assert.ok(blocked(reroute,{...scenes.review,orders},now))
  }
})
test('resume verifies intact count and agreement, return is available after cutoff',()=>{
  const resume=task('resume','review'), start=task('start-return','review')
  const late=Date.parse(resume.route.receiveBy)
  assert.ok(blocked(resume,scenes.review,late))
  assert.equal(blocked(start,scenes.review,late),undefined)
  assert.ok(blocked(start,driver('review'),now))
  assert.throws(()=>command(resume,{...fields,intact:''}))
  assert.throws(()=>command(resume,{...fields,agreement:''}))
  assert.throws(()=>command(resume,{...fields,reason:'a'.repeat(160)}))
  assert.match(command(resume,fields).body.reason,/20 intact.*agreed/)
  assert.equal(command(start,fields).op,'start-return')
})
test('only stopped current holder can accept the latest revision before cutoff',()=>{
  const ack=task('acknowledge','rerouted')
  assert.equal(blocked(ack,driver('rerouted'),now),undefined)
  assert.ok(blocked(ack,scenes.rerouted,now))
  assert.ok(blocked(ack,driver('acknowledged'),now))
  assert.ok(blocked(ack,driver('rerouted'),Date.parse(ack.route.receiveBy)))
  assert.ok(blocked(ack,{...driver('rerouted'),trips:[{...ack.route,routeRevision:3}]},now))
  assert.throws(()=>command(ack,{}))
  assert.deepEqual(command(ack,{stopped:'on'}).body,{expectedVersion:5,expectedRouteRevision:2})
})
test('receipt requires the current linked shelter, accepted revision and open window, even during pause',()=>{
  const board={...shelter('acknowledged'),paused:true}
  assert.equal(blocked(receive,board,now,'RIVER'),undefined)
  assert.ok(blocked(receive,board,now,'NORTH'))
  assert.ok(blocked(receive,{...board,orders:[]},now,'RIVER'))
  assert.ok(blocked(receive,board,Date.parse(receive.route.receiveBy),'RIVER'))
  assert.ok(blocked(task('receive','picked'),board,now,'NORTH'))
  assert.ok(blocked(task('receive','rerouted'),shelter('rerouted'),now,'RIVER'))
  assert.ok(blocked(receive,shelter('delivered'),now,'RIVER'))
  assert.ok(blocked(receive,driver('acknowledged'),now,'RIVER'))
  assert.ok(blocked(receive,shelter('review'),now,'RIVER'))
})
test('zero, short, excess and damaged counts prepare a report, never a receipt or stock credit',()=>{
  for (const action of [receive,checkIn]) {
    assert.equal(command(action,count).op,action.op)
    assert.equal(command(action,count).body.countedQuantity,20)
    for (const invalid of [{label:'br-101'},{label:''},{countedQuantity:''},{countedQuantity:'2.5'},{countedQuantity:'-1'}])
      assert.throws(()=>command(action,{...count,...invalid}))
    for (const diff of [{countedQuantity:'0'},{countedQuantity:'19'},{countedQuantity:'21'},{damaged:'on'}]) {
      const report=command(action,{...count,...diff})
      assert.equal(report.op,'report')
      assert.match(report.body.reason,/expected 20/)
      assert.equal(wire(report).path,'/trips/BR-101/report')
    }
  }
})
test('return stays outstanding with an incident, and only the warehouse can check it in',()=>{
  const late=Date.parse(returning.receiveBy)+100
  assert.equal(blocked(checkIn,back,late),undefined)
  for(const op of ['report','confirm-return']) {
    const a={op,route:returning}
    assert.ok(blocked(a,{...back,role:'VOLUNTEER',slotTripId:returning.id},late))
    assert.ok(blocked(a,{...back,trips:[{...returning,issue:'Damaged'}]},late))
  }
})
test('lost receipt replays the exact original request and displays the same event',async()=>{
  const map=new Map()
  const storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
  const cmd=command(receive,count)
  const receipt={op:'receive',resourceId:'BR-101',eventId:'receipt-A',version:7,serverTime:scenes.delivered.serverTime}
  const attempts=[]
  const run=(request,reply)=>commandQueue(storage,'shelter').run(request,async intent=>{
    attempts.push([intent.key,wire(intent.command)])
    if (!reply) throw new TypeError('reply dropped')
    return Response.json(reply)
  },new AbortController().signal,()=>now)
  assert.equal((await run(cmd)).kind,'unknown')
  assert.equal((await run(undefined,{...receipt,resourceId:'other'})).kind,'unknown')
  assert.equal((await run(undefined,receipt)).result.eventId,'receipt-A')
  assert.deepEqual(attempts[0],attempts[2])
  assert.equal(map.size,0)
})
