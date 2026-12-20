import type { Board, Order, Warehouse, TripView, Preview } from '../../shared/contract'
import type { Mutation, OrderFields } from './commands.ts'
import { expired, linkedTrip } from './model.ts'
import { prepareRoute, routeBlock, routeTitles, type RouteTask } from './routes.ts'

export type Task =
  | RouteTask
  | {op:'stock'|'pause'; wh:Warehouse}
  | {op:'createOrder'}
  | {op:'editOrder'|'cancelOrder'; order:Order; tripVersion?:number}
  | {op:'allocate'; preview:Preview; orders:Order[]; until:number}
  | {op:'claim'|'unclaim'|'release'|'pickup'; trip:TripView}

export function title(task:Task) {
  if ('route' in task) return routeTitles[task.op]
  switch (task.op) {
    case 'stock': return 'Record stock'
    case 'pause': return task.wh.paused ? 'Resume dispatch' : 'Pause dispatch'
    case 'createOrder': return 'New request'
    case 'editOrder': return 'Edit request'
    case 'cancelOrder': return 'Cancel request'
    case 'allocate': return 'Approve allocation'
    case 'claim': return 'Claim trip'
    case 'unclaim': return 'Give up claim'
    case 'pickup': return 'Verify pickup'
    case 'release': return 'Release reservation'
  }
}

export function canCancel(order:Order,board:Board) {
  if (order.status==='WAITING') return true
  const trip=linkedTrip(order,board.trips)
  return order.status==='ASSIGNED' && !!trip && ['RESERVED','CLAIMED'].includes(trip.state)
}

export function proposal(preview:Preview,board:Board,now:number):Extract<Task,{op:'allocate'}> {
  const orders=board.orders.filter(o=>o.status==='WAITING' && Date.parse(o.receiveBy)>now)
  const until=Math.min(Date.parse(preview.validUntil), now+30000, ...orders.map(o=>Date.parse(o.receiveBy)))
  return {op:'allocate',preview,orders,until}
}

// A modal retains the snapshot the user opened. Never substitute a newer version on submit.
export function blocked(task:Task,board:Board,now:number,siteId?:string):string|undefined {
  if ('route' in task) return routeBlock(task,board,now,siteId)
  const changed='This record changed. Close and review the latest details.'
  if (task.op==='allocate') {
    const {preview,orders,until}=task
    if (!(now<until)) return 'Preview expired. Request a new proposal.'
    if (board.paused || board.role!=='WAREHOUSE' || preview.expectedVersion!==board.wh?.version)
      return 'Stock or demand changed. Review a new proposal.'
    const ids=new Set(preview.winners)
    if (!ids.size) return 'No complete orders fit the available stock.'
    if (ids.size>20 || ids.size!==preview.winners.length || preview.winners.some(id=>{
      const order=orders.find(o=>o.id===id)
      return !order || !board.wh?.waitingIds.includes(id) ||
        !board.orders.some(o=>o.id===id && o.status==='WAITING' && o.version===order.version &&
          o.quantity===order.quantity && Date.parse(o.receiveBy)>now)
    })) return 'The proposal no longer matches the waiting requests. Refresh the board.'
    return
  }
  if ('trip' in task) {
    const t=board.trips.find(item=>item.id===task.trip.id)
    if (!t || t.version!==task.trip.version || t.state!==task.trip.state || t.quantity!==task.trip.quantity)
      return task.op==='claim' ? 'Trip no longer available. Check your refreshed list.' : changed
    if (Date.parse(t.receiveBy)<=now) return 'The receiving window closed. Check the latest trip.'
    if (task.op==='release')
      return board.role==='WAREHOUSE' && ['RESERVED','CLAIMED'].includes(t.state) ? undefined : changed
    if (expired(t,now)) return 'Hold expired. Do not hand over this load.'
    if (task.op==='unclaim') return board.role==='VOLUNTEER' && board.slotTripId===t.id &&
      t.state==='CLAIMED' ? undefined : changed
    if (board.paused) return 'Dispatch paused. No claims or pickups.'
    if (task.op==='claim') return board.role==='VOLUNTEER' && t.state==='RESERVED' && !board.slotTripId ?
      undefined : 'Already claimed. Check your active trip.'
    return board.role==='WAREHOUSE' && t.state==='CLAIMED' && t.driverRef && t.driverRef===task.trip.driverRef ?
      undefined : changed
  }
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
  if ('route' in task) return prepareRoute(task,data)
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
    case 'allocate': {
      const {expectedVersion,winners,validUntil}=task.preview
      if (!winners.length || !(now<task.until)) throw Error('Review a fresh allocation.')
      return {op:'allocate',body:{expectedVersion,winners:[...winners],validUntil}}
    }
    case 'claim':
    case 'unclaim':
      if (task.op==='claim' && !data.has('capacity')) throw Error('Confirm you can carry the entire load.')
      return {op:task.op,id:task.trip.id,body:{expectedVersion:task.trip.version}}
    case 'release':
      return {op:'release',id:task.trip.id,body:{expectedVersion:task.trip.version,reason:reason(data)}}
    case 'pickup': {
      const label=String(data.get('label') ?? '')
      const driverRef=String(data.get('driverRef') ?? '')
      if (label!==task.trip.id) throw Error('Trip label mismatch. Check the physical label.')
      if (!driverRef || driverRef!==task.trip.driverRef) throw Error('Driver mismatch. Do not hand over the load.')
      return {op:'pickup',id:task.trip.id,body:{expectedVersion:task.trip.version,label,driverRef}}
    }
    default: throw Error('Unknown action '+op)
  }
}
