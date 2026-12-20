import { useState } from 'react'
import type { TripView } from '../../shared/contract'
import type { Api } from './api'
import { Action } from './Actions'
import { Read } from './Reads'
import { time } from './model'
import { nextDestination, routeBlock, type RouteTask } from './routes'
import { Icon, Notice, type Context } from './ui'

type Props = Context & {route:TripView; api:Api; siteId?:string}

export function TripActions(props:Props) {
  const {route:t,board,now,siteId}=props
  const can=(task:RouteTask)=>!routeBlock(task,board,now,siteId)
  const report={op:'report',route:t} as const
  if (t.state==='IN_TRANSIT') {
    const ack={op:'acknowledge',route:t} as const
    const receive={op:'receive',route:t} as const
    return <>
      {can(ack) && <Action task={ack} primary/>}
      {can(receive) && <Action task={receive} primary/>}
      {can(report) && <Action task={report}/>}
    </>
  }
  if (board.role!=='WAREHOUSE') return null
  if (t.state==='RETURNING') {
    const checkIn={op:'confirm-return',route:t} as const
    return <>
      {can(checkIn) && <Action task={checkIn} primary/>}
      {can(report) && <Action task={report}/>}
    </>
  }
  if (t.state!=='REVIEW') return null
  const resume={op:'resume',route:t} as const
  return <>
    {props.fresh && <Candidate {...props}/>}
    <div className="buttons">
      {can(resume) && <Action task={resume}/>}
      <Action task={{op:'start-return',route:t}}/>
    </div>
  </>
}

function Candidate({board,route,api,now}:Props) {
  const [attempt,refresh]=useState(0)
  const liveCount=board.orders.filter(o=>o.status==='WAITING' && Date.parse(o.receiveBy)>now).length
  const key=[route.id,route.version,board.wh?.version,liveCount,attempt].join(':')
  return <div className="suggestion">
    <div className="row">
      <div className="eyebrow">Next eligible request</div>
      <button aria-label="Refresh candidates" onClick={()=>refresh(n=>n+1)}><Icon name="refresh"/></button>
    </div>
    <Read key={key} load={s=>api.candidates(route.id,s)}>{data=>{
      if (data.queueVersion!==board.wh?.version)
        return <Notice warn>Queue changed. Refresh the board before choosing a destination.</Notice>
      if (!data.orderIds.length) return <p>No matching request. If the original shelter cannot receive the load, arrange a warehouse return.</p>
      const task=nextDestination(route,data,board)
      if (!task || routeBlock(task,board,now)) return <Notice warn>Candidate unavailable. Refresh and check the current queue.</Notice>
      const o=task.order
      const name=board.trips.find(t=>t.destinationId===o.siteId)?.destinationName ?? o.siteId
      return <div className="candidate">
        <h3>{name} · {o.quantity} blankets</h3>
        <small>Request {o.id} · By {time(o.receiveBy)} IST</small>
        <p>Contact this shelter to confirm capacity before rerouting.</p>
        <Action task={task} primary/>
      </div>
    }}</Read>
  </div>
}
