import type { Board, Order, Role, TripView } from '../../shared/contract'

export type Me = { role: Role; actorRef: string; siteId?: string; serverTime: string }
export type Candidates = { queueVersion: number; orderIds: string[] }
export const labels = {
  RESERVED: 'Reserved', CLAIMED: 'Claimed', IN_TRANSIT: 'In transit', REVIEW: 'Needs review',
  RETURNING: 'Returning', RETURNED: 'Returned', DELIVERED: 'Delivered', VOID: 'Void',
  WAITING: 'Waiting', ASSIGNED: 'Assigned', CANCELED: 'Canceled', EXPIRED: 'Expired',
}
export const filters = ['All', 'Active', 'Needs attention', 'Outgoing', 'Incoming', 'Completed', 'Void'] as const
export type Filter = typeof filters[number]

export const closed = (t: TripView) => ['DELIVERED','VOID','RETURNED'].includes(t.state)
export const pendingAck = (t: TripView) => t.state === 'IN_TRANSIT' && t.routeRevision !== t.ackRouteRevision
export function deadline(t: TripView) {
  const cutoff = Date.parse(t.receiveBy)
  return t.state === 'CLAIMED' ? Math.min(Date.parse(t.expiresAt ?? ''), cutoff) : cutoff
}
export const expired = (t: TripView, now: number) =>
  !closed(t) && t.state !== 'RETURNING' && !(deadline(t) > now)
export const alert = (t: TripView, now: number) =>
  !closed(t) && (t.state === 'REVIEW' || pendingAck(t) || expired(t, now) || !!t.issue)

export function findTrips(trips: TripView[], filter: Filter, query: string, now: number) {
  return trips.filter(t => {
    const matches = {
      All: true, Active: !closed(t), 'Needs attention': alert(t, now),
      Outgoing: !closed(t) && t.state !== 'RETURNING', Incoming: t.state === 'RETURNING',
      Completed: t.state === 'DELIVERED' || t.state === 'RETURNED', Void: t.state === 'VOID',
    }
    return matches[filter] && [t.id, t.destinationName, t.area, t.driverRef, t.orderId]
      .some(value => value?.toLowerCase().includes(query.trim().toLowerCase()))
  }).sort((a,b) => Number(alert(b,now))-Number(alert(a,now)) ||
    Number(closed(a))-Number(closed(b)) || Date.parse(a.receiveBy)-Date.parse(b.receiveBy))
}

export function linkedTrip(order: Order, trips: TripView[]) {
  if (order.status !== 'ASSIGNED' && order.status !== 'DELIVERED') return
  return trips.find(t => t.id === order.tripId && t.orderId === order.id && t.destinationId === order.siteId)
}

export function volunteer(board: Board, now: number) {
  const slot = board.trips.find(t => t.id === board.slotTripId)
  const active = slot && !closed(slot) && slot.state !== 'RESERVED' ? slot : undefined
  const eligible = board.slotTripId || board.paused ? [] :
    board.trips.filter(t => t.state === 'RESERVED' && !expired(t, now))
  return { active, eligible, slot }
}

export function canNavigate(board: Board, t: TripView, now: number, fresh: boolean) {
  return fresh && board.role === 'VOLUNTEER' && board.slotTripId === t.id &&
    !expired(t, now) && !pendingAck(t) &&
    ((t.state === 'CLAIMED' && !board.paused) || t.state === 'IN_TRANSIT' || t.state === 'RETURNING')
}

export function guidance(t: TripView, now: number, paused: boolean, role: Role = 'VOLUNTEER') {
  if (closed(t)) return t.state === 'VOID' ? 'Trip canceled. Do not collect this load.' : 'Trip closed. No further handoff.'
  if (t.state==='RETURNING' && t.issue!==undefined) return 'Return incident open. Keep the load separate and contact dispatch. Check-in is blocked until staff reconcile the discrepancy.'
  if (role === 'WAREHOUSE') {
    if (t.state === 'RETURNING') return 'Count the return at the warehouse before restoring stock.'
    if (t.state === 'REVIEW') return 'Confirm the driver has stopped. Check the count and shelter capacity before deciding where the load goes.'
    if (expired(t,now)) return 'Window expired. Hold the handoff and check the current assignment.'
    if (pendingAck(t)) return 'Route changed. Wait for the driver to acknowledge it before delivery.'
  }
  if (role === 'SHELTER') {
    if (t.state === 'RETURNING') return 'The load is returning to the warehouse. Do not receive it.'
    if (t.state === 'REVIEW' || expired(t,now)) return 'Delivery on hold. Contact dispatch before accepting this load.'
    if (pendingAck(t)) return 'Route changed. Wait for the driver to acknowledge it before accepting delivery.'
    if (t.state === 'CLAIMED') return 'A volunteer is assigned. The load is awaiting pickup.'
  }
  if (t.state === 'RETURNING') return 'Return the full load to the warehouse for a physical count.'
  if (t.state === 'REVIEW') return 'Stop safely. Keep the load together and wait for dispatch. Do not hand it over.'
  if (expired(t,now)) return t.state === 'CLAIMED' ? 'Hold expired. Do not pick up. Refresh for availability.' :
    'Receiving window closed. Stop and check with dispatch.'
  if (pendingAck(t)) return 'Route changed. Stop safely and acknowledge the new route before continuing.'
  if (paused) {
    if (['RESERVED','CLAIMED'].includes(t.state)) return 'Dispatch paused. Do not collect this load.'
  }
  if (t.state === 'CLAIMED') return 'Match the trip label and driver at pickup before the hold ends.'
  if (t.state === 'RESERVED') return 'Waiting for a volunteer with capacity for the whole load.'
  return 'Match the label and count every blanket together before handoff.'
}

const stamp = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata', day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
export const time = (value: string) => Number.isFinite(Date.parse(value)) ? stamp.format(new Date(value)) : 'Time unavailable'
export function remaining(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
