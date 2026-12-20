import type { Board, Order, TripView } from '../../shared/contract'
import type { RouteMutation } from './commands.ts'
import type { Candidates } from './model.ts'
import { expired, linkedTrip } from './model.ts'

export type RouteTask =
  | { op:Exclude<RouteMutation['op'],'reroute'>; route:TripView }
  | { op:'reroute'; route:TripView; order:Order; queueVersion:number }

export const routeTitles = {
  report:'Report an issue', resume:'Resume delivery', reroute:'Reroute trip',
  acknowledge:'Accept route', receive:'Receive blankets',
  'start-return':'Start return', 'confirm-return':'Check in return',
}

// Selection belongs to the server. Never substitute a later entry if the first is stale.
export function nextDestination(route:TripView, candidates:Candidates, board:Board) {
  const order=board.orders.find(o=>o.id===candidates.orderIds[0])
  if (!order) return
  return {op:'reroute' as const,route,order,queueVersion:candidates.queueVersion}
}

export function routeBlock(task:RouteTask, board:Board, now:number, siteId?:string):string|undefined {
  const {op,route}=task
  const t=board.trips.find(item=>item.id===route.id)
  const moved='Trip changed. Stop and review the latest route.'
  const denied='This action is no longer available to this account.'
  if (!t || t.version!==route.version || t.routeRevision!==route.routeRevision ||
      t.destinationId!==route.destinationId || t.orderId!==route.orderId || t.state!==route.state ||
      t.ackRouteRevision!==route.ackRouteRevision || t.quantity!==route.quantity) return moved

  const warehouse=board.role==='WAREHOUSE'
  const holder=board.role==='VOLUNTEER' && board.slotTripId===t.id
  const shelter=board.role==='SHELTER' && siteId===t.destinationId &&
    board.orders.some(o=>o.status==='ASSIGNED' && o.quantity===t.quantity && linkedTrip(o,[t])===t)
  const closedWindow='Receiving window closed. Keep the load with the driver and contact dispatch.'

  if (t.state==='RETURNING') {
    if (!warehouse || (op!=='report' && op!=='confirm-return')) return denied
    if (t.issue!==undefined) return 'Return incident open. Keep stock outstanding and reconcile with dispatch.'
    return
  }
  if (t.state==='IN_TRANSIT') {
    if (op==='report' && (warehouse || holder || shelter)) return
    if (expired(t,now)) return closedWindow
    if (op==='acknowledge' && holder && t.ackRouteRevision<t.routeRevision) return
    if (op==='receive' && shelter) {
      if (t.issue!==undefined) return 'Delivery on hold. Contact dispatch.'
      if (t.ackRouteRevision!==t.routeRevision) return 'Wait for the driver to accept this route.'
      return
    }
    return denied
  }
  if (t.state!=='REVIEW' || !warehouse) return denied
  if (op==='resume') return expired(t,now) ? closedWindow : undefined
  if (op==='start-return') return
  if (task.op!=='reroute') return denied
  const next=board.orders.find(o=>o.id===task.order.id)
  if (!board.wh || board.wh.version!==task.queueVersion || !board.wh.waitingIds.includes(task.order.id) ||
      !next || next.version!==task.order.version || next.siteId!==task.order.siteId ||
      next.siteId===t.destinationId || next.quantity!==t.quantity || next.status!=='WAITING' ||
      !(Date.parse(next.receiveBy)>now)) return 'The proposed destination changed. Refresh and confirm capacity again.'
}

function requireCheck(fields:FormData,key:string,message:string) {
  if (fields.get(key)!=='on') throw Error(message)
}

// Only the count form can switch operations. An explicit report review replaces receipt confirmation.
export function prepareRoute(task:RouteTask,fields:FormData):RouteMutation {
  const {route:t,op}=task
  const id=t.id
  const version={expectedVersion:t.version,expectedRouteRevision:t.routeRevision}
  if (op==='acknowledge') {
    requireCheck(fields,'stopped','Confirm you have stopped safely and checked the destination.')
    return {op,id,body:version}
  }
  if (op==='receive' || op==='confirm-return') {
    const label=String(fields.get('label') ?? '')
    if (label!==id) throw Error('Label mismatch. Stop and check the physical trip label.')
    const count=String(fields.get('countedQuantity') ?? '').trim()
    const countedQuantity=Number(count)
    if (!/^\d+$/.test(count) || !Number.isSafeInteger(countedQuantity))
      throw Error('Enter a whole number of usable blankets, including zero if none are usable.')
    const damaged=fields.has('damaged')
    if (countedQuantity!==t.quantity || damaged) {
      const reason=(op==='receive'?'Delivery':'Return')+' discrepancy. Counted '+countedQuantity+
        ' usable, expected '+t.quantity+'.'+(damaged?' Damage reported.':'')
      return {op:'report',id,body:{...version,reason}}
    }
    return {op,id,body:{...version,label,countedQuantity}}
  }

  const note=String(fields.get('reason') ?? '').trim()
  if (!note) throw Error('Enter a short operational reason.')
  let prefix=''
  if (op==='resume' || op==='reroute') {
    requireCheck(fields,'agreement','Contact the shelter and confirm the full load before continuing.')
    if (op==='resume') {
      requireCheck(fields,'intact','Confirm the full load is intact.')
      prefix='All '+t.quantity+' intact. Shelter agreed. '
    } else prefix='Shelter confirmed capacity for '+t.quantity+'. '
  }
  const reason=prefix+note
  if (reason.length>160) throw Error('Shorten the reason to '+(160-prefix.length)+' characters.')
  const body={...version,reason}
  if (op==='reroute') return {op,id,body:{...body,orderId:task.order.id,queueVersion:task.queueVersion}}
  return {op,id,body}
}
