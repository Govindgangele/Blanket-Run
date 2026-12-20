import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Board } from '../../shared/contract'
import type { Api } from './api'
import { commandQueue, names, tooOld, type Intent, type Mutation, type Outcome } from './commands'
import { blocked, inputTime, prepare, title, type Task } from './forms'
import { deadline, remaining, time, type Me } from './model'
import { Notice } from './ui'
import { RouteContext, RouteFields, RouteReview } from './RouteForm'

type Props = { api:Api; board:Board; me:Me; fresh:boolean; now:number; refreshed:number; refresh:()=>void
  practice?:(command:Mutation)=>void; children:ReactNode }

const Controls=createContext<{open:(task:Task)=>void; disabled:boolean}>({open:()=>{},disabled:true})
export function useActionLock() {
  return useContext(Controls).disabled
}
export function Action({task,primary=false}:{task:Task;primary?:boolean}) {
  const {open,disabled}=useContext(Controls)
  return <button className={primary?'primary':''} disabled={disabled} onClick={()=>open(task)}>{title(task)}</button>
}

function storageFor(api:Api,me:Me) {
  try {
    if (!api.scope) return
    const queue=commandQueue(window.sessionStorage, [api.scope,me.role,me.siteId,me.actorRef].join(':'))
    return {queue,prior:queue.pending()}
  } catch { return }
}

export function Actions({api,board,me,fresh,now,refreshed,refresh,practice,children}:Props) {
  const [storage]=useState(()=>storageFor(api,me))
  const [pending,setPending]=useState<Intent|undefined>(storage?.prior)
  const [outcome,setOutcome]=useState<Outcome>()
  const [task,open]=useState<Task>()
  const [busy,sending]=useState(false)
  const [failure,fail]=useState('')
  const [confirmClear,ask]=useState(false)
  const request=useRef<AbortController | undefined>(undefined)
  const banner=useRef<HTMLDivElement>(null)
  useEffect(()=>()=>request.current?.abort(),[])
  const clock=()=>practice ? now : Date.parse(board.serverTime)+Math.max(0,Date.now()-refreshed)
  const accessible=()=>fresh && !document.hidden && navigator.onLine &&
    (!!practice || (Date.now()>=refreshed && clock()-Date.parse(board.serverTime)<=15000))
  const latest=useRef({accessible,board,clock})
  useLayoutEffect(()=>{latest.current={accessible,board,clock}})
  const locked=!!pending || busy || !fresh || (!storage && !practice) || !!failure

  async function dispatch(command?:Mutation) {
    if (request.current || !accessible()) return
    open(undefined)
    if (practice && command) { practice(command); return }
    if (!storage) return
    const controller=new AbortController()
    request.current=controller
    sending(true)
    ask(false)
    setOutcome(undefined)
    requestAnimationFrame(()=>banner.current?.focus())
    try {
      // A poll or deadline can invalidate the reviewed action while a token renews.
      const ready=()=>{
        const current=latest.current
        if (!accessible() || !current.accessible()) return false
        // A manual recovery may be looking up an already committed receipt.
        if (!command) return true
        const now=current.clock()
        return !!task && !blocked(task,current.board,now,me.siteId) &&
          (!('receiveBy' in command.body) || Date.parse(command.body.receiveBy)>now)
      }
      const next=await storage.queue.run(command,(intent,signal)=>api.send(intent,signal,ready),controller.signal,clock)
      if (controller.signal.aborted) return
      setOutcome(next)
      setPending(storage.queue.pending())
    } catch {
      fail('Request recovery unavailable. Keep this tab open and verify the last action with dispatch.')
    } finally {
      request.current=undefined
      if (!controller.signal.aborted) {
        sending(false)
        refresh()
        requestAnimationFrame(()=>banner.current?.focus())
      }
    }
  }

  const investigate=pending && (pending.blocked || tooOld(pending,now) || outcome?.kind==='investigate')
  return <Controls.Provider value={{disabled:locked,open}}>
    {(!storage && !practice || failure) && <Notice warn>{failure || 'Recovery storage unavailable. Enable tab storage to make changes.'}</Notice>}
    {(busy || pending || outcome) && <div className="feedback" tabIndex={-1} ref={banner} role="status">
      <Notice warn={!busy && outcome?.kind!=='confirmed'}>
        {busy ? <strong>Checking status… Keep this tab open.</strong> :
          outcome?.kind==='confirmed' ? <Receipt outcome={outcome}/> :
            <strong>{outcome?.message ?? 'Checking status. A previous request is still unresolved.'}</strong>}
        {!busy && pending && <>
          <p>{names[pending.command.op]} · {time(new Date(pending.created).toISOString())} IST</p>
          <Summary command={pending.command}/>
          {investigate ? <p>Replay blocked. Ask dispatch to verify the outcome.</p> :
            <button className="primary" disabled={!fresh} onClick={()=>void dispatch()}>Retry same request</button>}
          {confirmClear ? <>
            <p>Only clear this request after checking the actual record with dispatch. Clearing does not undo it.</p>
            <button disabled={!fresh} onClick={()=>{
              try { storage?.queue.clear(pending) }
              catch { fail('Cannot clear the request. Check tab storage and verify with dispatch.'); return }
              setPending(undefined)
              setOutcome(undefined)
              ask(false)
              refresh()
            }}>I verified the outcome</button>
            <button onClick={()=>ask(false)}>Keep pending</button>
          </> : <button className="plain" onClick={()=>ask(true)}>Resolve with dispatch</button>}
        </>}
        {!busy && !pending && <button className="plain" onClick={()=>setOutcome(undefined)}>Dismiss</button>}
      </Notice>
    </div>}
    {children}
    {task && <Editor task={task} board={board} siteId={me.siteId} clock={clock} accessible={accessible}
      submit={dispatch} close={()=>open(undefined)} practice={!!practice}/>}
  </Controls.Provider>
}

