import { useEffect, useState, type ReactNode } from 'react'
import type { Board, Order, TripView } from '../../shared/contract'
import type { Api } from './api'
import { expired, filters, findTrips, linkedTrip, time, volunteer, type Filter } from './model'
import { useBoard } from './useBoard'
import { Brand, Empty, Icon, Notice, Status, TripCard, type Context } from './ui'
import { History, OrderDetails, Read, TripDetails } from './Reads'
import { Action, Actions, useActionLock } from './Actions'
import { blocked, canCancel } from './forms'
import type { Mutation } from './commands'
import { Allocation } from './Allocation'

type Page = Context & {api:Api; example?:string}
const titles = {WAREHOUSE:'Dispatch board',VOLUNTEER:'My trip',SHELTER:'My requests'}
const homes = {WAREHOUSE:'dispatch',VOLUNTEER:'volunteer',SHELTER:'shelter'}

export function Console({api,example,controls,logout,practice,feedback}:{
  api:Api; example?:string; controls?:ReactNode; logout?:()=>void
  practice?:(command:Mutation)=>void; feedback?:ReactNode
}) {
  const {snapshot,busy,error,age,fresh,now,refresh,lost,dismiss,offers,clearOffers} = useBoard(api,!!example)
  const role = snapshot?.me.role
  const [section,setSection] = useState(location.hash.slice(1))
  const links = role==='WAREHOUSE' ? ['Dispatch','Trips','Requests','Inventory','Activity'] : []
  useEffect(()=>{
    if (!role) return
    function navigate() {
      if (!role) return
      const target = location.hash.slice(1)
      const valid = role==='WAREHOUSE' && ['trips','requests','inventory','activity','allocation'].includes(target)
      const id = valid ? target : homes[role]
      if (id!==target) history.replaceState(null,'','#'+id)
      setSection(id)
      if (valid) document.getElementById(id)?.scrollIntoView({block:'start'})
      else window.scrollTo(0,0)
    }
    navigate()
    window.addEventListener('hashchange',navigate)
    return ()=>window.removeEventListener('hashchange',navigate)
  },[role])
  const board = snapshot?.board
  const context = board && {board,api,now,fresh,example}
  return <>
    <header><div className="wrap top">
      <Brand/>
      {links.length>0 && <nav aria-label="Warehouse">{links.map(label=>
        <a key={label} href={'#'+label.toLowerCase()} aria-current={section===label.toLowerCase()?'location':undefined}>{label}</a>)}</nav>}
      <div className="account">{controls || <>
        <span>{snapshot?.me.actorRef}</span><button onClick={logout}>Sign out</button></>}</div>
    </div></header>
    <main className="wrap" id={role && homes[role]}>
      <div className="heading">
        <div><div className="eyebrow">{role?.toLowerCase() || 'Operations'}{snapshot?.me.siteId && ' / '+snapshot.me.siteId}</div>
          <h1>{role?titles[role]:'Blanket Run'}</h1></div>
        <div className="sync">
          <span className={fresh?'ok':''}>{fresh?(import.meta.env.DEV && example && board?'Sample · '+time(board.serverTime):'Updated '+Math.floor(age/1000)+'s ago'):busy?'Refreshing…':'Out of date'} · IST</span>
          <button onClick={refresh} disabled={busy} aria-label="Refresh board"><Icon name="refresh"/>Refresh</button>
        </div>
      </div>
      {!board && !error && <p role="status">Loading your board…</p>}
      {(error || (board && !fresh)) && <div role="alert"><Notice warn>{error || (age>15000?'Data is over 15 seconds old.':'Checking the latest board…')}
        {board && ' Last synced '+Math.floor(age/1000)+'s ago.'}
        {import.meta.env.DEV && example && !board && ' Start npm --prefix web run mock and refresh.'}
        {board && ' Stop handoffs until refreshed.'}</Notice></div>}
      {board?.paused && <Notice warn>Dispatch paused. No new allocations, claims or pickups. Loads already out still need a resolution.</Notice>}
      {lost && role==='VOLUNTEER' && <Notice warn>Your previous assignment is no longer active. Check with dispatch before continuing.
        <button onClick={dismiss}>Dismiss</button></Notice>}
      {offers.length>0 && role==='VOLUNTEER' && fresh && <Notice>New trips available · {offers.join(', ')}
        <button className="plain" onClick={clearOffers}>Dismiss</button></Notice>}
      {feedback}
      {context && snapshot && <Actions key={[role,snapshot.me.actorRef,snapshot.me.siteId].join(':')}
        {...context} me={snapshot.me} refreshed={snapshot.refreshed} refresh={refresh} practice={practice}>
        {role==='WAREHOUSE' && <Warehouse {...context}/>}
        {role==='SHELTER' && <Shelter {...context} siteId={snapshot.me.siteId!}/>}
        {role==='VOLUNTEER' && <Driver {...context} driverRef={snapshot.me.actorRef}/>}
      </Actions>}
    </main>
  </>
}

