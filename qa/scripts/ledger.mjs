import assert from 'node:assert/strict'
// The merged API keeps trip details in event.timeline[tripId]; older fixtures used event.tripId.
export const touchesTrip=(event,id)=>event.tripId===id||Object.hasOwn(event.timeline??{},id)
export const byPrefix=(rows,prefix)=>rows.filter(row=>row.SK.startsWith(prefix+'#'))
export function one(rows,sk){
  const matches=rows.filter(r=>r.SK===sk)
  assert.equal(matches.length,1,'missing or ambiguous ledger row')
  return matches[0]
}
export const counters=({onHand,reserved,out,delivered,net})=>({onHand,reserved,out,delivered,net})
export function reconcile(rows){
  const wh=one(rows,'WH'), counts=counters(wh), trips=byPrefix(rows,'TRIP')
  for(const n of Object.values(counts))assert(Number.isSafeInteger(n)&&n>=0,'invalid unit count')
  assert(wh.reserved<=wh.onHand,'reserved exceeds hand')
  assert.equal(wh.net,wh.onHand+wh.out+wh.delivered,'conservation')
  assert.equal(byPrefix(rows,'INTAKE').reduce((n,i)=>n+i.delta,0),wh.net,'intake reconciliation')
  const reserved=['RESERVED','CLAIMED'], outside=['IN_TRANSIT','REVIEW','RETURNING']
  function sum(states){return trips.filter(t=>states.includes(t.state)).reduce((n,t)=>n+t.quantity,0)}
  assert.equal(sum(reserved),wh.reserved)
  assert.equal(sum(outside),wh.out)
  assert.equal(sum(['DELIVERED']),wh.delivered)
  const orders=byPrefix(rows,'ORDER'), slots=byPrefix(rows,'SLOT'), active=byPrefix(rows,'ACTIVE')
  assert.deepEqual([...wh.waitingIds].sort(),orders.filter(o=>o.status==='WAITING').map(o=>o.id).sort())
  assert.equal(active.length,orders.filter(o=>['WAITING','ASSIGNED'].includes(o.status)).length)
  for(const o of orders){
    assert(['WAITING','ASSIGNED','DELIVERED','CANCELED','EXPIRED'].includes(o.status),'Unknown order state')
    assert.equal(o.SK,'ORDER#'+o.id)
    assert(Number.isSafeInteger(o.quantity)&&o.quantity>0&&o.quantity<=500)
    if(['WAITING','ASSIGNED'].includes(o.status))assert.equal(one(rows,'ACTIVE#'+o.siteId).orderId,o.id)
    if(o.status==='ASSIGNED'||o.status==='DELIVERED'){
      const trip=one(rows,'TRIP#'+o.tripId)
      assert.equal(trip.orderId,o.id)
      assert.equal(trip.destinationId,o.siteId)
      assert.equal(trip.quantity,o.quantity)
      assert.equal(trip.state==='DELIVERED',o.status==='DELIVERED')
    }
  }
  let occupied=0
  for(const trip of trips){
    assert([...reserved,...outside,'VOID','DELIVERED','RETURNED'].includes(trip.state),'Unknown trip state')
    assert.equal(trip.SK,'TRIP#'+trip.id)
    assert(Number.isSafeInteger(trip.quantity)&&trip.quantity>0)
    assert(trip.ackRouteRevision<=trip.routeRevision)
    if(trip.state==='DELIVERED')assert.equal(trip.ackRouteRevision,trip.routeRevision)
    if(['CLAIMED',...outside].includes(trip.state)){
      assert(trip.driver)
      assert.equal(one(rows,'SLOT#'+trip.driver).tripId,trip.id)
      occupied++
    }
    if([...reserved,'REVIEW','IN_TRANSIT','DELIVERED'].includes(trip.state)){
      const o=one(rows,'ORDER#'+trip.orderId)
      assert.equal(o.status,trip.state==='DELIVERED'?'DELIVERED':'ASSIGNED')
      assert.equal(o.tripId,trip.id)
    }
  }
  assert.equal(slots.length,occupied)
  return counts
}

export function verifyRace(before,after,attempts,id){
  const n=attempts.length
  assert([2,20].includes(n),'run with two or twenty drivers')
  for(const key of ['sub','key']){
    assert(attempts.every(a=>typeof a[key]==='string'&&a[key].length>0))
    assert.equal(new Set(attempts.map(x=>x[key])).size,n)
  }
  const wins=attempts.filter(a=>a.status===200)
  assert.equal(wins.length,1,'expected a single successful claim')
  const [win]=wins
  const rejected=attempts.filter(a=>a.status===409&&a.data?.retryable===false
    &&['TAKEN','WRONG_STATE','VERSION_CONFLICT','STALE_VERSION','VERSION_MISMATCH'].includes(a.data.code))
  assert.equal(rejected.length,n-1,'unexpected or unresolved claim outcome')
  assert.equal(one(before,'TRIP#'+id).state,'RESERVED')
  assert.equal(byPrefix(before,'SLOT').length,0)
  const trip=one(after,'TRIP#'+id)
  assert.equal(trip.state,'CLAIMED')
  assert.equal(trip.driver,win.sub)
  assert.equal(byPrefix(after,'SLOT').length,1)
  assert.equal(one(after,'SLOT#'+win.sub).tripId,id)
  const events=byPrefix(after,'EVT').filter(e=>e.op==='claim'&&touchesTrip(e,id))
  assert.equal(events.length,1)
  assert.equal(events[0].SK,'EVT#'+win.data.eventId)
  one(after,'CMD#'+win.sub+'#'+win.key)
  assert.equal(byPrefix(after,'EVT').length,byPrefix(before,'EVT').length+1)
  assert.equal(byPrefix(after,'CMD').length,byPrefix(before,'CMD').length+1,'expected one durable claim receipt')
  const counts=reconcile(before)
  assert.deepEqual(reconcile(after),counts)
  return {drivers:n,winners:1,rejections:rejected.length,slots:1,claimEvents:1,before:counts,after:counters(one(after,'WH'))}
}
