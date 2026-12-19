import { useEffect, useRef, useState } from 'react'
import type { Board } from '../../shared/contract'
import type { Api } from './api'
import type { Me } from './model'
import { closed } from './model'

type Snapshot = { board: Board; me: Me; refreshed: number; generation:number }
export function useBoard(api: Api, simulated: boolean) {
  const [snapshot,setSnapshot] = useState<Snapshot>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(true)
  const [tick,setTick] = useState(Date.now)
  const [attempt,retry] = useState(0)
  const [lost,setLost] = useState(false)
  const lastSlot = useRef<string | undefined>(undefined)
  const [offers,setOffers] = useState<string[]>([])
  const lastOffers = useRef<string[] | undefined>(undefined)
  useEffect(() => {
    const clock = setInterval(() => setTick(Date.now()),1000)
    return () => clearInterval(clock)
  }, [])
  useEffect(() => {
    let timer: number
    let request: AbortController | undefined
    function cancel() {
      request?.abort()
      window.clearTimeout(timer)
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
      let delay = 10000
      try {
        const me = await api.me(signal)
        if (signal.aborted) return
        if (!['WAREHOUSE','VOLUNTEER','SHELTER'].includes(me.role) || !me.actorRef ||
            (me.role === 'SHELTER' && !me.siteId)) throw new Error('Membership unavailable.')
        setSnapshot(prev => prev?.me.actorRef === me.actorRef && prev.me.role === me.role &&
          prev.me.siteId === me.siteId ? prev : undefined)
        const board = await api.board(signal)
        if (signal.aborted) return
        if (me.role !== board.role || !Number.isFinite(Date.parse(board.serverTime)) ||
            !Array.isArray(board.trips) || !Array.isArray(board.orders) ||
            (me.role === 'WAREHOUSE' && !board.wh)) {
          setSnapshot(undefined)
          throw new Error('Board unavailable for this account.')
        }
        if (board.trips.some(t => !closed(t))) delay = 5000
        if (lastSlot.current && lastSlot.current !== board.slotTripId) setLost(true)
        lastSlot.current = board.slotTripId
        const ids=board.role==='VOLUNTEER' && !board.paused && !board.slotTripId ?
          board.trips.filter(t=>t.state==='RESERVED' && Date.parse(t.receiveBy)>Date.parse(board.serverTime)).map(t=>t.id) : []
        const previous=lastOffers.current
        if (previous) setOffers(current=>ids.filter(id=>!previous.includes(id) || current.includes(id)))
        lastOffers.current=ids
        setSnapshot({me,board,refreshed:Date.now(),generation:attempt})
        setTick(Date.now())
        setError('')
      } catch (err) {
        if (!signal.aborted) setError(err instanceof Error ? err.message : 'Refresh failed.')
      } finally {
        if (!signal.aborted) {
          setBusy(false)
          timer = window.setTimeout(refresh,delay)
        }
      }
    }
    void refresh()
    const events = ['focus','online','offline','pageshow']
    events.forEach(event => window.addEventListener(event, refresh))
    document.addEventListener('visibilitychange',refresh)
    return () => {
      cancel()
      events.forEach(event => window.removeEventListener(event,refresh))
      document.removeEventListener('visibilitychange',refresh)
    }
  }, [api,attempt])
  const age = snapshot ? Math.max(0,tick-snapshot.refreshed) : Infinity
  const fresh = snapshot?.generation===attempt && !error && age <= 15000 && navigator.onLine && !document.hidden
  const now = snapshot ? Date.parse(snapshot.board.serverTime) + (simulated ? 0 : age) : tick
  return {snapshot,busy,error,now,age,fresh,refresh:() => retry(n=>n+1),lost,dismiss:()=>setLost(false),
    offers,clearOffers:()=>setOffers([])}
}