function Ledger({board}:{board:Board}) {
  const wh = board.wh!
  const values = [
    ['stock','On hand',wh.onHand],['lock','Reserved',wh.reserved],['box','Available',wh.onHand-wh.reserved],
    ['truck','Out',wh.out],['check','Delivered',wh.delivered],
  ] as const
  return <section className="card ledger" id="inventory" aria-label="Blankets in inventory">
    {values.map(([name,label,value])=><div key={label} className={label==='Out' && value>0?'moving':''}>
      <span><Icon name={name}/>{label}</span><strong>{value}</strong></div>)}
  </section>
}

function site(order:Order,board:Board) {
  return board.trips.find(t=>t.destinationId===order.siteId)?.destinationName || order.siteId
}

function RequestRow({order:o,context:p,select}:{order:Order;context:Page;select?:(id:string)=>void}) {
  const trip = linkedTrip(o,p.board.trips)
  return <div className="request">
    <div className="tile"><Icon name="home" size={22}/></div>
    <div className="grow">
      <div className="row"><h3>{site(o,p.board)}</h3><Status state={o.status}/></div>
      <div className="line"><b>{o.quantity} blankets</b> · By {time(o.receiveBy)}</div>
      <small className={o.urgency==='URGENT'?'urgent':''}>{o.urgency==='URGENT'?'Urgent':'Standard'}{o.reason && ' · '+o.reason}</small>
      {['ASSIGNED','WAITING'].includes(o.status) && Date.parse(o.receiveBy)<=p.now && <p>Receiving window closed</p>}
      <div className="row">
        <OrderDetails order={o} api={p.api}/>
        {trip && select && <button className="plain" onClick={()=>select(trip.id)}>{trip.id}<Icon name="arrow"/></button>}
      </div>
    </div>
  </div>
}

function Warehouse(p:Page) {
  const {board,api,now,example,fresh} = p
  const [query,search] = useState('')
  const [filter,filterBy] = useState<Filter>('All')
  const [choice,choose] = useState('')
  const visible = findTrips(board.trips,filter,query,now)
  const selected = visible.find(t=>t.id===choice) || visible[0]
  const waiting = board.orders.filter(o=>o.status==='WAITING')
  const orderName = (id:string) => {
    const order = board.orders.find(o=>o.id===id)
    return order ? site(order,board)+' · '+order.quantity+' blankets' : 'Request '+id
  }
  function select(id:string,clear=false) {
    if (clear) { search(''); filterBy('All') }
    choose(id)
    requestAnimationFrame(()=> {
      const panel = document.getElementById('detail')
      panel?.focus({preventScroll:true})
      panel?.scrollIntoView({block:'nearest'})
    })
  }
  return <>
    <Ledger board={board}/>
    <div className="toolbar">
      {waiting.length>0 && !board.paused && (!import.meta.env.DEV || !example || example==='waiting') &&
        <a className="plain" href="#allocation">Review allocation <Icon name="down"/></a>}
      <Action task={{op:'pause',wh:board.wh!}}/>
      <Action task={{op:'stock',wh:board.wh!}} primary/>
    </div>
    <div className="columns">
      <div className="stack">
        <section className="card" id="trips">
          <div className="row pad"><h2>Trips <small>{visible.length} of {board.trips.length}</small></h2>
            <select aria-label="Trip filter" value={filter} onChange={e=>filterBy(e.target.value as Filter)}>
              {filters.map(f=><option key={f} value={f}>{f==='All'?'All trips':f}</option>)}
            </select></div>
          <div className="search"><input type="search" placeholder="Trip ID, shelter, area or driver" aria-label="Search trips"
            value={query} onChange={e=>search(e.target.value)}/></div>
          {visible.map(t=><TripRow key={t.id} trip={t} active={selected?.id===t.id} select={()=>select(t.id)}/>)}
          {!visible.length && (board.trips.length ? <div className="pad">No matching trips.
            <button className="plain" onClick={()=>{filterBy('All');search('')}}>Clear filters</button></div> :
            <Empty>No dispatches yet. Check the waiting requests below.</Empty>)}
        </section>
        <section className="card" id="requests">
          <div className="row pad"><h2>Shelter requests</h2><small>{waiting.length} waiting</small></div>
          {board.orders.map(o=><RequestRow key={o.id} order={o} context={p} select={id=>select(id,true)}/>)}
          {!board.orders.length && <Empty>No requests on this board.</Empty>}
        </section>
        <section className="card pad stack" id="activity"><h2>Trip activity {selected && <code>{selected.id}</code>}</h2>
          {!selected ? <p>Select a trip to inspect its timeline.</p> : import.meta.env.DEV && example ?
            <p>The sample server does not provide event history.</p> :
            <History key={selected.id+':'+selected.version} id={selected.id} api={api}/>}
        </section>
      </div>
      <aside className="stack" aria-label="Dispatch details">
        {selected && <TripCard key={selected.id} trip={selected} context={p}>
          {!blocked({op:'release',trip:selected},board,now) && <div className="stack">
            {!blocked({op:'pickup',trip:selected},board,now) && <Action task={{op:'pickup',trip:selected}} primary/>}
            <Action task={{op:'release',trip:selected}}/>
          </div>}
          {fresh && selected.state==='REVIEW' && <Read key={selected.version+':'+board.wh!.version}
            load={s=>api.candidates(selected.id,s)}>{data=><div className="suggestion">
              <div className="eyebrow">Next eligible request</div>
              <h3>{data.orderIds.length?orderName(data.orderIds[0]):'No matching request'}</h3>
              <p>Confirm capacity with the shelter before rerouting.</p>
            </div>}</Read>}
          <TripDetails trip={selected} api={api}/>
          <a className="primary" href="#activity">View trip activity <Icon name="arrow"/></a>
        </TripCard>}
        {fresh && waiting.length>0 && !board.paused && (!import.meta.env.DEV || !example || example==='waiting') &&
          <Allocation key={board.wh!.version} board={board} api={api} now={now}/>}
        {!selected && <div className="card pad"><h2>Trip details</h2><p>Choose a matching trip to see the route and load.</p></div>}
      </aside>
    </div>
  </>
}

