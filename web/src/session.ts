import { AccessLost } from './api.ts'

type Session = { userSub?:string; tokens?:{accessToken:{toString():string}} }
const invalid = new Set(['NotAuthorizedException','TokenRevokedException','UserNotFoundException',
  'PasswordResetRequiredException','UserNotConfirmedException','RefreshTokenReuseException',
  'UserUnAuthenticatedException'])

// Let Amplify renew expiring tokens. Share only the in-flight lookup, never a cached token.
export function sessionReader(fetchSession:()=>Promise<Session>) {
  let checking:Promise<Session>|undefined
  function read() {
    checking ??= fetchSession().catch(error=>{
      if (invalid.has(error?.name)) throw new AccessLost()
      throw new Error('Session check unavailable. Reconnect and refresh.')
    }).finally(()=>{ checking=undefined })
    return checking
  }
  async function token(subject:string) {
    const session=await read()
    if (!subject || subject!==session.userSub || !session.tokens?.accessToken) throw new AccessLost()
    return session.tokens.accessToken.toString()
  }
  // A late renewal must finish before the SDK clears storage.
  async function drain() { await checking?.catch(()=>{}) }
  return {read,token,drain}
}
