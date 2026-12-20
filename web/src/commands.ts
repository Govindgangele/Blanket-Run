import type { Order, Preview, Result } from '../../shared/contract'
import { recordId, utcTime } from './projections.ts'

type Version = { expectedVersion: number }
type Reason = { reason: string }
type Route = Version & { expectedRouteRevision:number }
export type RouteMutation =
  | { op:'report'|'resume'|'start-return'; id:string; body:Route & Reason }
  | { op:'reroute'; id:string; body:Route & Reason & { orderId:string; queueVersion:number } }
  | { op:'acknowledge'; id:string; body:Route }
  | { op:'receive'|'confirm-return'; id:string; body:Route & { label:string; countedQuantity:number } }
export type OrderFields = Pick<Order,'quantity'|'receiveBy'|'urgency'|'reason'>
export type Mutation =
  | RouteMutation
  | { op:'stock'; body:Version & Reason & { kind:'INTAKE'|'CORRECTION'; delta:number; reference:string } }
  | { op:'pause'; body:Version & Reason & { paused:boolean } }
  | { op:'allocate'; body:Pick<Preview,'expectedVersion'|'validUntil'|'winners'> }
  | { op:'createOrder'; body:OrderFields }
  | { op:'editOrder'; id:string; body:Version & OrderFields }
  | { op:'cancelOrder'; id:string; body:Version & Reason & { expectedTripVersion?:number } }
  | { op:'claim'|'unclaim'; id:string; body:Version }
  | { op:'pickup'; id:string; body:Version & { label:string; driverRef:string } }
  | { op:'release'; id:string; body:Version & Reason }

export type Intent = Readonly<{ command:Mutation; key:string; created:number; blocked?:boolean }>
// Only the transport can prove a guard stopped this attempt before fetch.
export class WriteHeld extends Error {}
export type Outcome =
  | { kind:'confirmed'; result:Result; command:Mutation }
  | { kind:'held'|'rejected'|'unknown'|'investigate'; message:string }

export const names = {
  stock:'Stock entry', pause:'Dispatch settings', allocate:'Allocation',
  createOrder:'New request', editOrder:'Request update', cancelOrder:'Cancellation',
  claim:'Trip claim', unclaim:'Claim withdrawal', pickup:'Pickup', release:'Reservation release',
  report:'Incident report', resume:'Delivery resumption', reroute:'Reroute',
  acknowledge:'Route acknowledgment', receive:'Delivery', 'start-return':'Return to warehouse',
  'confirm-return':'Warehouse return',
}

export function wire(command:Mutation) {
  const id = 'id' in command ? command.id : ''
  if ('id' in command && !recordId(id)) throw new Error('Invalid record ID')
  let path: string
  switch (command.op) {
    case 'stock': path='/stock'; break
    case 'pause': path='/warehouse/pause'; break
    case 'allocate': path='/allocate'; break
    case 'createOrder': path='/orders'; break
    case 'editOrder': path='/orders/'+id; break
    case 'cancelOrder': path='/orders/'+id+'/cancel'; break
    case 'claim': case 'unclaim': case 'pickup': case 'release':
    case 'report': case 'resume': case 'reroute': case 'acknowledge':
    case 'receive': case 'start-return': case 'confirm-return':
      path='/trips/'+id+'/'+command.op; break
    default: throw new Error('Invalid action')
  }
  return { path, method: command.op==='editOrder'?'PATCH':'POST', body:JSON.stringify(command.body) }
}

const messages: Record<string,string> = {
  TAKEN:'Already claimed. Check your own trip or choose another available load.',
  EXPIRED:'The window has closed. Stop the handoff and check the updated trip.',
  QUEUE_CHANGED:'Requests or stock changed. Review a new allocation before confirming.',
  QUEUE_FULL:'The waiting queue is full. Contact dispatch before trying again.',
  ACTIVE_ORDER:'This shelter already has an open request. Check the refreshed board.',
  WRONG_STATE:'The record changed. Check the latest status before trying again.',
  PAUSED:'Dispatch is paused. Wait for the warehouse to reopen.',
  KEY_REUSED:'The request key conflicts with another action. Ask dispatch to check the record.',
  REPLAY_EXPIRED:'The recovery window ended. Verify the ledger with dispatch before continuing.',
  ROUTE_CHANGED:'Route changed. Stop safely and review the new destination.',
  ACK_REQUIRED:'Wait for the driver to acknowledge this route.',
  COUNT_MISMATCH:'Do not hand over the load. Report the count discrepancy.',
  LABEL_MISMATCH:'The label did not match. Check the physical label again.',
  INVALID_INTAKE:'Enter a positive intake and a unique reference.',
  DUPLICATE_REFERENCE:'This stock reference was used. Check the ledger before making another entry.',
  INVALID_DEADLINE:'Choose a receiving time in the future.',
  INSUFFICIENT_STOCK:'The new count would consume reserved blankets. Check the ledger and pause dispatch if needed.',
  INVALID_REASON:'Enter a short, nonblank reason within 160 characters.',
  INVALID_FIELDS:'Check the quantity, reference, receiving cutoff and any required reason.',
}
const unknown:Outcome = { kind:'unknown', message:'Outcome unknown. Keep this tab open. Check the original request before starting another action.' }
const lifetime = 7*24*60*60*1000
export function tooOld(intent:Intent,now:number) {
  return !Number.isFinite(intent.created) || now-intent.created>=lifetime
}
type Sender = (intent:Intent,signal:AbortSignal)=>Promise<Response>

