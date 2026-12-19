import { useEffect, useMemo, useState } from 'react'
import { Amplify } from 'aws-amplify'
import { signIn, confirmSignIn, fetchAuthSession, signOut } from 'aws-amplify/auth'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'
import { sessionStorage } from 'aws-amplify/utils'
import { AccessLost, createApi } from './api'
import { Console } from './Console'
import { Brand } from './ui'

export function live(origin:string,userPoolId:string,userPoolClientId:string) {
  Amplify.configure({Auth:{Cognito:{userPoolId,userPoolClientId}}})
  cognitoUserPoolsTokenProvider.setKeyValueStorage(sessionStorage)
  return <SignIn origin={origin}/>
}

function SignIn({origin}:{origin:string}) {
  const [ready,setReady] = useState(false)
  const [busy,setBusy] = useState(true)
  const [challenge,setChallenge] = useState(false)
  const [error,setError] = useState('')
  useEffect(() => {
    fetchAuthSession().then(session => setReady(!!session.tokens?.accessToken))
      .catch(()=>setError('Session unavailable. Sign in again.')).finally(()=>setBusy(false))
  },[])
  async function leave(message = '') {
    setReady(false)
    setBusy(true)
    setChallenge(false)
    setError(message)
    try { await signOut() }
    catch { setError('Sign-out failed. Close this tab before sharing the device.') }
    finally { setBusy(false) }
  }
  const api = useMemo(() => createApi({origin,token:async () => {
    const session = await fetchAuthSession()
    if (!session.tokens?.accessToken) throw new AccessLost()
    return session.tokens.accessToken.toString()
  }}, () => void leave('Access changed. Please sign in again.')), [origin])
  if (ready) return <Console api={api} logout={() => void leave()}/>
  return <main className="gate card"><Brand/><h1>{challenge?'Choose a new password':'Sign in'}</h1>
    <p>Use your invited Blanket Run account.</p>
    <form onSubmit={async event => {
      event.preventDefault()
      const form = event.currentTarget
      const data = new FormData(form)
      const password = String(data.get('password'))
      setBusy(true)
      setError('')
      try {
        const result = challenge ? await confirmSignIn({challengeResponse:password}) :
          await signIn({username:String(data.get('username')).trim(),password})
        form.reset()
        if (result.isSignedIn) { setChallenge(false); setReady(true) }
        else if (result.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') setChallenge(true)
        else setError('Additional setup required. Contact the account administrator.')
      } catch {
        setError(challenge?'Check the password policy or start again.':'Check your credentials and connection.')
      } finally { setBusy(false) }
    }}>
      {!challenge && <label>Username<input name="username" autoComplete="username" required/></label>}
      <label>{challenge?'New password':'Password'}<input type="password" name="password" required
        autoComplete={challenge?'new-password':'current-password'}/></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy?'Checking…':challenge?'Set password':'Sign in'}</button>
      {challenge && <button type="button" onClick={()=>void leave()}>Start again</button>}
    </form></main>
}
