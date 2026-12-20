import type { RouteTask } from './routes'
import type { Mutation } from './commands'
import { time } from './model'
import { Notice } from './ui'

export function RouteContext({task}:{task:RouteTask}) {
  const t=task.route
  const back=t.state==='RETURNING' || task.op==='start-return'
  return <div className="task-info">
    <div className="eyebrow">Trip <code>{t.id}</code> · Route {t.routeRevision}</div>
    <h3>{back?t.originName:t.destinationName} · {t.quantity} blankets</h3>
    <p>{back?t.originArea:t.area+' · Receive by '+time(t.receiveBy)+' IST'}</p>
    {task.op==='reroute' && <div className="new-stop">
      <div className="eyebrow">Proposed destination</div>
      <h3>{task.order.siteId} · {task.order.quantity} blankets</h3>
      <p>Request {task.order.id} · By {time(task.order.receiveBy)} IST</p>
    </div>}
  </div>
}

function Check({name,text}:{name:string;text:string}) {
  return <label className="capacity"><input type="checkbox" required name={name}/>{text}</label>
}

export function RouteFields({task}:{task:RouteTask}) {
  const {op,route:t}=task
  if (op==='acknowledge') return <div className="stack">
    <Notice warn>Stop safely. Check the current destination and deadline. Keep the same load and label.</Notice>
    <Check name="stopped" text={'I am stopped and accept route '+t.routeRevision+' to '+t.destinationName+'.'}/>
  </div>
  if (op==='receive' || op==='confirm-return') return <div className="stack">
    <p>Check the physical label and count every usable blanket together. Enter zero if none are usable.</p>
    <label>Physical trip label<input name="label" required maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
    <label>Usable blankets counted<input name="countedQuantity" required inputMode="numeric" autoComplete="off"/></label>
    <label className="capacity"><input type="checkbox" name="damaged"/>The load includes damaged blankets.</label>
    <small>A different count or damage opens a report for confirmation. No stock is credited.</small>
  </div>

  return <div className="stack">
    {op==='report' && <Notice warn>{t.state==='RETURNING' ?
      'Keep the load separate. A return incident blocks check-in until staff reconcile it.' :
      'Stop the handoff. The driver keeps the load while dispatch reviews the issue.'}</Notice>}
    {op==='resume' && <>
      <Check name="intact" text={'The driver confirmed all '+t.quantity+' blankets are intact.'}/>
      <Check name="agreement" text={t.destinationName+' agreed to receive the full load before cutoff.'}/>
    </>}
    {op==='reroute' && <Check name="agreement"
      text={'I contacted '+task.order.siteId+' and confirmed capacity for all '+t.quantity+' blankets before cutoff.'}/>}
    {op==='start-return' && <Notice warn>Cancel the current request and direct the driver back to the warehouse. Count the load separately on arrival.</Notice>}
    <label>{op==='resume'?'How was the issue resolved?':'Reason'}
      <textarea name="reason" required rows={3} maxLength={160} placeholder="Brief operational reason. No personal details."/>
    </label>
  </div>
}

export function RouteReview({command:c,task}:{command:Mutation;task:RouteTask}) {
  if (c.op==='report' && task.op!=='report') return <Notice warn>
    <strong>Stop the handoff · Report discrepancy</strong>
    {task.op==='confirm-return'?'No blankets will be restocked.':'No delivery receipt will be issued.'}
    {' '}Keep the load with the driver and contact dispatch.
  </Notice>
  if (c.op==='receive' || c.op==='confirm-return') return <Notice>
    <strong>{c.body.countedQuantity} usable blankets counted</strong>
    {c.op==='receive'?'Confirm physical receipt at this shelter.':'Confirm the entire load is back at the warehouse.'}
  </Notice>
  if (c.op==='resume' || c.op==='reroute') return <Notice>
    {c.op==='reroute' && 'The previous request will close. '}The driver must acknowledge the new route before delivery.
  </Notice>
  return null
}
