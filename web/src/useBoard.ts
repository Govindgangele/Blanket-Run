import { useEffect, useRef, useState } from 'react'
import type { Board } from '../../shared/contract'
import { InvalidResponse, type Api } from './api'
import type { Me } from './model'
import { closed, deadline } from './model'
import { membership, scopedBoard } from './projections'

type Snapshot = { board: Board; me: Me; refreshed: number; generation:number }
export function useBoard(api: Api, simulated: boolean) {
  const [snapshot,setSnapshot] = useState<Snapshot>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(true)
  const [tick,setTick] = useState(Date.now)
  const [attempt,retry] = useState(0)
  const [lost,setLost] = useState(false)
  const lastSlot = useRef<string | undefined>(undefined)
  const owner = useRef<string | undefined>(undefined)
  const interval = useRef(10000)
  const [offers,setOffers] = useState<string[]>([])
  const lastOffers = useRef<string[] | undefined>(undefined)
  useEffect(() => {
    const clock = setInterval(() => setTick(Date.now()),1000)
    return () => clearInterval(clock)
  }, [])
  useEffect(()=>{
    if (!snapshot || simulated) return
    const {board,refreshed}=snapshot
    const holder=board.trips.find(t=>t.id===board.slotTripId)
    // The next whole-second tick can fall after a hold expires.
    const cutoff=holder && holder.state!=='RETURNING' ? deadline(holder)-Date.parse(board.serverTime) : Infinity
    const elapsed=Date.now()-refreshed
    const timers=[15001,cutoff].filter(ms=>ms>elapsed && ms<=15001)
      .map(ms=>window.setTimeout(()=>setTick(Date.now()),ms-elapsed))
    return ()=>timers.forEach(timer=>window.clearTimeout(timer))
  },[snapshot,simulated])
  useEffect(() => {
    let timer: number
    let request: AbortController | undefined
    function cancel() {
      request?.abort()
      window.clearTimeout(timer)
    }
    function reset() {
      setSnapshot(undefined)
      lastSlot.current=undefined
      lastOffers.current=undefined
      owner.current=undefined
      setLost(false)
      setOffers([])
    }
    async function refresh() {
      cancel()
      if (document.hidden || !navigator.onLine) {
        setError(navigator.onLine ? 'Checking the latest board…' : 'Offline. Reconnect to refresh.')
        setBusy(false)
        return
      }
      const {signal} = request = new AbortController()
      setBusy(true)
      const started=Date.now()
      try {
        const me = await api.me(signal)
        if (signal.aborted) return
        if (!membership(me)) throw new InvalidResponse('Membership unavailable. Check with dispatch.')
        const identity=JSON.stringify([me.role,me.actorRef,me.siteId])
        if (owner.current!==identity) reset()
        owner.current=identity
        // Count the board round trip against the deadline and freshness budget.
        const refreshed=Date.now()
        const board = await api.board(signal)
        if (signal.aborted) return
        if (!scopedBoard(board,me)) throw new InvalidResponse('Board unavailable for this account. Check with dispatch.')
        interval.current=board.trips.some(t=>!closed(t)) ? 5000 : 10000
        if (lastSlot.current && lastSlot.current !== board.slotTripId) setLost(true)
        lastSlot.current = board.slotTripId
        const ids=board.role==='VOLUNTEER' && !board.paused && !board.slotTripId ?
          board.trips.filter(t=>t.state==='RESERVED' && Date.parse(t.receiveBy)>Date.parse(board.serverTime)).map(t=>t.id) : []
        const previous=lastOffers.current
        if (previous) setOffers(current=>ids.filter(id=>!previous.includes(id) || current.includes(id)))
        lastOffers.current=ids
        setSnapshot({me,board,refreshed,generation:attempt})
        setTick(Date.now())
        setError('')
      } catch (err) {
        if (signal.aborted) return
        if (err instanceof InvalidResponse) reset()
        setError(err instanceof Error ? err.message : 'Refresh failed.')
      } finally {
        if (!signal.aborted) {
          setBusy(false)
          timer = window.setTimeout(refresh,Math.max(1000,interval.current-(Date.now()-started)))
        }
      }
    }
    function recheck() {
      setTick(Date.now())
      setError('Checking the latest board…')
      void refresh()
    }
    void refresh()
    const events = ['focus','online','offline','pageshow']
    events.forEach(event => window.addEventListener(event,recheck))
    document.addEventListener('visibilitychange',recheck)
    return () => {
      cancel()
      events.forEach(event => window.removeEventListener(event,recheck))
      document.removeEventListener('visibilitychange',recheck)
    }
  }, [api,attempt])
  const age = snapshot && tick>=snapshot.refreshed ? tick-snapshot.refreshed : Infinity
  const fresh = snapshot?.generation===attempt && !error && age <= 15000 && navigator.onLine && !document.hidden
  const now = snapshot ? Date.parse(snapshot.board.serverTime) + (simulated ? 0 : age) : tick
  return {snapshot,busy,error,now,age,fresh,refresh:() => retry(n=>n+1),lost,dismiss:()=>setLost(false),
    offers,clearOffers:()=>setOffers([])}
}