function Receipt({outcome}:{outcome:Extract<Outcome,{kind:'confirmed'}>}) {
  const r=outcome.result
  const command=outcome.command
  if (command.op==='receive' || command.op==='confirm-return') return <div className="receipt">
    <strong>{command.op==='receive'?'Delivery receipt':'Return receipt'} · {command.body.countedQuantity} blankets</strong>
    <dl><dt>Trip</dt><dd>{command.id}</dd><dt>Route</dt><dd>{command.body.expectedRouteRevision}</dd>
      <dt>Receipt ID</dt><dd>{r.eventId}</dd><dt>Confirmed</dt><dd>{time(r.serverTime)} IST</dd></dl>
    <small>Keep the receipt ID for your records.</small>
  </div>
  return <>
    <strong>{names[r.op as Mutation['op']]} confirmed · {r.resourceId}</strong>
    {r.tripIds && Object.entries(r.tripIds).map(([id,t])=><p key={id}>Request {id} → Trip {t}</p>)}
    <small>Event <code>{r.eventId}</code> · {time(r.serverTime)} IST</small>
    {r.op==='stock' && <p>Review waiting requests for a new allocation.</p>}
    {r.op==='pickup' && <p>Verify the refreshed trip and driver before handing over the load.</p>}
    {r.op==='report' && <p>Handoff stopped. Keep the load together until dispatch resolves the issue.</p>}
    {(r.op==='resume' || r.op==='reroute') && <p>Wait for the driver to acknowledge the new route.</p>}
    {r.op==='start-return' && <p>The blankets remain out until the warehouse checks them in.</p>}
  </>
}

type EditorProps = {task:Task; board:Board; siteId?:string; clock:()=>number; accessible:()=>boolean;
  submit:(command:Mutation)=>void; close:()=>void; practice:boolean}

