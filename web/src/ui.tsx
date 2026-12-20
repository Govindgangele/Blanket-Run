import type { ReactNode } from 'react'
import type { TripView, Board } from '../../shared/contract'
import { iconPaths } from './icons'
import { alert, canNavigate, closed, deadline, expired, guidance, labels, pendingAck, remaining, time } from './model'
import winter from './winter.png'

export function Icon({name,size=18}:{name:keyof typeof iconPaths;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={name==='logo'?2.3:1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={iconPaths[name]}/></svg>
}
export function Brand() {
  return <div className="brand"><Icon name="logo" size={30}/>Blanket Run</div>
}
export function Status({state}:{state:keyof typeof labels}) {
  return <span className={'status '+state}>{labels[state]}</span>
}
export function Notice({children,warn=false}:{children:ReactNode;warn?:boolean}) {
  return <div className={warn?'notice warn':'notice'}><Icon name={warn?'warn':'list'}/><div>{children}</div></div>
}
export function Empty({children}:{children:ReactNode}) {
  return <p className="empty">{children}</p>
}
export type Context = {board:Board; now:number; fresh:boolean}

export function TripCard({trip:t,context,children}:{trip:TripView;context:Context;children?:ReactNode}) {
  const {board,now,fresh} = context
  const returning = t.state === 'RETURNING' || t.state === 'RETURNED'
  const precise = canNavigate(board,t,now,fresh)
  const driver = board.role === 'VOLUNTEER'
  const hold = t.state === 'CLAIMED' && deadline(t)>now
  return <article className="card trip" id="detail" tabIndex={-1}>
    <div className="row pad"><h2>Trip <code>{t.id}</code></h2><Status state={t.state}/></div>
    <img className="winter" src={winter} alt=""/>
    <div className="pad stack">
      <div>
        <div className="eyebrow">{returning?'Returning to':'Destination'} · Route {t.routeRevision}</div>
        <h2 className="place">{returning?t.originName:t.destinationName}</h2>
        <p>{returning?t.originArea:t.area}{t.estimatedKm != null && !returning && ' · '+t.estimatedKm+' km'}</p>
      </div>
      <div className="facts">
        <div><Icon name="box"/><strong>{t.quantity} blankets</strong></div>
        {board.role==='WAREHOUSE' ? <div><Icon name="person"/>{t.driverRef?'Driver '+t.driverRef:'No driver'}</div> :
          !returning && <div><Icon name="time"/>By {time(t.receiveBy)}</div>}
      </div>
      {!fresh && !closed(t) ? <Notice warn>Stop and refresh before moving this load.</Notice> :
        <Notice warn={alert(t,now) || t.state==='VOID'}>
          {t.state==='REVIEW' && driver && <strong>Stop and review</strong>}
          {t.issue && <strong>{t.issue}</strong>}
          {guidance(t,now,board.paused,board.role)}
        </Notice>}
      <dl>
        {!returning && <><dt>Pickup</dt><dd>{t.originName} · {t.originArea}</dd></>}
        {board.role==='WAREHOUSE' && !returning && <><dt>Receive by</dt><dd>{time(t.receiveBy)}</dd></>}
        {t.state==='CLAIMED' && <><dt>Pickup hold</dt><dd>{hold?remaining(deadline(t)-now)+' left':'Expired'}</dd></>}
        {(t.state==='IN_TRANSIT'||t.state==='REVIEW') && <><dt>Route {t.routeRevision}</dt>
          <dd>{pendingAck(t)||t.ackRouteRevision!==t.routeRevision?'Awaiting acknowledgment':'Acknowledged'}</dd></>}
        {precise && <>
          {t.state==='CLAIMED' || returning ? <><dt>Warehouse</dt><dd>{t.pickupAddress || 'Ask dispatch'}</dd></> :
            <><dt>Deliver to</dt><dd>{t.address || 'Ask dispatch'}</dd></>}
        </>}
        {driver && fresh && t.id===board.slotTripId && !closed(t) && !expired(t,now) && t.contact &&
          (precise || ['IN_TRANSIT','REVIEW'].includes(t.state)) &&
          <><dt>Dispatch</dt><dd>{/^\+?[\d ()-]{6,25}$/.test(t.contact) ?
            <a className="phone" href={'tel:'+t.contact.replace(/[^\d+]/g,'')}><Icon name="phone"/>{t.contact}</a> :
            t.contact}</dd></>}
      </dl>
      {driver && !precise && !closed(t) && <small>Directions hidden until the trip is cleared to proceed.</small>}
      {children}
    </div>
  </article>
}
