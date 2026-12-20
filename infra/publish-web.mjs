import {zipSync} from 'fflate'
import {readFileSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {aws,cleanHead,npm,requireDemo,root,stackName} from './aws.mjs'

requireDemo('publish')
const live=aws('cloudformation','describe-stacks','--stack-name',stackName).Stacks[0]
if(!['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(live.StackStatus)
    ||!live.Tags?.some(t=>t.Key==='Project'&&t.Value===stackName))throw Error('Unexpected stack')
const o=Object.fromEntries(live.Outputs.map(x=>[x.OutputKey,x.OutputValue]))
if(o.DeployedCommit!==cleanHead()||o.WebBranchName!=='demo')throw Error('Build the exact deployed revision.')
const web=join(root,'web/dist')
Object.assign(process.env,{VITE_API_URL:o.ApiOrigin,VITE_USER_POOL_ID:o.UserPoolId,VITE_CLIENT_ID:o.AppClientId})
rmSync(web,{recursive:true,force:true})
npm('web','run','build:live')
const files={}
function visit(prefix=''){
  for(const item of readdirSync(join(web,prefix),{withFileTypes:true})){
    const path=prefix+item.name
    if(item.name.startsWith('.')||item.isSymbolicLink()||/\.(map|pem|key|local)$/i.test(path))
      throw Error('Inspect unexpected hidden, private or linked build output.')
    if(item.isDirectory())visit(path+'/')
    else if(item.isFile())files[path]=readFileSync(join(web,path))
  }
}
visit()
if(!files['index.html']?.length)throw Error('Expected web/dist/index.html')
const zip=zipSync(files), flags=['--app-id',o.WebAppId,'--branch-name',o.WebBranchName]
const {jobId,zipUploadUrl}=aws('amplify','create-deployment',...flags)
if(!zipUploadUrl?.startsWith('https://')||!jobId)throw Error('No Amplify upload target')
const upload=await fetch(zipUploadUrl,{method:'PUT',body:zip,redirect:'error',
  signal:AbortSignal.timeout(90000)}).catch(()=>null)
if(!upload?.ok)throw Error('Amplify upload failed')
aws('amplify','start-deployment',...flags,'--job-id',jobId)
for(let attempt=0;attempt<90;attempt++){
  const status=aws('amplify','get-job',...flags,'--job-id',jobId).job.summary.status
  if(status==='SUCCEED'){
    const result=await fetch(o.AllowedOrigin,{signal:AbortSignal.timeout(15000)})
    if(!result.ok||!(await result.text()).includes('<'))throw Error('Check hosted site response')
    console.log('Hosted index responds at',o.AllowedOrigin)
    process.exit(0)
  }
  if(['FAILED','CANCELLED'].includes(status))throw Error('Amplify job '+status)
  await sleep(5000)
}
throw Error('Hosting status unresolved after 90 polls')