function Editor({task,board,siteId,clock,accessible,submit,close,practice}:EditorProps) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [review,setReview]=useState<Mutation>()
  const [error,setError]=useState('')
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    const element=dialog.current!
    const trigger=document.activeElement
    element.showModal()
    return ()=>{
      element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected && !trigger.matches(':disabled')) trigger.focus()
      else document.querySelector('main')?.focus({preventScroll:true})
    }
  },[])
  useEffect(()=>{heading.current?.focus()},[review])
  const check=()=>!accessible() ? 'Refresh the board before continuing.' : blocked(task,board,clock(),siteId)
  const warning=check()
  const discrepancy=review?.op==='report' && task.op!=='report'
  const outdated='route' in task && !!blocked(task,board,clock(),siteId)
  return <dialog ref={dialog} aria-labelledby="action-heading" onCancel={close}>
    <div className="row">
      <h2 id="action-heading" tabIndex={-1} ref={heading}>{outdated?'Action unavailable':
        discrepancy?'Review incident report':(review?'Review · ':'')+title(task)}</h2>
      <button type="button" onClick={close} aria-label="Close dialog">×</button>
    </div>
    {practice && <small>Practice only · No changes will be saved.</small>}
    <form onChange={()=>setError('')} onSubmit={event=>{
      event.preventDefault()
      try {
        const reason=check()
        if (reason) throw Error(reason)
        const command=prepare(task,new FormData(event.currentTarget),clock())
        if (!review) { setReview(command); setError(''); return }
        if (JSON.stringify(command)!==JSON.stringify(review)) throw Error('Details changed. Go back and review again.')
        submit(review)
      } catch (e) {setError((e as Error).message)}
    }}>
      {!outdated && <>
      {'route' in task && <RouteContext task={task}/>}
      {'trip' in task && <div className="task-info">
        <strong>{task.trip.quantity} blankets · Trip {task.trip.id}</strong>
        <p>{task.trip.originArea} → {task.trip.area} · By {time(task.trip.receiveBy)} IST</p>
        {task.trip.state==='CLAIMED' && deadline(task.trip)>clock() &&
          <p>Pickup hold · {remaining(deadline(task.trip)-clock())} left</p>}
      </div>}
      {task.op==='allocate' && <>
        <Notice>Reserve these complete orders together in this order.
          <strong>{remaining(task.until-clock())} left to approve</strong></Notice>
        <ol className="winners">{task.preview.winners.map(id=>{
          const o=task.orders.find(order=>order.id===id)
          return <li key={id}>{o?.siteId} · {o?.quantity} blankets · Request {id}</li>
        })}</ol>
        <b>{task.preview.remainingAvailable} available after allocation</b>
      </>}
      <div hidden={!!review}>{'route' in task ? <RouteFields task={task}/> : <Fields task={task}/>}</div>
      {review && 'route' in task && <RouteReview command={review} task={task}/>}
      {review && <Summary command={review}/>}
      {review && task.op==='cancelOrder' && <Notice warn>Cancel all {task.order.quantity} blankets
        {task.order.tripId && ' and void trip '+task.order.tripId}?</Notice>}
      </>}
      {(warning || error) && <div role="alert"><Notice warn>{warning || error}</Notice></div>}
      <div className="buttons">
        {review && !outdated && <button type="button" onClick={()=>{setReview(undefined);setError('')}}>Back</button>}
        <button className="primary" disabled={!!warning} type="submit">
          {discrepancy ? (practice?'Practice report':'Send report') :
            review ? (practice?'Confirm practice':'Confirm') : 'Review details'}
        </button>
      </div>
    </form>
  </dialog>
}

