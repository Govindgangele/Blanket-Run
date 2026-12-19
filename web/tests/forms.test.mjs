import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepare, blocked, inputTime, canCancel } from '../src/forms.ts'
import { wire } from '../src/commands.ts'

const scenes=JSON.parse(readFileSync(new URL('../../fixtures/boards.json',import.meta.url)))
const spec=JSON.parse(readFileSync(new URL('../../shared/openapi.json',import.meta.url)))
const now=Date.parse(scenes.waiting.serverTime)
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
