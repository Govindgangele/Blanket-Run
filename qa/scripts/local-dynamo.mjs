// Local, independent transaction probe only. Never invoke Lambda, Cognito or an AWS endpoint.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync,spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {resolve,join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {DynamoDBClient,CreateTableCommand,ListTablesCommand} from '@aws-sdk/client-dynamodb'
import {DynamoDBDocumentClient,GetCommand,QueryCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb'
import {roster,initialRows} from './demo.mjs'
import {verifyRace,one,byPrefix,reconcile} from './ledger.mjs'

const home=resolve(process.env.DDB_LOCAL_HOME??'../.dynamodb-local')
if(!existsSync(join(home,'DynamoDBLocal.jar')))throw Error('Set DDB_LOCAL_HOME to the extracted AWS DynamoDB Local directory. See qa/README.md.')
const javaFlags=['-Djava.library.path=./DynamoDBLocal_lib','-jar','DynamoDBLocal.jar']
const version=execFileSync('java',[...javaFlags,'-version'],{cwd:home,encoding:'utf8'}).trim()
assert(/^\d+\.\d+\.\d+$/.test(version))
const socket=createServer()
await new Promise((resolve,reject)=>socket.once('error',reject).listen(0,'127.0.0.1',resolve))
const port=socket.address().port
await new Promise(resolve=>socket.close(resolve))
const local=spawn('java',[...javaFlags,'-port',String(port),'-inMemory','-sharedDb','-disableTelemetry',
  '-cors','http://127.0.0.1:'+port],{cwd:home,stdio:['ignore','ignore','inherit']})
const stop=()=>local.kill()
process.once('SIGINT',stop)
process.once('SIGTERM',stop)
process.once('exit',stop)
const ddb=new DynamoDBClient({
  endpoint:'http://127.0.0.1:'+port,region:'ap-south-1',maxAttempts:1,
  credentials:{accessKeyId:'localProbe',secretAccessKey:randomUUID()},
  requestHandler:{requestTimeout:20000,connectionTimeout:1500}
})
const db=DynamoDBDocumentClient.from(ddb)
const TableName='DOnly'+randomUUID().replaceAll('-','')
const send=command=>db.send(command,{abortSignal:AbortSignal.timeout(25000)})

async function probe(n){
  const PK='NET#local-'+randomUUID()
  const users=roster(n===20?'race':'demo').map(u=>({...u,sub:'probe'+u.actorRef}))
  const jobs=users.filter(u=>u.role==='VOLUNTEER').map(u=>({sub:u.sub,key:randomUUID(),eventId:randomUUID()}))
  assert.equal(jobs.length,n)
  const key=SK=>({TableName,Key:{PK,SK}})
  const put=item=>({Put:{TableName,Item:{PK,...item},ConditionExpression:'attribute_not_exists(PK)'}})
  const read=async SK=>(await send(new GetCommand({...key(SK),ConsistentRead:true}))).Item
  const rows=async()=>{
    const result=await send(new QueryCommand({TableName,KeyConditionExpression:'PK=:p',
      ExpressionAttributeValues:{':p':PK},ConsistentRead:true}))
    assert(!result.LastEvaluatedKey,'Unexpected fixture size')
    return result.Items
  }
  const now=new Date().toISOString(),receiveBy=new Date(Date.now()+3600000).toISOString()
  const opening=initialRows(users)
  Object.assign(opening[0],{net:20,onHand:20,reserved:20})
  opening.push({SK:'INTAKE#fixture',delta:20},{SK:'ACTIVE#NORTH',orderId:'N',version:1},
    {SK:'ORDER#N',id:'N',siteId:'NORTH',status:'ASSIGNED',quantity:20,version:2,tripId:'T',receiveBy},
    {SK:'TRIP#T',id:'T',orderId:'N',destinationId:'NORTH',quantity:20,state:'RESERVED',version:1,
      routeRevision:1,ackRouteRevision:0})
  await send(new TransactWriteCommand({TransactItems:opening.map(put)}))
  const before=await rows()
  const check=(sk,condition,names,values)=>({ConditionCheck:{...key(sk),ConditionExpression:condition,
    ExpressionAttributeNames:names,ExpressionAttributeValues:values}})
  function transact({sub,key:request,eventId}){
    const receipt={op:'claim',eventId,resourceId:'T',version:2,state:'CLAIMED',serverTime:now}
    return send(new TransactWriteCommand({TransactItems:[
      check('USER#'+sub,'#on=:yes AND #r=:r AND #v=:v',{'#on':'enabled','#r':'role','#v':'version'},
        {':yes':true,':r':'VOLUNTEER',':v':1}),
      check('WH','#p=:no',{'#p':'paused'},{':no':false}),
      check('ORDER#N','#s=:a AND #t=:id AND #d>:now',{'#s':'status','#t':'tripId','#d':'receiveBy'},
        {':a':'ASSIGNED',':id':'T',':now':now}),
      put({SK:'SLOT#'+sub,tripId:'T',version:1}),
      {Update:{...key('TRIP#T'),ConditionExpression:'#s=:old AND #v=:one',
        UpdateExpression:'SET #s=:claimed,#v=:two,#d=:sub,#until=:expiry',
        ExpressionAttributeNames:{'#s':'state','#v':'version','#d':'driver','#until':'expiresAt'},
        ExpressionAttributeValues:{':old':'RESERVED',':claimed':'CLAIMED',':one':1,':two':2,':sub':sub,
          ':expiry':new Date(Date.parse(now)+900000).toISOString()}}},
      put({SK:'EVT#'+eventId,op:'claim',tripId:'T',eventId,at:now}),
      put({SK:'CMD#'+sub+'#'+request,op:'claim',expectedVersion:1,result:receipt})
    ]})).then(()=>({sub,key:request,status:200,data:receipt}))
  }
  const start=performance.now()
  const attempts=await Promise.all(jobs.map(async job=>{
    try{return await transact(job)}catch(error){
      // Only a failed condition on the common trip counts. Unknown errors fail the run.
      if(error.name!=='TransactionCanceledException' ||
        error.CancellationReasons?.[4]?.Code!=='ConditionalCheckFailed')throw error
      return {sub:job.sub,key:job.key,status:409,data:{code:'TAKEN',retryable:false}}
    }
  }))
  const elapsedMs=Math.round(performance.now()-start)
  const after=await rows()
  const summary=verifyRace(before,after,attempts,'T')
  assert.equal(byPrefix(after,'CMD').length,1)
  const winner=attempts.find(x=>x.status===200)
  const receipt=await read('CMD#'+winner.sub+'#'+winner.key)
  assert.deepEqual(receipt.result,winner.data)
  // A blind duplicate transaction must fail. The original stored receipt must survive it.
  await assert.rejects(transact(jobs.find(j=>j.sub===winner.sub)),e=>e.name==='TransactionCanceledException'
    &&e.CancellationReasons?.[6]?.Code==='ConditionalCheckFailed')
  const replay=await rows()
  assert.deepEqual(replay,after)
  assert.deepEqual(one(replay,receipt.SK).result,winner.data)
  assert.deepEqual(reconcile(replay),summary.before)
  return {actors:n,commits:summary.winners,conditionFailures:summary.rejections,slots:summary.slots,
    claimEvents:summary.claimEvents,commandReceipts:byPrefix(replay,'CMD').length,
    tripState:one(replay,'TRIP#T').state,before:summary.before,after:summary.after,
    duplicateWriteRejected:true,storedReceiptIntact:true,elapsedMs}
}
try {
  let ready=false
  for(let attempt=0;attempt<80;attempt++){
    if(local.exitCode!==null)throw Error('Local Java process stopped')
    try {await send(new ListTablesCommand({Limit:1}));ready=true;break}
    catch(err){if(err.code!=='ECONNREFUSED')throw err}
    await sleep(250)
  }
  assert(ready,'DynamoDB Local did not start')
  await send(new CreateTableCommand({TableName,BillingMode:'PAY_PER_REQUEST',
    AttributeDefinitions:['PK','SK'].map(AttributeName=>({AttributeName,AttributeType:'S'})),
    KeySchema:[{AttributeName:'PK',KeyType:'HASH'},{AttributeName:'SK',KeyType:'RANGE'}]}))
  const runs=[]
  for(const n of [2,20,20,20,20,20])runs.push(await probe(n))
  const report={source:'dynamodb-local',version,observedAt:new Date().toISOString(),
    scope:'Independent seven-item transaction fixture only. No team API, Cognito or hosted AWS services.',
    runs}
  const dir=new URL('../test-results/',import.meta.url)
  mkdirSync(dir,{recursive:true})
  writeFileSync(new URL('local-dynamo.json',dir),JSON.stringify(report,null,2)+'\n')
  console.table(runs.map(({before,after,...rest})=>rest))
  console.log('Local probe complete. No cloud evidence was written.')
}finally{
  ddb.destroy()
  stop()
}
