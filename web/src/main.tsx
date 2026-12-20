import { createRoot } from 'react-dom/client'
import { configuration } from './config'
import { Brand } from './ui'
import './style.css'

const root = createRoot(document.getElementById('root')!)
const origin=import.meta.env.VITE_API_URL
const userPoolId=import.meta.env.VITE_USER_POOL_ID
const userPoolClientId=import.meta.env.VITE_CLIENT_ID
async function start() {
  if (import.meta.env.DEV && !origin && !userPoolId && !userPoolClientId &&
      ['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
    const { Demo } = await import('./Demo')
    root.render(<Demo/>)
    return
  }
  let settings
  try {
    settings = configuration({VITE_API_URL:origin,VITE_USER_POOL_ID:userPoolId,VITE_CLIENT_ID:userPoolClientId})
  } catch {
    root.render(<main className="gate card"><Brand/><h1>Setup required</h1>
      <p>Ask the deployment owner to check the API origin and both Cognito settings.</p></main>)
    return
  }
  const { live } = await import('./SignIn')
  root.render(live(settings.origin,settings.userPoolId,settings.userPoolClientId))
}
root.render(<p role="status">Opening Blanket Run…</p>)
start().catch(() => root.render(<main className="gate card"><Brand/><h1>Unable to start</h1>
  <p role="alert">Check your connection and allow tab storage. If this continues, contact dispatch.</p>
  <button onClick={()=>location.reload()}>Reload</button></main>))
