import type { Board, Order, Preview, Timeline, TripView } from '../../shared/contract'
import type { Candidates, Me } from './model.ts'

// Treat HTTP JSON as untrusted until its display fields and scope are checked.
const text=(value:unknown)=>typeof value==='string' && value.trim().length>0
const optional=(value:unknown)=>value===undefined || typeof value==='string'
export const recordId=(value:unknown):value is string=>typeof value==='string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)
export function utcTime(value:unknown):value is string {
  // Date.parse alone accepts local times and normalizes impossible calendar days.
  if (typeof value!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return false
  const timestamp=Date.parse(value)
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(value.slice(0,19))
}
const count=(n:number)=>Number.isSafeInteger(n) && n>=0
const validQuantity=(n:number)=>count(n) && n>0 && n<=500
const ids=(values:string[])=>Array.isArray(values) && values.every(recordId) && new Set(values).size===values.length
const rows=<T extends {id:string}>(values:T[],valid:(value:T)=>boolean)=>
  Array.isArray(values) && values.every(valid) && ids(values.map(value=>value.id))

export function membership(me:Me) {
  return !!me && ['WAREHOUSE','SHELTER','VOLUNTEER'].includes(me.role) && recordId(me.actorRef) &&
    utcTime(me.serverTime) && (me.siteId===undefined ? me.role!=='SHELTER' : recordId(me.siteId))
}

export function validOrder(o:Order) {
  return !!o && recordId(o.id) && recordId(o.siteId) && count(o.version) && validQuantity(o.quantity) &&
    utcTime(o.queuedAt) && utcTime(o.receiveBy) && optional(o.reason) && (o.tripId===undefined || recordId(o.tripId)) &&
    ['STANDARD','URGENT'].includes(o.urgency) &&
    ['WAITING','ASSIGNED','CANCELED','EXPIRED','DELIVERED'].includes(o.status)
}

export function validTrip(t:TripView) {
  return !!t && [t.id,t.orderId,t.destinationId].every(recordId) && [t.destinationName,t.area,t.originName,t.originArea].every(text) &&
    [t.driverRef,t.address,t.pickupAddress,t.contact,t.issue].every(optional) &&
    [t.version,t.routeRevision,t.ackRouteRevision].every(count) && validQuantity(t.quantity) &&
    t.routeRevision>=1 && t.ackRouteRevision<=t.routeRevision &&
    utcTime(t.receiveBy) && (t.expiresAt===undefined ? t.state!=='CLAIMED' : utcTime(t.expiresAt)) &&
    (t.estimatedKm===undefined || Number.isFinite(t.estimatedKm)) &&
    ['RESERVED','CLAIMED','IN_TRANSIT','REVIEW','RETURNING','DELIVERED','RETURNED','VOID'].includes(t.state)
}

export function scopedBoard(b:Board,me:Me) {
  if (!b || b.role!==me.role || !utcTime(b.serverTime) || typeof b.paused!=='boolean' ||
      !rows(b.orders,validOrder) || !rows(b.trips,validTrip)) return false
  if (b.role==='WAREHOUSE') {
    const w=b.wh
    return !!w && !b.slotTripId && w.paused===b.paused && ids(w.waitingIds) &&
      [w.version,w.onHand,w.out,w.net,w.reserved,w.delivered].every(count) &&
      w.reserved<=w.onHand && w.net===w.onHand+w.out+w.delivered
  }
  if (b.wh!==undefined) return false
  if (b.role==='SHELTER') return !b.slotTripId && b.orders.every(o=>o.siteId===me.siteId) &&
    b.trips.every(t=>t.destinationId===me.siteId)
  return !b.orders.length && (b.slotTripId===undefined || b.trips.some(t=>t.id===b.slotTripId)) &&
    b.trips.every(t=>t.id===b.slotTripId ? t.driverRef===me.actorRef && t.state!=='RESERVED' :
      t.state==='RESERVED' && !t.driverRef && !t.address && !t.pickupAddress && !t.contact)
}

export function validPreview(p:Preview) {
  return !!p && count(p.expectedVersion) && utcTime(p.validUntil) && count(p.remainingAvailable) &&
    ids(p.winners) && p.winners.length<=20 && Array.isArray(p.skipped) &&
    p.skipped.every(s=>s && recordId(s.orderId) && !p.winners.includes(s.orderId) && text(s.reason))
}

export const validCandidates=(c:Candidates)=>!!c && count(c.queueVersion) && ids(c.orderIds)
export function validEvents(page:Timeline,id:string,cursor?:string) {
  return !!page && Array.isArray(page.items) && page.items.every(e=>e && e.tripId===id && utcTime(e.at) &&
    recordId(e.eventId) && text(e.role) && text(e.op) && count(e.routeRevision) && validQuantity(e.quantity) && optional(e.reason)) &&
    (page.nextCursor===undefined || (text(page.nextCursor) && page.nextCursor!==cursor))
}
