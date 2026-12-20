import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {connect,choices,seed} from './demo.mjs'
import {exercise} from './extended.mjs'
import {runScenario} from './scenarios.mjs'

const action=process.argv[2]
const mode=action==='race'?'race':process.argv[3]??(action==='e2e'?'delivery':'demo')
async function main(){
  assert(['seed','reset','race','e2e'].includes(action)&&choices.includes(mode),'Invalid action or mode')
  if(action==='e2e')assert(!['demo','race'].includes(mode))
  if(!process.env.BR_DEMO_ACCOUNT||process.env.BR_APPROVE!==action){
    console.error('Set BR_DEMO_ACCOUNT and BR_APPROVE='+action+' only for the reviewed demo.')
    process.exitCode=1
    return
  }
  const env=await connect(action)
  if(action==='seed'||action==='reset'){
    await seed(env,mode)
    console.log('Seeded',env.run,mode,'with 20 units. Credentials stay in qa/.private/.')
    return
  }
  const result=await (['checks','slot'].includes(mode)?exercise:runScenario)(env,mode)
  await env.guard()
  const report={source:'aws-demo',commit:env.sha,runId:env.run,timestamp:new Date().toISOString(),
    scenarios:[{id:mode==='race'?'T06':mode==='delivery'?'T12':mode==='return'?'T13-flow':'case-'+mode,
      status:'PASS',observed:result}]}
  const dir=new URL('../../docs/evidence/',import.meta.url)
  mkdirSync(dir,{recursive:true})
  const json=JSON.stringify(report,null,2)+'\n'
  const temp=new URL(randomUUID()+'.local',dir)
  writeFileSync(new URL(env.run+'-'+mode+'.json',dir),json,{flag:'wx'})
  writeFileSync(temp,json,{flag:'wx'})
  renameSync(temp,new URL('run.json',dir))
  console.log(json)
}
main().catch(err=>{
  // SDK errors and assertion values can contain user IDs, records or headers.
  const name=/^[A-Za-z0-9_]+$/.test(err?.name)?err.name:'Error'
  const frame=err?.stack?.split('\n').find(l=>/\/scripts\/[^/]+\.mjs:\d+/.test(l))
  console.error('No new passing evidence.',mode,name,frame?.match(/[\w-]+\.mjs:\d+:\d+/)?.[0]??'')
  process.exitCode=1
})
