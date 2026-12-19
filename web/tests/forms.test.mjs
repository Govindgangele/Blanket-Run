import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepare, blocked, inputTime, canCancel, proposal } from '../src/forms.ts'
import { wire } from '../src/commands.ts'

const scenes=JSON.parse(readFileSync(new URL('../../fixtures/boards.json',import.meta.url)))
const spec=JSON.parse(readFileSync(new URL('../../shared/openapi.json',import.meta.url)))
const now=Date.parse(scenes.waiting.serverTime)
const preview=JSON.parse(readFileSync(new URL('../../fixtures/previews.json',import.meta.url))).waiting
const wh=scenes.reserved.wh
function form(fields) {
  const data=new FormData()
  for (const [name,value] of Object.entries(fields)) data.set(name,String(value))
  return data
}
function check(task,fields={}) {
  const cmd=prepare(task,form(fields),now)
  const {method,path}=wire(cmd)
  const template=cmd.id ? path.replace('/'+cmd.id,path.startsWith('/trips/')?'/{tripId}':'/{orderId}') : path
  const op=spec.paths[template][method.toLowerCase()]
  const schema=op.requestBody.content['application/json'].schema
  assert.equal(op.operationId,cmd.op)
  for(const field of schema.required) assert.ok(Object.hasOwn(cmd.body,field),field)
  for(const field of Object.keys(cmd.body)) assert.ok(Object.hasOwn(schema.properties,field),field)
  return cmd.body
}
test('stock uses permanent reference, signed counts and a reserved floor',()=>{
  const action={op:'stock',wh}
  const entry={kind:'INTAKE',delta:7,reference:'D-1',reason:' donation '}
  assert.deepEqual(check(action,entry),{...entry,reason:'donation',expectedVersion:wh.version})
  for (const bad of [{delta:-1},{delta:0},{delta:0.5},{delta:'1e3'},{reason:' '},{reference:'no spaces'},
    {kind:'CORRECTION',delta:-1},{kind:'CORRECTION',delta:0}])
    assert.throws(()=>prepare(action,form({...entry,...bad}),now))
  assert.equal(check({...action,wh:{...wh,onHand:22}},{...entry,kind:'CORRECTION',delta:-2}).delta,-2)
  assert.ok(blocked(action,scenes.picked,now))
})
test('pause toggles only the observed setting with a reason',()=>{
  for(const paused of [true,false]) {
    assert.deepEqual(check({op:'pause',wh:{...wh,paused}},{reason:' recount '}),
      {expectedVersion:wh.version,paused:!paused,reason:'recount'})
  }
})
const standard={quantity:1,urgency:'STANDARD',receiveBy:'2026-12-19T22:00'}
test('India receiving cutoff, exact integer limits and urgent reason',()=>{
  const create={op:'createOrder'}
  const valid=check(create,standard)
  assert.equal(valid.receiveBy,'2026-12-19T16:30:00.000Z')
  assert.equal(check(create,{...standard,quantity:500,urgency:'URGENT',reason:'Bedding shortage'}).quantity,500)
  assert.equal(check(create,{...standard,receiveBy:inputTime(valid.receiveBy)}).receiveBy,valid.receiveBy)
  for(const invalid of [{quantity:0},{quantity:501},{quantity:1.5},{urgency:'URGENT',reason:' '},
    {receiveBy:'2026-12-19T17:32'},{receiveBy:'2026-02-31T11:00'},{reason:'x'.repeat(161)}])
    assert.throws(()=>prepare(create,form({...standard,...invalid}),now))
  assert.ok(blocked(create,{...scenes.waiting,role:'SHELTER'},now))
})
test('full edits and cancellations pin both observed versions where applicable',()=>{
  const order=scenes.waiting.orders[0]
  const edit={op:'editOrder',order}
  assert.equal(check(edit,standard).expectedVersion,order.version)
  assert.equal(blocked(edit,{...scenes.waiting,role:'SHELTER'},now),undefined)
  assert.ok(blocked(edit,{...scenes.waiting,role:'SHELTER',orders:[{...order,version:9}]},now))
  assert.deepEqual(check({op:'cancelOrder',order},{reason:'covered'}),{expectedVersion:1,reason:'covered'})
  const assigned=scenes.reserved.orders.find(o=>o.status==='ASSIGNED')
  const cancel={op:'cancelOrder',order:assigned,tripVersion:1}
  assert.deepEqual(check(cancel,{reason:'covered'}),{expectedVersion:2,expectedTripVersion:1,reason:'covered'})
  assert.equal(blocked(cancel,{...scenes.reserved,role:'SHELTER'},now),undefined)
  assert.ok(blocked(cancel,{...scenes.claimed,role:'SHELTER'},now))
  assert.equal(canCancel(assigned,scenes.picked),false)
  assert.equal(canCancel(assigned,{...scenes.reserved,trips:[]}),false)
})
test('server examples are preserved in order with no client quantities or extra fields',()=>{
  for (const [onHand,winners] of [[20,['N']],[40,['N','R']],[10,[]],[100,['C','B']]]) {
    const orders=onHand===100 ? ['A','B','C'].map((id,i)=>({...scenes.waiting.orders[0],id,
      quantity:[50,40,60][i],urgency:i===2?'URGENT':'STANDARD'})) : scenes.waiting.orders
    const board={...scenes.waiting,orders,wh:{...scenes.waiting.wh,onHand,waitingIds:orders.map(o=>o.id)}}
    const task=proposal({...preview,winners},board,now)
    if (winners.length) {
      assert.equal(blocked(task,board,now),undefined)
      assert.deepEqual(check(task),{winners,expectedVersion:1,validUntil:preview.validUntil})
    } else {
      assert.ok(blocked(task,board,now))
      assert.throws(()=>prepare(task,form({}),now))
    }
  }
})
test('approval fails closed for changed versions, pause, missing winner and first cutoff',()=>{
  const b=scenes.waiting
  const task=proposal(preview,b,now)
  assert.ok(blocked(task,b,now+30000))
  assert.ok(blocked(task,{...b,wh:{...b.wh,version:2}},now))
  assert.ok(blocked(task,{...b,paused:true},now))
  assert.ok(blocked(task,{...b,orders:b.orders.slice(0,1)},now))
  const early={...b,orders:b.orders.map(o=>o.id==='R'?{...o,receiveBy:new Date(now+2000).toISOString()}:o)}
  assert.ok(blocked(proposal(preview,early,now),early,now+2000))
})
test('claim capacity is required locally and omitted from the body, only a holder can unclaim',()=>{
  const action={op:'claim',trip:scenes.reserved.trips[0]}
  const volunteer={...scenes.reserved,role:'VOLUNTEER'}
  assert.equal(blocked(action,volunteer,now),undefined)
  assert.throws(()=>prepare(action,form({}),now))
  assert.deepEqual(check(action,{capacity:'on'}),{expectedVersion:1})
  assert.ok(blocked(action,{...volunteer,slotTripId:'other'},now))
  assert.ok(blocked(action,{...volunteer,paused:true},now))
  const held={op:'unclaim',trip:scenes.claimed.trips[0]}
  const mine={...scenes.claimed,role:'VOLUNTEER',slotTripId:held.trip.id}
  assert.equal(blocked(held,mine,now),undefined)
  assert.ok(blocked(held,{...mine,slotTripId:'elsewhere'},now))
  assert.deepEqual(check(held),{expectedVersion:2})
  assert.ok(blocked(held,scenes.picked,now))
})
test('exact label and driver, open time, current version and running warehouse protect pickup',()=>{
  const action={op:'pickup',trip:scenes.claimed.trips[0]}
  const fields={label:action.trip.id,driverRef:action.trip.driverRef}
  assert.deepEqual(check(action,fields),{...fields,expectedVersion:2})
  for(const bad of [{label:' '+fields.label},{driverRef:'V02'},{label:'br-101'}])
    assert.throws(()=>prepare(action,form({...fields,...bad}),now))
  assert.equal(blocked(action,scenes.claimed,now),undefined)
  assert.ok(blocked(action,scenes.claimed,Date.parse(action.trip.expiresAt)))
  assert.ok(blocked(action,scenes.picked,now))
  assert.ok(blocked(action,{...scenes.claimed,paused:true},now))
  const release={...action,op:'release'}
  assert.equal(blocked(release,{...scenes.claimed,paused:true},now),undefined)
  assert.throws(()=>prepare(release,form({reason:' '}),now))
  assert.deepEqual(check(release,{reason:'shortage'}),{expectedVersion:2,reason:'shortage'})
  assert.ok(blocked(release,scenes.picked,now))
})
