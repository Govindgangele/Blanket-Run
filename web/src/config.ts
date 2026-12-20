export function apiOrigin(input:string) {
  // Reject paths before URL normalization, including dot segments and empty queries.
  const invalid = new Error('Set VITE_API_URL to the HTTPS API origin without /api or a stage path.')
  if (!/^https:\/\/[^/?#@\\\s%]+\/?$/i.test(input)) throw invalid
  let url: URL
  try { url = new URL(input) } catch { throw invalid }
  const host = url.hostname.replace(/\.$/,'')
  if (/^(?:127\.|0\.|localhost$|\[::1?\]$)/i.test(host) || host.endsWith('.localhost')) throw invalid
  return url.origin
}

type Settings = { VITE_API_URL?:string; VITE_USER_POOL_ID?:string; VITE_CLIENT_ID?:string }
export function configuration(env:Settings) {
  const {VITE_API_URL, VITE_USER_POOL_ID:userPoolId, VITE_CLIENT_ID:userPoolClientId} = env
  if (!VITE_API_URL || !userPoolId || !userPoolClientId)
    throw new Error('Supply VITE_API_URL, VITE_USER_POOL_ID and VITE_CLIENT_ID before building for live use.')
  const origin = apiOrigin(VITE_API_URL)
  if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d+_[a-zA-Z0-9]+$/.test(userPoolId))
    throw new Error('Check VITE_USER_POOL_ID. Use a regional Cognito user pool ID.')
  if (!/^[a-zA-Z0-9_]{1,128}$/.test(userPoolClientId))
    throw new Error('Check VITE_CLIENT_ID. Use the public app client ID.')
  return {origin,userPoolId,userPoolClientId}
}

// The unconfigured CI build can only display the setup screen. Once any
// deployment setting is supplied, reject partial values and test-only hosts.
export function checkBuildSettings(env:Settings,required:boolean) {
  if (!required && !env.VITE_API_URL && !env.VITE_USER_POOL_ID && !env.VITE_CLIENT_ID) return
  const {origin}=configuration(env)
  const hostname=new URL(origin).hostname.replace(/\.$/,'')
  if (/(^|\.)(invalid|test|example|example\.(com|net|org))$/.test(hostname))
    throw new Error('Use the deployment API origin instead of a reserved example domain.')
}
