import type { Board, Order, Preview, Timeline, TripView } from '../../shared/contract'
import type { Me, Candidates } from './model.ts'
import { wire, WriteHeld, type Intent } from './commands.ts'
import { apiOrigin } from './config.ts'
import { validCandidates, validEvents, validOrder, validPreview, validTrip } from './projections.ts'
export { apiOrigin } from './config.ts'

export class AccessLost extends Error {}
export class InvalidResponse extends Error {}
class ReadFailure extends Error {}
type Source = { origin: string; subject?:string; token: () => Promise<string> } | { fixtureUrl: (path: string) => string }

export function createApi(source: Source, onDenied: () => void) {
  async function request(path:string, signal:AbortSignal, init:RequestInit = {},ready?:()=>boolean) {
    const headers = new Headers(init.headers)
    let url: string
    try {
      if ('token' in source) {
        url = apiOrigin(source.origin) + '/api' + path
        const token = await source.token()
        signal.throwIfAborted()
        if (!token) throw new AccessLost()
        if (ready && !ready()) throw new WriteHeld()
        headers.set('Authorization', 'Bearer ' + token)
      } else url = source.fixtureUrl(path)
      const response = await fetch(url, {
        ...init, headers, cache:'no-store', credentials:'omit', redirect:'error',
        signal:AbortSignal.any([signal, AbortSignal.timeout(9000)]),
      })
      if (response.status === 401 || response.status === 403) throw new AccessLost()
      return response
    } catch (error) {
      if (!signal.aborted && error instanceof AccessLost) onDenied()
      throw error
    }
  }
  async function get<T>(path:string,signal:AbortSignal,valid?:(value:T)=>boolean):Promise<T> {
    try {
      const response=await request(path,signal)
      if (!response.ok) throw new ReadFailure(response.status === 404 ? 'Record unavailable. Refresh the board.' :
        'Could not refresh (' + response.status + '). Try again.')
      const data=await response.json()
      if (!data || (valid && !valid(data))) throw new InvalidResponse()
      return data
    } catch (error) {
      if (signal.aborted) throw error
      if (error instanceof AccessLost) {
        throw new Error('Access changed. Sign in again.')
      }
      if (error instanceof ReadFailure) throw error
      if (error instanceof SyntaxError || error instanceof InvalidResponse)
        throw new InvalidResponse('Unexpected response. Refresh or contact dispatch.')
      throw new Error('Check the connection and try again.')
    }
  }
  const trip = (id:string) => '/trips/' + encodeURIComponent(id)
  return {
    scope: 'token' in source ? apiOrigin(source.origin)+'/'+source.subject : undefined,
    send: async (intent:Intent,signal:AbortSignal,ready?:()=>boolean) => {
      if (!('token' in source)) throw new Error('Read-only fixture')
      const {path,method,body}=wire(intent.command)
      return request(path,signal,{method,body,headers:{
        'Content-Type':'application/json','Idempotency-Key':intent.key,
      }},ready)
    },
    me: (s:AbortSignal) => get<Me>('/me',s),
    board: (s:AbortSignal) => get<Board>('/board',s),
    order: (id:string,s:AbortSignal) => get<Order>('/orders/' + encodeURIComponent(id),s,validOrder),
    trip: (id:string,s:AbortSignal) => get<TripView>(trip(id),s,validTrip),
    events: (id:string,s:AbortSignal,cursor?:string) => get<Timeline>(trip(id) + '/events' +
      (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),s,data=>validEvents(data,id,cursor)),
    preview: (s:AbortSignal) => get<Preview>('/allocation-preview',s,validPreview),
    candidates: (id:string,s:AbortSignal) => get<Candidates>(trip(id) + '/candidates',s,validCandidates),
  }
}
export type Api = ReturnType<typeof createApi>