function Fields({task}:{task:Task}) {
  const order='order' in task ? task.order : undefined
  const [urgent,setUrgent]=useState(order?.urgency==='URGENT')
  const [correction,setCorrection]=useState(false)
  const editing=task.op==='createOrder' || task.op==='editOrder'
  if (task.op==='allocate') return null
  if (task.op==='claim') return <div className="stack">
    <p>Collect within 15 minutes or before the receiving cutoff, whichever is earlier. You can hold one trip at a time.</p>
    <label className="capacity"><input name="capacity" type="checkbox" required/>
      I can carry all {task.trip.quantity} blankets in one trip.</label>
  </div>
  if (task.op==='unclaim') return <Notice warn>Give up this trip before pickup. The blankets stay reserved for this shelter.</Notice>
  if (task.op==='pickup') return <div className="stack">
    <Notice>Read the label and the volunteer’s driver reference at the gate. Wait for confirmation before handing over the load.</Notice>
    <label>Physical trip label<input required autoComplete="off" autoCapitalize="none" name="label" spellCheck={false} maxLength={64}/></label>
    <label>Driver reference<input required autoComplete="off" autoCapitalize="none" name="driverRef" spellCheck={false} maxLength={64}/></label>
  </div>
  return <div className="stack">
    {task.op==='release' && <Notice warn>Void this trip and free any assigned driver. The request returns to the queue with its original waiting time.</Notice>}
    {task.op==='stock' && <>
      <p>{task.wh.onHand} on hand · {task.wh.reserved} reserved</p>
      <label>Entry type<select name="kind" onChange={e=>setCorrection(e.target.value==='CORRECTION')}>
        <option value="INTAKE">Donation intake</option><option value="CORRECTION">Count correction</option>
      </select></label>
      <label>{correction?'Change in blankets (positive or negative)':'Blankets received'}
        <input name="delta" required inputMode={correction?'text':'numeric'} placeholder={correction?'e.g. -2':'e.g. 20'}/></label>
      <label>Unique reference<input name="reference" required maxLength={64} placeholder="Receipt or correction ID"/></label>
    </>}
    {task.op==='pause' && <p>{task.wh.paused?'Allow new allocations, claims and pickups again.' :
      'Block new allocations, claims and pickups. Drivers already carrying blankets can still complete their trips.'}</p>}
    {editing && <>
      {order && <small>Changing quantity or priority resets your queue time. A cutoff-only edit keeps it.</small>}
      <label>Blankets needed<input name="quantity" inputMode="numeric" required placeholder="1 to 500" defaultValue={order?.quantity}/></label>
      <label>Receive by (IST)<input name="receiveBy" type="datetime-local" step="any" required
        defaultValue={order && inputTime(order.receiveBy)}/></label>
      <label>Priority<select name="urgency" defaultValue={order?.urgency} onChange={e=>setUrgent(e.target.value==='URGENT')}>
        <option value="STANDARD">Standard</option><option value="URGENT">Urgent</option>
      </select></label>
    </>}
    {task.op==='cancelOrder' && <Notice warn>Close request {task.order.id} for {task.order.quantity} blankets.
      {task.order.tripId && ' This also voids the trip and releases its reservation and driver.'}</Notice>}
    <label>Reason{editing && !urgent?' (optional)':''}<textarea name="reason" maxLength={160} rows={3}
      required={!editing || urgent} defaultValue={editing?order?.reason:''} placeholder="Brief operational reason. No personal details."/></label>
  </div>
}

function Summary({command:c}:{command:Mutation}) {
  return <dl className="summary">
    <dt>Action</dt><dd>{names[c.op]}</dd>
    {'id' in c && <><dt>Record</dt><dd>{c.id}</dd></>}
    {'expectedRouteRevision' in c.body && <><dt>Route</dt><dd>{c.body.expectedRouteRevision}</dd></>}
    {c.op==='reroute' && <><dt>New request</dt><dd>{c.body.orderId}</dd></>}
    {'countedQuantity' in c.body && <><dt>Label</dt><dd>{c.body.label}</dd><dt>Counted</dt><dd>{c.body.countedQuantity}</dd></>}
    {c.op==='stock' && <><dt>{c.body.kind==='INTAKE'?'Intake':'Correction'}</dt><dd>{c.body.delta>0?'+':''}{c.body.delta} blankets</dd>
      <dt>Reference</dt><dd>{c.body.reference}</dd></>}
    {c.op==='pause' && <><dt>Dispatch</dt><dd>{c.body.paused?'Pause':'Resume'}</dd></>}
    {c.op==='allocate' && <><dt>Requests</dt><dd>{c.body.winners.join(' → ')}</dd></>}
    {c.op==='pickup' && <><dt>Label</dt><dd>{c.body.label}</dd><dt>Driver</dt><dd>{c.body.driverRef}</dd></>}
    {'quantity' in c.body && <><dt>Blankets</dt><dd>{c.body.quantity}</dd><dt>Priority</dt><dd>{c.body.urgency}</dd>
      <dt>Receive by</dt><dd>{time(c.body.receiveBy)} IST</dd></>}
    {'reason' in c.body && c.body.reason && <><dt>Reason</dt><dd>{c.body.reason}</dd></>}
  </dl>
}
