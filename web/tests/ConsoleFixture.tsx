// Loaded only by browser.cjs. All requests to this reserved test domain are intercepted.
import { Console } from '../src/Console'
import { createApi } from '../src/api'

const api=createApi({
  origin:'https://dispatch.invalid',subject:'fixture',token:async()=>'test-only',
},()=>{ throw new Error('Unexpected access loss') })

export function Demo() {
  return <Console api={api}/>
}
