import { useEffect, useMemo, useRef, useState } from 'react'
import { Amplify } from 'aws-amplify'
import { signIn, confirmSignIn, fetchAuthSession, signOut } from 'aws-amplify/auth'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'
import { sessionStorage } from 'aws-amplify/utils'
import { AccessLost, createApi } from './api'
import { sessionReader } from './session'
import { Console } from './Console'
import { Brand } from './ui'

export function live(origin:string,userPoolId:string,userPoolClientId:string) {
  // Fail at startup if the tab cannot persist session or recovery state.
  window.sessionStorage.setItem('blanket-run:storage-check','1')
  window.sessionStorage.removeItem('blanket-run:storage-check')
  Amplify.configure({Auth:{Cognito:{userPoolId,userPoolClientId}}})
  cognitoUserPoolsTokenProvider.setKeyValueStorage(sessionStorage)
  return <SignIn origin={origin} exitKey={'blanket-run:sign-out:'+userPoolClientId}/>
}

function SignIn({origin,exitKey}:{origin:string;exitKey:string}) {
  const [sessions]=useState(()=>sessionReader(fetchAuthSession))
  const leaving=useRef(false)
  const passwordField=useRef<HTMLInputElement>(null)
  const [subject,setSubject] = useState<string>()
  const [busy,setBusy] = useState(true)
  const [challenge,setChallenge] = useState(false)
  const [error,setError] = useState('')
  const [retry,setRetry]=useState<'resume'|'leave'>()
  useEffect(() => {
    if (window.sessionStorage.getItem(exitKey)) void leave()
    else void resume()
  },[])
  useEffect(()=>{
    if (challenge && !busy) passwordField.current?.focus()
  },[challenge,busy])
  async function resume() {
    setBusy(true)
    setRetry(undefined)
    setError('')
    try {
      const session=await sessions.read()
      if (session.tokens?.accessToken && session.userSub) setSubject(session.userSub)
      else if (session.tokens || session.userSub) await leave('Please sign in again.')
    } catch (err) {
      if (err instanceof AccessLost) await leave('Your session ended. Please sign in again.')
      else {
        setError('Unable to check this session. Check your connection and retry.')
        setRetry('resume')
      }
    } finally { setBusy(false) }
  }
  async function leave(message = '') {
    if (leaving.current) return
    leaving.current=true
    setSubject(undefined)
    setBusy(true)
    setRetry(undefined)
    setChallenge(false)
    setError(message)
    try {
      window.sessionStorage.setItem(exitKey,'pending')
      await sessions.drain()
      await signOut()
      window.sessionStorage.removeItem(exitKey)
    } catch {
      setRetry('leave')
      setError('Sign-out failed. Retry or close this tab before sharing the device.')
    } finally { leaving.current=false; setBusy(false) }
  }
  const api = useMemo(() => createApi({origin,subject,token:async () => {
    if (!subject || leaving.current) throw new AccessLost()
    const token = await sessions.token(subject)
    if (leaving.current) throw new AccessLost()
    return token
  }}, () => void leave('Access changed. Please sign in again.')), [origin,subject,sessions])
  if (subject) return <Console api={api} logout={() => void leave()}/>
  if (retry) return <main className="gate card"><Brand/><h1>Check session</h1>
    <p role="alert">{error}</p>
    {retry==='resume' && <button className="primary" onClick={()=>void resume()}>Retry session</button>}
    <button onClick={()=>void leave()}>{retry==='leave'?'Retry sign out':'Sign out'}</button>
  </main>
  return <main className="gate card"><Brand/><h1>{challenge?'Choose a new password':'Sign in'}</h1>
    <p>Use your invited Blanket Run account.</p>
    <form aria-busy={busy} onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      const form = event.currentTarget
      const data = new FormData(form)
      const password = String(data.get('password'))
      if (challenge && password!==data.get('repeat')) {
        setError('The new passwords must match.')
        passwordField.current?.focus()
        return
      }
      setBusy(true)
      setError('')
      try {
        const result = challenge ? await confirmSignIn({challengeResponse:password}) :
          await signIn({username:String(data.get('username')).trim(),password})
        form.reset()
        if (result.isSignedIn) {
          setChallenge(false)
          await resume()
        }
        else if (result.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED' &&
          !result.nextStep.missingAttributes?.length) setChallenge(true)
        else await leave('Additional setup required. Contact the account administrator.')
      } catch {
        setError(challenge?'Check the password policy or start again.':'Check your credentials and connection.')
      } finally { setBusy(false) }
    }}>
      {!challenge && <label>Username<input name="username" autoComplete="username" autoCapitalize="none"
        spellCheck={false} required disabled={busy}/></label>}
      <label>{challenge?'New password':'Password'}<input ref={passwordField} type="password" name="password" required disabled={busy}
        autoComplete={challenge?'new-password':'current-password'}/></label>
      {challenge && <label>Confirm new password<input type="password" name="repeat" required disabled={busy}
        autoComplete="new-password"/></label>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy?'Checking…':challenge?'Set password':'Sign in'}</button>
      {challenge && <button type="button" disabled={busy} onClick={()=>void leave()}>Start again</button>}
    </form></main>
}