function validReceipt(data:Partial<Result>|null,command:Mutation) {
  return data?.op===command.op && recordId(data.eventId) && recordId(data.resourceId) &&
    typeof data.version==='number' && Number.isSafeInteger(data.version) && data.version>=0 &&
    (!('expectedVersion' in command.body) || data.version>command.body.expectedVersion) &&
    utcTime(data.serverTime) && (data.expiresAt===undefined || utcTime(data.expiresAt)) &&
    ('id' in command ? data.resourceId===command.id : command.op==='createOrder' || data.resourceId==='WH') &&
    (command.op!=='allocate' ? data.tripIds===undefined :
      !!data.tripIds && typeof data.tripIds==='object' && !Array.isArray(data.tripIds) &&
      Object.keys(data.tripIds).length===command.body.winners.length &&
      new Set(Object.values(data.tripIds)).size===command.body.winners.length &&
      command.body.winners.every(id=>recordId(data.tripIds?.[id])))
}

// Ambiguous responses keep the exact request alive. A fresh token may be used on each retry.
export async function deliver(intent:Intent,send:Sender,signal:AbortSignal,
  now:()=>number, wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))):Promise<Outcome> {
  for (let attempt=0;attempt<=2;attempt++) {
    if (signal.aborted) return unknown
    if (intent.blocked) return {kind:'investigate',message:'Replay blocked. Check this request with dispatch.'}
    if (tooOld(intent,now())) return {kind:'investigate',message:messages.REPLAY_EXPIRED}
    let response:Response
    try { response=await send(intent,signal) }
    catch (error) {
      if (error instanceof WriteHeld && attempt===0)
        return {kind:'held',message:'Action stopped before sending. Review the refreshed board and try again.'}
      return unknown
    }
    const data=await response.json().catch(()=>null)
    if (response.ok) {
      const status=intent.command.op==='createOrder'?201:200
      return response.status===status && validReceipt(data,intent.command) ?
        {kind:'confirmed',result:data,command:intent.command} : unknown
    }
    const code=String(data?.code ?? '')
    if (code==='KEY_REUSED' || code==='REPLAY_EXPIRED') return {kind:'investigate',message:messages[code]}
    if (response.status===429 || (response.status>=500 && data?.retryable!==false)) {
      if (attempt===2) return unknown
      await wait(400*2**attempt + Math.floor(Math.random()*150))
      continue
    }
    if (![400,404,409,422].includes(response.status) || typeof data?.code!=='string' || !code) return unknown
    const fallback = response.status===404 ? 'This record is no longer available. Check your current work.' :
      response.status===400 ? 'Check the fields, reference and receiving deadline before resubmitting.' :
      'The request was rejected. Review the refreshed board before trying again.'
    return {kind:'rejected',message:Object.hasOwn(messages,code)?messages[code]:fallback}
  }
  return unknown
}

type Store = Pick<Storage,'getItem'|'setItem'|'removeItem'>
// One outstanding intent per signed-in identity in this tab. Save before the first network call.
export function commandQueue(storage:Store,scope:string,uuid:()=>string=()=>crypto.randomUUID()) {
  const key='blanket-run:pending:'+scope
  let sending=false
  function pending():Intent|undefined {
    const record=storage.getItem(key)
    if (!record) return
    const intent:Intent=JSON.parse(record)
    wire(intent.command)
    const {body,op}=intent.command
    if (typeof intent.key!=='string' || !intent.key || !Number.isFinite(new Date(intent.created).getTime()) ||
        !Number.isSafeInteger(intent.created) || !body || typeof body!=='object' || Array.isArray(body) ||
        Object.values(body).some(v=>!['number','string','boolean'].includes(typeof v) &&
          !(Array.isArray(v) && v.every(id=>typeof id==='string'))) ||
        (op==='allocate' && !Array.isArray(intent.command.body.winners))) throw new Error('Invalid saved request')
    return intent
  }
  function clear(intent:Intent) {
    if (pending()?.key===intent.key) storage.removeItem(key)
  }
  async function run(command:Mutation|undefined,send:Sender,signal:AbortSignal,now:()=>number) {
    if (sending) throw new Error('Already sending')
    const prior=pending()
    if (command && prior) throw new Error('Resolve the previous action first')
    const intent=prior ?? (command && {command:structuredClone(command),created:now(),key:uuid()})
    if (!intent) throw new Error('No action to check')
    if (!prior) storage.setItem(key,JSON.stringify(intent))
    sending=true
    try {
      const outcome=await deliver(intent,send,signal,now)
      // Stopping a retry tells us nothing about the first attempt.
      if (outcome.kind==='held' && prior) return unknown
      if (outcome.kind==='confirmed' || outcome.kind==='rejected' || outcome.kind==='held') clear(intent)
      else if (outcome.kind==='investigate') storage.setItem(key,JSON.stringify({...intent,blocked:true}))
      return outcome
    } finally { sending=false }
  }
  return {run,pending,clear}
}
