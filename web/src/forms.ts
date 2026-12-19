import type { Board, Order, Warehouse } from '../../shared/contract'
import type { Mutation, OrderFields } from './commands.ts'
import { linkedTrip } from './model.ts'

export type Task =
  | {op:'stock'|'pause'; wh:Warehouse}
  | {op:'createOrder'}
  | {op:'editOrder'|'cancelOrder'; order:Order; tripVersion?:number}

export function title(task:Task) {
  switch (task.op) {
    case 'stock': return 'Record stock'
    case 'pause': return task.wh.paused ? 'Resume dispatch' : 'Pause dispatch'
    case 'createOrder': return 'New request'
    case 'editOrder': return 'Edit request'
    case 'cancelOrder': return 'Cancel request'
  }
}

export function canCancel(order:Order,board:Board) {
  if (order.status==='WAITING') return true
  const trip=linkedTrip(order,board.trips)
  return order.status==='ASSIGNED' && !!trip && ['RESERVED','CLAIMED'].includes(trip.state)
}

// A modal retains the snapshot the user opened. Never substitute a newer version on submit.
export function blocked(task:Task,board:Board,now:number):string|undefined {
  const changed='This record changed. Close and review the latest details.'
  if ('wh' in task)
    return board.role==='WAREHOUSE' && board.wh?.version===task.wh.version ? undefined : changed
  if (board.role!=='SHELTER') return changed
  if (task.op==='createOrder') return board.orders.some(o=>['ASSIGNED','WAITING'].includes(o.status)) ?
    'This shelter already has an open request.' : undefined
  if ('order' in task) {
    const o=board.orders.find(o=>o.id===task.order.id)
    if (!o || o.version!==task.order.version || o.siteId!==task.order.siteId || Date.parse(o.receiveBy)<=now)
      return changed
    if (task.op==='editOrder') return o.status==='WAITING' ? undefined : changed
    if (!canCancel(o,board) || linkedTrip(o,board.trips)?.version!==task.tripVersion) return changed
  }
}

// datetime-local contains wall time only. Use the same India time zone on every device.
export function inputTime(utc:string) {
  return new Date(Date.parse(utc)+330*60000).toISOString().replace(/Z$/,'')
}
function field(data:FormData,name:string) {
  return String(data.get(name) ?? '').trim()
}
function reason(data:FormData,required=true) {
  const text=field(data,'reason')
  if (required && !text) throw Error('Give a short reason before continuing.')
  if (text.length>160) throw Error('Keep the reason to 160 characters.')
  return text
}
function integer(data:FormData,name:string) {
  const text=field(data,name)
  if (!/^[+-]?\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw Error('Enter a whole number.')
  return Number(text)
}
function orderFields(data:FormData,now:number):OrderFields {
  const quantity=integer(data,'quantity')
  if (quantity<1 || quantity>500) throw Error('Request between 1 and 500 blankets.')
  const urgency=field(data,'urgency')
  if (urgency!=='STANDARD' && urgency!=='URGENT') throw Error('Select a priority.')
  const local=field(data,'receiveBy')
  const date=new Date(local+'+05:30')
  if (!(date.getTime()>now) || !inputTime(date.toISOString()).startsWith(local))
    throw Error('Choose a future receiving cutoff in India time.')
  const note=reason(data,urgency==='URGENT')
  return {quantity,urgency,receiveBy:date.toISOString(),...(note && {reason:note})}
}

export function prepare(task:Task,data:FormData,now:number):Mutation {
  const {op}=task
  switch (task.op) {
    case 'stock': {
      const kind=field(data,'kind')
      const delta=integer(data,'delta')
      const reference=field(data,'reference')
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(reference))
        throw Error('Use 1–64 letters, digits, underscores or hyphens for the reference.')
      if (kind!=='INTAKE' && kind!=='CORRECTION') throw Error('Select an entry type.')
      if (delta===0 || (kind==='INTAKE' && delta<0)) throw Error('Use a positive intake or nonzero correction.')
      const total=task.wh.onHand+delta
      if (!Number.isSafeInteger(total) || total<task.wh.reserved)
        throw Error('The new count must cover all reserved stock. Pause dispatch if stock is short.')
      return {op:'stock',body:{expectedVersion:task.wh.version,kind,delta,reference,reason:reason(data)}}
    }
    case 'pause':
      return {op:'pause',body:{expectedVersion:task.wh.version,paused:!task.wh.paused,reason:reason(data)}}
    case 'createOrder':
      return {op:'createOrder',body:orderFields(data,now)}
    case 'editOrder':
      return {op:'editOrder',id:task.order.id,body:{expectedVersion:task.order.version,...orderFields(data,now)}}
    case 'cancelOrder':
      return {op:'cancelOrder',id:task.order.id,body:{
        expectedVersion:task.order.version,reason:reason(data),
        ...(task.tripVersion!==undefined && {expectedTripVersion:task.tripVersion}),
      }}
    default: throw Error('Unknown action '+op)
  }
}
