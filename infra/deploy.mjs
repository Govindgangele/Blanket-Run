import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {rmSync} from 'node:fs'
import {join} from 'node:path'
import {cleanHead,npm,requireDemo,root,stackName,region,aws} from './aws.mjs'
import {inventory} from './inventory.mjs'

requireDemo('deploy')
const sha=cleanHead(), rows=inventory()
if(rows.some(r=>r.state==='UNKNOWN') || rows.at(-1).state!=='EXISTS')
  throw Error('Resolve inventory errors and confirm budget notifications before deploying.')
const stack=rows.find(r=>r.name==='stack')
if(stack.state==='MISSING' && rows.slice(2,-1).some(r=>r.state==='EXISTS'))
  throw Error('Unmanaged resources already exist. Review ownership and import or isolate before first deploy.')
if(stack.state==='EXISTS'&&!['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(stack.detail))
  throw Error('Existing stack is not ready.')
if(rows.find(r=>r.name==='events').state==='EXISTS')
  throw Error('Review legacy EventBridge rule before enabling another worker.')
let runId='demo-'+randomUUID()
if(stack.state==='EXISTS'){
  const live=aws('cloudformation','describe-stacks','--stack-name',stackName).Stacks[0]
  if(!live.Tags?.some(t=>t.Key==='Project'&&t.Value===stackName))throw Error('Unexpected stack ownership')
  runId=live.Outputs.find(o=>o.OutputKey==='ActiveRun').OutputValue
}
execFileSync(process.execPath,['tools/check.mjs'],{cwd:root,stdio:'inherit'})
for(const part of ['domain','api','web','infra','qa']){
  npm(part,'test')
  npm(part,'run','build')
}
// C's release step must bundle the checked-out domain in both functions.
rmSync(join(root,'api/dist'),{recursive:true,force:true})
npm('api','run','release')
if(cleanHead()!==sha) throw Error('Working tree changed during build.')
const cdk=join(root,'infra/node_modules/aws-cdk/bin/cdk')
execFileSync(process.execPath,[cdk,'deploy',stackName,'--require-approval','broadening',
  '--parameters','RunId='+runId,'--parameters','SourceCommit='+sha],
  {stdio:'inherit',env:{...process.env,AWS_REGION:region,AWS_DEFAULT_REGION:region}})
