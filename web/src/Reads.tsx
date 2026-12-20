import { useEffect, useState, type ReactNode } from 'react'
import type { Order, Timeline, TripView } from '../../shared/contract'
import type { Api } from './api'
import { time } from './model'
import { Empty, Icon, Notice } from './ui'

// Mount with a resource/version key so a new selection can't inherit a previous result.
export function Read<T>({load,children}:{load:(signal:AbortSignal)=>Promise<T>;children:(result:T)=>ReactNode}) {
  const [request] = useState(()=>load)
  const [value,setValue] = useState<T>()
  const [error,setError] = useState('')
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    const controller = new AbortController()
    const {signal} = controller
    request(signal).then(result=>{if(!signal.aborted) setValue(result)})
      .catch(()=>{if(!signal.aborted) setError('Details unavailable.')})
    return ()=>controller.abort()
  },[request,attempt])
  if (error) return <div className="row" role="status">{error}
    <button onClick={()=>{setError('');retry(n=>n+1)}}>Retry</button></div>
  return value ? children(value) : <p role="status">Loading details…</p>
}

export function OrderDetails({order,api}:{order:Order;api:Api}) {
  const [open,toggle] = useState(false)
  return <div><button className="plain" aria-expanded={open} onClick={()=>toggle(!open)}>
    Request {order.id} <Icon name="down"/></button>
    {open && <Read key={order.id+':'+order.version} load={s=>api.order(order.id,s)}>
      {item=>item.id===order.id && item.version===order.version && item.siteId===order.siteId ?
        <dl><dt>Requested</dt><dd>{time(item.queuedAt)}</dd>
          <dt>Priority</dt><dd>{item.urgency}</dd>
          {item.reason && <><dt>Reason</dt><dd>{item.reason}</dd></>}
        </dl> : <Notice warn>Request changed. Refresh the board.</Notice>}
    </Read>}
  </div>
}

export function TripDetails({trip,api}:{trip:TripView;api:Api}) {
  const [open,toggle] = useState(false)
  return <div><button className="plain" aria-expanded={open} onClick={()=>toggle(!open)}>
    Check trip record <Icon name="down"/></button>
    {open && <Read key={trip.id+':'+trip.version} load={s=>api.trip(trip.id,s)}>
      {item=>item.id===trip.id && item.version===trip.version && item.routeRevision===trip.routeRevision ?
        <dl><dt>Request</dt><dd>{item.orderId}</dd><dt>Record version</dt><dd>{item.version}</dd></dl> :
        <Notice warn>Trip changed. Stop and refresh the board.</Notice>}
    </Read>}
  </div>
}

export function History({id,api}:{id:string;api:Api}) {
  const [cursor,page] = useState<string[]>([])
  const [revision,reload]=useState(0)
  function go(next:string[]) {
    page(next)
    document.getElementById('activity')?.focus()
  }
  return <>
    <div className="row"><span role="status">Page {cursor.length+1}</span>
      <button onClick={()=>reload(n=>n+1)}>Refresh events</button></div>
    <Read key={revision+':'+cursor.length} load={s=>api.events(id,s,cursor.at(-1))}>
      {(data:Timeline)=><>
        {data.items.length===0 && <Empty>No events recorded yet.</Empty>}
        {data.items.map(e=><div className="event" key={e.eventId}>
          <small>{time(e.at)} · {e.role}</small>
          <strong>{e.op} · Route {e.routeRevision} · {e.quantity} blankets</strong>
          {e.reason && <p>{e.reason}</p>}<code>{e.eventId}</code>
        </div>)}
        <div className="row">{cursor.length>0 && <button onClick={()=>go(cursor.slice(0,-1))}>Previous</button>}
          {data.nextCursor && !cursor.includes(data.nextCursor) &&
            <button onClick={()=>go([...cursor,data.nextCursor!])}>Next events</button>}</div>
      </>}
    </Read>
  </>
}