function TripRow({trip:t,active,select}:{trip:TripView;active:boolean;select:()=>void}) {
  const incoming = t.state==='RETURNING' || t.state==='RETURNED'
  return <button className="triprow" aria-pressed={active} onClick={select}>
    <span className="tile"><Icon name={incoming?'reroute':'truck'} size={22}/></span>
    <span className="grow"><strong>{t.destinationName}</strong>
      <small>{t.id} · {t.quantity} blankets · {incoming?'Incoming':'Outgoing'}</small></span>
    <Status state={t.state}/><Icon name="right"/>
  </button>
}

function Shelter(p:Page & {siteId:string}) {
  const mine = p.board.orders.filter(o=>o.siteId===p.siteId)
  const open = mine.filter(o=>o.status==='ASSIGNED'||o.status==='WAITING')
  const past = mine.filter(o=>!open.includes(o))
  const trip = open.length ? linkedTrip(open[0],p.board.trips) : undefined
  return <div className="columns">
    <div className="stack">{[open,past].map((group,i)=><section className="card" key={i}>
      <h2 className="pad">{i?'Request history':'Current request'}</h2>
      {group.map(o=><RequestRow key={o.id} order={o} context={p}/>)}
      {!group.length && <Empty>{i?'No past requests.':'No open request for this shelter.'}</Empty>}
      {i===0 && <div className="pad buttons">
        {!open.length && <Action task={{op:'createOrder'}} primary/>}
        {open[0]?.status==='WAITING' && Date.parse(open[0].receiveBy)>p.now &&
          <Action task={{op:'editOrder',order:open[0]}} primary/>}
        {open[0] && canCancel(open[0],p.board) && Date.parse(open[0].receiveBy)>p.now &&
          <Action task={{op:'cancelOrder',order:open[0],tripVersion:trip?.version}}/>}
      </div>}
    </section>)}</div>
    {trip && <TripCard trip={trip} context={p}><TripDetails trip={trip} api={p.api}/></TripCard>}
  </div>
}

function Driver(p:Page & {driverRef:string}) {
  const {active,eligible,slot} = volunteer(p.board,p.now)
  const locked=useActionLock()
  return <div className="driver stack">
    {active ? <TripCard trip={active} context={{...p,fresh:p.fresh && !locked}}>
      {!locked && active.state==='CLAIMED' && !expired(active,p.now) && !p.board.paused &&
        <div className="task-info"><div className="eyebrow">Show at pickup</div>
          <strong>Driver <code>{p.driverRef}</code> · Trip <code>{active.id}</code></strong>
        </div>}
      {!blocked({op:'unclaim',trip:active},p.board,p.now) && <Action task={{op:'unclaim',trip:active}}/>}
      {!expired(active,p.now) && p.fresh && !locked && <TripDetails trip={active} api={p.api}/>}
    </TripCard> : <>
      {slot && <Notice>Trip {slot.id} · {slot.state}. No further handoff.</Notice>}
      {!slot && p.board.slotTripId && <Notice warn>Assignment unavailable. Refresh or contact dispatch.</Notice>}
      <section className="card"><h2 className="pad">Available trips</h2>
        {eligible.map(t=><div className="pad stack offer" key={t.id}>
          <div className="row"><code>{t.id}</code><Status state={t.state}/></div>
          <h3>{t.originArea} → {t.area}</h3>
          {t.estimatedKm!=null && <p>Estimated distance · {t.estimatedKm} km</p>}
          <strong>{t.quantity} blankets · By {time(t.receiveBy)}</strong>
          <p>Take only one load you can carry in full. Exact directions are private.</p>
          <Action task={{op:'claim',trip:t}} primary/>
        </div>)}
        {!eligible.length && <Empty>No trips available right now.</Empty>}
      </section>
    </>}
  </div>
}
