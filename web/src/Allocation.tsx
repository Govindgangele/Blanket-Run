import { useState } from 'react'
import type { Board, Preview } from '../../shared/contract'
import type { Api } from './api'
import { Read } from './Reads'
import { Action } from './Actions'
import { blocked, proposal } from './forms'
import { remaining, time } from './model'
import { Icon, Notice } from './ui'

type Props={board:Board;now:number;api:Api}

export function Allocation({board,now,api}:Props) {
  const [revision,reload]=useState(0)
  return <section className="card pad stack" id="allocation" tabIndex={-1} aria-label="Allocation preview">
    <div className="row"><h2>Allocation preview</h2>
      <button aria-label="New preview" onClick={()=>reload(n=>n+1)}><Icon name="refresh"/></button>
    </div>
    <Read key={revision} load={s=>api.preview(s)}>{preview=>
      <Proposal board={board} now={now} preview={preview} reload={()=>reload(n=>n+1)}/>}
    </Read>
  </section>
}

// Display the server order verbatim. The deadline stays tied to the first view of this response.
function Proposal({board,now,preview,reload}:Omit<Props,'api'> & {preview:Preview;reload:()=>void}) {
  const [task]=useState(()=>proposal(preview,board,now))
  const issue=blocked(task,board,now)
  const {winners,remainingAvailable,skipped}=preview
  if (issue && (winners.length || !(task.until>now) || preview.expectedVersion!==board.wh?.version))
    return <><Notice warn>{issue}</Notice><button onClick={reload}>Get new proposal</button></>
  return <>
    <div className="row"><strong>{winners.length} selected</strong>
      <span className="timer">{remaining(task.until-now)} left</span></div>
    <small>Urgent first, then earliest cutoff, queue time and request ID. Oversized requests keep their place while smaller loads can fit.</small>
    {winners.map((id,index)=>{
      const order=task.orders.find(o=>o.id===id)!
      return <div className="proposal" key={id}>
        <strong>{index+1}. {order.siteId} · {order.quantity} blankets</strong>
        <p>Request {id} · {order.urgency==='URGENT'?'Urgent':'Standard'} · Fits in full</p>
        {order.reason && <p>{order.reason}</p>}
        <small>By {time(order.receiveBy)} · Queued {time(order.queuedAt)}</small>
      </div>
    })}
    {!winners.length && <p>No eligible requests fit available stock.</p>}
    {skipped.map(item=>{
      const o=board.orders.find(row=>row.id===item.orderId)
      const extra=o && o.quantity-remainingAvailable
      return <div className="proposal skipped" key={item.orderId}>
        <strong>{o?.siteId ?? item.orderId} · Waiting</strong>
        <p>{item.reason}</p>
        {o && <small>Request {o.id} · {o.quantity} blankets · {Math.max(0,Math.floor((now-Date.parse(o.queuedAt))/60000))} min waiting</small>}
        {o && extra!==undefined && extra>0 && Date.parse(o.receiveBy)>now && <p>{extra} more needed after this allocation</p>}
      </div>
    })}
    <strong>{remainingAvailable} blankets left after allocation</strong>
    {!!winners.length && <Action task={task} primary/>}
  </>
}
