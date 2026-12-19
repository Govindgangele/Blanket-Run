import { createRoot } from 'react-dom/client'
import { apiOrigin } from './api'
import { Brand } from './ui'
import './style.css'

const root = createRoot(document.getElementById('root')!)
const {VITE_API_URL:origin,VITE_USER_POOL_ID:userPoolId,VITE_CLIENT_ID:userPoolClientId} = import.meta.env
async function start() {
  if (import.meta.env.DEV && !origin && !userPoolId && !userPoolClientId &&
      ['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
    const { Demo } = await import('./Demo')
    root.render(<Demo/>)
    return
  }
  if (!userPoolId || !userPoolClientId || !origin) throw new Error()
  const url = apiOrigin(origin)
  const { live } = await import('./SignIn')
  root.render(live(url,userPoolId,userPoolClientId))
}
root.render(<p role="status">Opening Blanket Run…</p>)
start().catch(() => root.render(<main className="gate card"><Brand/><h1>Setup required</h1>
  <p>Ask the deployment owner to check the API origin and both Cognito settings.</p></main>))
