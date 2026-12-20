// Executes real Member B code only, after integration. No fallback implementation.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=new URL('../../domain/index.ts',import.meta.url)
assert(!readFileSync(source,'utf8').includes('BOUNDARY_STUB'),'Merge the real domain first.')
const {preview}=await import(source)
const now='2026-12-20T12:00:00.000Z', receiveBy='2026-12-20T16:30:00.000Z'
function order(id,quantity,urgent=false,queuedAt='2026-12-20T11:00:00.000Z'){
  return {id,siteId:id,quantity,urgency:urgent?'URGENT':'STANDARD',queuedAt,receiveBy,status:'WAITING',
    version:1,...(urgent?{reason:'Exposure'}:{})}
}
function pick(n,list){
  return preview({wh:{version:1,paused:false,onHand:n,reserved:0,out:0,delivered:0,net:n,waitingIds:list.map(o=>o.id)},
    orders:Object.fromEntries(list.map(o=>[o.id,o])),active:Object.fromEntries(list.map(o=>[o.siteId,{orderId:o.id,version:1}])),
    trips:{},slots:{}},now).winners
}
const r=order('R',20),n=order('N',20,true)
for(const [qty,winners] of [[10,[]],[20,['N']],[40,['N','R']]])assert.deepEqual(pick(qty,[r,n]),winners)
assert.deepEqual(pick(20,[order('N',20,false,'2026-12-20T11:01:00.000Z'),r]),['R'])
assert.deepEqual(pick(20,[r,order('N',20)]),['N'])
const a=order('A',50),b=order('B',40),c=order('C',60,true)
for(const list of [[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]])assert.deepEqual(pick(100,list),['C','B'])
console.log('Real domain preview passed the T03 and T04 ranking cases. No AWS writes.')
