import { useMemo, useState } from 'react'
import { createApi, type Api } from './api'
import type { Order, TripView } from '../../shared/contract'
import { Console } from './Console'
import { names, type Mutation } from './commands'
import { Notice } from './ui'

const people = {W:'Warehouse',N:'North Shelter',R:'River Shelter',V01:'Volunteer 01',V02:'Volunteer 02'}
const scenes = {waiting:'Waiting',reserved:'Reserved',claimed:'Claimed',picked:'Picked up',
  review:'Needs review',rerouted:'Rerouted',acknowledged:'Acknowledged',delivered:'Delivered',
  resumed:'Resumed',accepted:'Resume accepted',returning:'Returning',incident:'Return incident',returned:'Returned'}
const examples:Partial<Record<Mutation['op'],keyof typeof scenes>>={
  allocate:'reserved',claim:'claimed',unclaim:'reserved',pickup:'picked',release:'waiting',
  report:'review',reroute:'rerouted',acknowledge:'acknowledged',receive:'delivered',
  resume:'resumed','start-return':'returning','confirm-return':'returned',
}

// Read-only variations on the supplied 20-blanket snapshot. These are independent views,
// never a simulation of a transaction, a server event, or a resolution of an open incident.
function sampleApi(scene:string,as:string):Api {
  const back=['returning','incident','returned'].includes(scene)
  const resumed=['resumed','accepted'].includes(scene)
  const api=createApi({
    fixtureUrl:path=>'http://127.0.0.1:4100/api'+path+'?'+new URLSearchParams({scene:back||resumed?'review':scene,as}),
  },()=>{})
  if (!back && !resumed) return api
  const trip=(t:TripView):TripView=>({
    ...t, routeRevision:2, ackRouteRevision:scene==='accepted'?2:1,
    state:resumed?'IN_TRANSIT':scene==='returned'?'RETURNED':'RETURNING',
    version:scene==='returning'||scene==='resumed'?5:6,
    issue:scene==='incident'?'Two blankets damaged. Reconciliation required.':undefined,
    address:back?undefined:t.address,driverRef:scene==='returned'?undefined:t.driverRef,
  })
  const order=(o:Order):Order=>back && o.status==='ASSIGNED' ? {...o,status:'CANCELED',version:3} : o
  return {...api,
    trip:async(id,s)=>trip(await api.trip(id,s)),
    order:async(id,s)=>order(await api.order(id,s)),
    board:async s=>{
      const b=await api.board(s)
      if (scene==='returned' && b.role==='VOLUNTEER') return {...b,slotTripId:undefined,trips:[]}
      if (scene==='returned' && b.wh) b.wh={...b.wh,onHand:20,out:0,version:4}
      return {...b,orders:b.orders.map(order),trips:b.trips.map(trip)}
    },
  }
}

export function Demo() {
  const [as,user] = useState('W')
  const [scene,step] = useState('review')
  const [action,practice] = useState<Mutation['op']>()
  const next=action==='report' && scene==='returning' ? 'incident' :
    action==='acknowledge' && scene==='resumed' ? 'accepted' :
    action==='receive' && scene==='accepted' ? undefined : action && examples[action]
  const api=useMemo(()=>sampleApi(scene,as),[as,scene])
  return <Console key={as+scene} api={api} example={scene} practice={c=>{
    practice(c.op)
    window.scrollTo(0,0)
  }} feedback={action && <Notice><strong>{names[action]} · Practice complete</strong>
    This sample is read-only. No changes were sent or saved.
    {next && <button onClick={()=>{
      practice(undefined)
      step(next)
      if (action==='claim') user('V01')
    }}>View {scenes[next]} sample{action==='claim'?' as Volunteer 01':''}</button>}
    <button className="plain" onClick={()=>practice(undefined)}>Dismiss</button>
  </Notice>} controls={<div className="sample">
    <strong>Synthetic · Practice</strong>
    <select value={as} aria-label="Sample account" onChange={e=>{practice(undefined);user(e.target.value)}}>
      {Object.entries(people).map(([key,name])=><option value={key} key={key}>{name}</option>)}
    </select>
    <select value={scene} aria-label="Sample scene" onChange={e=>{practice(undefined);step(e.target.value)}}>
      {Object.entries(scenes).map(([key,name])=><option value={key} key={key}>{name}</option>)}
    </select>
  </div>}/>
}
