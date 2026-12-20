import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

export const root=fileURLToPath(new URL('../',import.meta.url))
export const region='ap-south-1', stackName='BlanketRunDemo'
export function aws(service, ...args) {
  try {
    const output=execFileSync('aws',[service,...args,'--region',service==='budgets'?'us-east-1':region,
      '--no-cli-pager','--output','json'], {encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000})
    return output.trim() ? JSON.parse(output) : {}
  } catch(err) {
    const stderr=String(err.stderr??'')
    const code=stderr.match(/An error occurred \(([A-Za-z0-9.]+)\)/)?.[1]??err.code??'CLI_ERROR'
    const missing=['NoSuchEntity','ResourceNotFoundException','NotFoundException'].includes(code)
      || (code==='ValidationError' && stderr.includes('does not exist'))
    // Do not echo arguments, account IDs, raw API responses or temporary deployment URLs.
    throw Object.assign(new Error(service+' '+args[0]+' failed ('+code+')'),{missing})
  }
}
export function requireDemo(action) {
  const id=aws('sts','get-caller-identity').Account
  if(!/^\d{12}$/.test(id)||process.env.BR_DEMO_ACCOUNT!==id||process.env.BR_APPROVE!==action)
    throw new Error('Check BR_DEMO_ACCOUNT and set BR_APPROVE='+action+' after owner review.')
  return id
}
export function git(...args) {
  return execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
}
export function cleanHead() {
  const sha=git('rev-parse','HEAD')
  if(!/^[a-f0-9]{40}$/.test(sha)||git('status','--porcelain'))
    throw new Error('Commit or isolate pending changes before release.')
  return sha
}
export function npm(part,...args) {
  execFileSync(process.execPath,[process.env.npm_execpath,'--prefix',part,...args],{cwd:root,stdio:'inherit'})
}
