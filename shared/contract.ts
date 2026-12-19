// Blanket Run 4.0 | shared boundary. Dates are ISO UTC strings. Units are whole blankets.
export type Role = 'WAREHOUSE' | 'SHELTER' | 'VOLUNTEER'
export type OrderStatus = 'WAITING' | 'ASSIGNED' | 'CANCELED' | 'EXPIRED' | 'DELIVERED'
export type TripState = 'RESERVED' | 'CLAIMED' | 'IN_TRANSIT' | 'REVIEW' | 'RETURNING' | 'DELIVERED' | 'RETURNED' | 'VOID'
export type Urgency = 'URGENT' | 'STANDARD'
export type Actor = { sub:string; actorRef?:string; role:Role|'SYSTEM'; siteId?:string; enabled:boolean; version:number }
export type Site = { siteId:string; name:string; area:string; address:string; contact:string; lat?:number; lon?:number }
export type Warehouse = { version:number; paused:boolean; onHand:number; reserved:number; out:number; delivered:number; net:number; waitingIds:string[] }
export type Order = { id:string; siteId:string; quantity:number; urgency:Urgency; reason?:string; queuedAt:string; receiveBy:string; status:OrderStatus; tripId?:string; version:number }
export type Trip = { id:string; orderId:string; destinationId:string; quantity:number; state:TripState; version:number; driver?:string; expiresAt?:string; routeRevision:number; ackRouteRevision:number; issue?:string }
export type Slot = { tripId:string; version:number }
export type Active = { orderId:string; version:number }
export type Snapshot = {
  wh:Warehouse; orders:Record<string,Order>; trips:Record<string,Trip>;
  active:Record<string,Active>; slots:Record<string,Slot>
}
export type Preview = { expectedVersion:number; validUntil:string; winners:string[]; skipped:{orderId:string; reason:string}[]; remainingAvailable:number }
export type Command = { op:string; body:Record<string,unknown>; orderId?:string; tripId?:string }
export type Input = {
  actor:Actor; now:string; command:Command; state:Snapshot;
  ids:{ orderId:string; tripIds:Record<string,string>; eventId:string }
}
// C passes only relevant rows plus all eligible rows for a ranking. Missing required rows fail closed.
// Order IDs key orders. Trip IDs key trips. Site IDs key active. Actor subjects key slots.
// C resolves a pickup driverRef to the current driver subject before passing it to B.
// B returns complete replacement items keyed by SK, before adapter-level PK/SK decoration.
// C enforces every expected version and adds actor, event, receipt and unique intake guards.
export type Entity = Warehouse|Order|Trip|Active|Slot
export type Change =
  | { kind:'create'; sk:string; item:Entity }
  | { kind:'replace'; sk:string; expectedVersion:number; item:Entity }
  | { kind:'delete'|'check'; sk:string; expectedVersion:number; match?:Record<string,unknown> }
export type Result = { op:string; eventId:string; resourceId:string; version:number; state?:string; tripIds?:Record<string,string>; expiresAt?:string; serverTime:string }
export type Problem = { code:string; message:string; retryable:boolean }
export type Plan =
  | {ok:false; status:number; error:Problem}
  | {ok:true; status:200|201; changes:Change[]; event:Record<string,unknown>; result:Result}
export type Domain = {
  preview:(state:Snapshot,now:string)=>Preview
  candidates:(state:Snapshot,tripId:string,now:string)=>string[]
  plan:(input:Input)=>Plan
}
// Public projections. Role-restricted fields are omitted, never returned as hidden HTML.
export type TripView = Omit<Trip,'driver'> & {driverRef?:string; receiveBy:string; destinationName:string; area:string; originName:string; originArea:string; estimatedKm?:number; address?:string; pickupAddress?:string; contact?:string}
export type Board = {serverTime:string; role:Role; paused:boolean; wh?:Warehouse; orders:Order[]; trips:TripView[]; slotTripId?:string}
export type Timeline = {items:{eventId:string; at:string; op:string; role:string; tripId:string; routeRevision:number; quantity:number; reason?:string}[]; nextCursor?:string}
