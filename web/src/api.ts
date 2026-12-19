import type { Board, Order, Preview, Timeline, TripView } from '../../shared/contract'
import type { Me, Candidates } from './model.ts'

export class AccessLost extends Error {}
type Source = { origin: string; token: () => Promise<string> } | { fixtureUrl: (path: string) => string }
export function apiOrigin(input: string) {
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password)
    throw new Error('Set the HTTPS API origin without a path.')
  return url.origin
}

export function createApi(source: Source, onDenied: () => void) {
  async function get<T>(path: string, signal: AbortSignal): Promise<T> {
    const headers = new Headers()
    let url: string
    try {
      if ('token' in source) {
        url = apiOrigin(source.origin) + '/api' + path
        const token = await source.token()
        if (!token) throw new AccessLost()
        headers.set('Authorization', 'Bearer ' + token)
      } else url = source.fixtureUrl(path)
      const response = await fetch(url, {
        headers, cache:'no-store', credentials:'omit', redirect:'error',
        signal:AbortSignal.any([signal, AbortSignal.timeout(9000)]),
      })
      if (response.status === 401 || response.status === 403) throw new AccessLost()
      if (!response.ok) throw new Error(response.status === 404 ? 'Record unavailable. Refresh the board.' :
        'Could not refresh (' + response.status + '). Try again.')
      return await response.json()
    } catch (error) {
      if (signal.aborted) throw error
      if (error instanceof AccessLost) {
        onDenied()
        throw new Error('Access changed. Sign in again.')
      }
      if (error instanceof TypeError || error instanceof DOMException || error instanceof SyntaxError)
        throw new Error('Check the connection and try again.')
      throw error
    }
  }
  const trip = (id:string) => '/trips/' + encodeURIComponent(id)
  return {
    me: (s:AbortSignal) => get<Me>('/me',s),
    board: (s:AbortSignal) => get<Board>('/board',s),
    order: (id:string,s:AbortSignal) => get<Order>('/orders/' + encodeURIComponent(id),s),
    trip: (id:string,s:AbortSignal) => get<TripView>(trip(id),s),
    events: (id:string,s:AbortSignal,cursor?:string) => get<Timeline>(trip(id) + '/events' +
      (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),s),
    preview: (s:AbortSignal) => get<Preview>('/allocation-preview',s),
    candidates: (id:string,s:AbortSignal) => get<Candidates>(trip(id) + '/candidates',s),
  }
}
export type Api = ReturnType<typeof createApi>
