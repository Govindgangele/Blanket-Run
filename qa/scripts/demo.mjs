import {execFileSync} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {STSClient,GetCallerIdentityCommand} from '@aws-sdk/client-sts'
import {CloudFormationClient,DescribeStacksCommand,UpdateStackCommand,waitUntilStackUpdateComplete} from '@aws-sdk/client-cloudformation'
import {CognitoIdentityProviderClient,AdminCreateUserCommand,AdminSetUserPasswordCommand,
  AdminGetUserCommand,InitiateAuthCommand} from '@aws-sdk/client-cognito-identity-provider'
import {DynamoDBClient} from '@aws-sdk/client-dynamodb'
import {DynamoDBDocumentClient,QueryCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb'
import {api,ok} from './api.mjs'
import {reconcile} from './ledger.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
const cfg={region:'ap-south-1',maxAttempts:3}, StackName='BlanketRunDemo'
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const usersDir=new URL('../.private/',import.meta.url)
export const privateFile=id=>new URL(id+'.local',usersDir)
export const choices=['demo','race','delivery','return','expiry','hold','checks','slot','resume','pause','cancel','reverse','overdue']
export function roster(mode){
  assert(choices.includes(mode))
  return [{actorRef:'W',role:'WAREHOUSE',siteId:'MAIN'},{actorRef:'R',role:'SHELTER',siteId:'RIVER'},
    {actorRef:'N',role:'SHELTER',siteId:'NORTH'},
    ...Array.from({length:mode==='race'?20:2},(_,i)=>({actorRef:'V'+String(i+1).padStart(2,'0'),role:'VOLUNTEER'}))]
}
export function initialRows(users){
  const rows=[{SK:'WH',version:1,paused:false,onHand:0,reserved:0,out:0,net:0,delivered:0,waitingIds:[]}]
  for(const [siteId,name,area] of [['MAIN','Central Warehouse','Sector 1'],['NORTH','North Shelter','Sector 2'],['RIVER','River Shelter','Sector 3']])
    rows.push({SK:'SITE#'+siteId,siteId,name,area,address:'Demo gate '+siteId,contact:'Fictitious desk '+siteId})
  for(const {sub,role,actorRef,siteId} of users)
    rows.push({SK:'USER#'+sub,sub,role,actorRef,...(siteId?{siteId}:{}),enabled:true,version:1})
  return rows
}
export async function connect(action){
  assert.equal(process.env.BR_APPROVE,action,'Set BR_APPROVE for this operation')
  const expected=process.env.BR_DEMO_ACCOUNT
  assert(/^\d{12}$/.test(expected??''),'Set BR_DEMO_ACCOUNT')
  const account=(await new STSClient(cfg).send(new GetCallerIdentityCommand({}))).Account
  assert(account===expected,'AWS account mismatch')
  const sha=git('rev-parse','HEAD')
  assert(!git('status','--porcelain','--','.',':(exclude)docs/evidence/**'),'Inspect local changes before testing')
  const cf=new CloudFormationClient(cfg)
  async function current(){
    const s=(await cf.send(new DescribeStacksCommand({StackName}))).Stacks[0]
    assert(s.Tags?.some(t=>t.Key==='Project'&&t.Value===StackName),'Unexpected demo stack')
    assert(['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(s.StackStatus),'Stack is changing')
    const o=Object.fromEntries(s.Outputs.map(x=>[x.OutputKey,x.OutputValue]))
    assert(o.DeployedCommit===sha,'Check out the deployed commit before testing')
    assert(o.TableName==='BlanketRun'&&/^demo-[a-z0-9-]{8,48}$/.test(o.ActiveRun),'Wrong table or run')
    assert(/^ap-south-1_[A-Za-z0-9]+$/.test(o.UserPoolId)&&/^[a-z0-9]+$/.test(o.AppClientId))
    return {s,o}
  }
  let {s,o}=await current()
  if(action==='reset'){
    const runId='demo-'+randomUUID()
    const Parameters=s.Parameters.map(({ParameterKey})=>ParameterKey==='RunId'
      ?{ParameterKey,ParameterValue:runId}:{ParameterKey,UsePreviousValue:true})
    assert(Parameters.some(p=>p.ParameterValue===runId))
    await cf.send(new UpdateStackCommand({StackName,Parameters,UsePreviousTemplate:true,
      Capabilities:['CAPABILITY_NAMED_IAM'],ClientRequestToken:randomUUID()}))
    await waitUntilStackUpdateComplete({client:cf,maxWaitTime:900,minDelay:10,maxDelay:30},{StackName})
    o=(await current()).o
    assert.equal(o.ActiveRun,runId,'Both functions must use the fresh run')
  }
  const call=api(o.ApiOrigin), db=DynamoDBDocumentClient.from(new DynamoDBClient(cfg))
  const PK='NET#'+o.ActiveRun, TableName=o.TableName, idp=new CognitoIdentityProviderClient(cfg)
  async function guard(){assert.equal((await current()).o.ActiveRun,o.ActiveRun,'Demo namespace changed')}
  async function rows(){
    let cursor
    const all=[]
    do {
      const page=await db.send(new QueryCommand({TableName,ConsistentRead:true,KeyConditionExpression:'PK = :pk',
        ExpressionAttributeValues:{':pk':PK},ExclusiveStartKey:cursor}))
      all.push(...page.Items)
      cursor=page.LastEvaluatedKey
    }while(cursor)
    return all
  }
  const path=privateFile(o.ActiveRun)
  async function setup(mode){
    assert.equal((await rows()).length,0,'Non-empty run, reset to an unused namespace')
    mkdirSync(usersDir,{recursive:true,mode:0o700})
    const users=roster(mode).map(u=>({...u,username:o.ActiveRun+'-'+u.actorRef.toLowerCase(),
      password:'Br4!'+randomBytes(24).toString('base64url')}))
    const save=flag=>writeFileSync(path,JSON.stringify({mode,users},null,2),{flag,mode:0o600})
    save('wx')
    for(const u of users){
      const identity={UserPoolId:o.UserPoolId,Username:u.username}
      await idp.send(new AdminCreateUserCommand({...identity,MessageAction:'SUPPRESS',
        TemporaryPassword:'Bt8!'+randomBytes(24).toString('base64url')}))
      await idp.send(new AdminSetUserPasswordCommand({...identity,Password:u.password,Permanent:true}))
      const data=await idp.send(new AdminGetUserCommand(identity))
      u.sub=data.UserAttributes.find(x=>x.Name==='sub')?.Value
      assert(u.sub,'No subject for synthetic actor')
    }
    save('w')
    await guard()
    await db.send(new TransactWriteCommand({TransactItems:initialRows(users).map(item=>({
      Put:{TableName,Item:{PK,...item},ConditionExpression:'attribute_not_exists(PK)'}
    }))}))
  }
  async function login(u){
    const result=await idp.send(new InitiateAuthCommand({ClientId:o.AppClientId,AuthFlow:'USER_PASSWORD_AUTH',
      AuthParameters:{USERNAME:u.username,PASSWORD:u.password}}))
    const token=result.AuthenticationResult?.AccessToken
    assert(token,'Expected an access token')
    const session={sub:u.sub,token,alias:u.actorRef}
    const me=await ok(call(session,'/me'))
    assert.equal(me.role,u.role)
    if(u.role==='SHELTER')assert.equal(me.siteId,u.siteId)
    return session
  }
  async function sessions(expectedMode){
    const {mode,users}=JSON.parse(readFileSync(path,'utf8'))
    assert.equal(mode,expectedMode,'Use a fresh run with the matching scenario')
    assert.equal(users.length,roster(mode).length)
    const all=await Promise.all(users.map(login))
    return Object.fromEntries(all.map(u=>[u.alias,u]))
  }
  async function relogin(alias){
    const {users}=JSON.parse(readFileSync(path,'utf8'))
    return login(users.find(u=>u.actorRef===alias))
  }
  return {call,rows,setup,sessions,relogin,guard,sha,run:o.ActiveRun}
}

export async function seed(env,mode){
  await env.setup(mode)
  const {W,R,N}=await env.sessions(mode), {call}=env
  const wh=(await ok(call(W,'/board'))).wh
  const stock={expectedVersion:wh.version,kind:'INTAKE',delta:20,reference:'demo-20',reason:'Synthetic donation'}
  await ok(call(W,'/stock',stock))
  const now=Date.parse((await ok(call(W,'/me'))).serverTime)
  const order={quantity:20,urgency:'STANDARD',receiveBy:new Date(now+4*3600000).toISOString()}
  if(mode!=='return')await ok(call(R,'/orders',order),201)
  await ok(call(N,'/orders',{...order,urgency:'URGENT',reason:'No spare bedding tonight',
    receiveBy:['expiry','overdue'].includes(mode)?new Date(now+180000).toISOString():order.receiveBy}),201)
  const state=await env.rows()
  const north=state.find(r=>r.SK.startsWith('ORDER#')&&r.siteId==='NORTH')
  const plan=await ok(call(W,'/allocation-preview'))
  assert.deepEqual(plan.winners,[north.id])
  assert.deepEqual(reconcile(state),{onHand:20,reserved:0,out:0,delivered:0,net:20})
  await env.guard()
}
