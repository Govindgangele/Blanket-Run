// Read-only. MISSING is reserved for authoritative not-found responses or an empty list.
import {aws,stackName} from './aws.mjs'
import {pathToFileURL} from 'node:url'

export function inventory(call=aws) {
  const results=[]
  function inspect(name,fn,describe=x=>x) {
    let value, error
    try {value=fn()} catch(e){if(!e.missing) error=e.message}
    const state=error?'UNKNOWN':value?'EXISTS':'MISSING'
    results.push({name,state,detail:error??(value?describe(value):'')})
    return value
  }
  function requireParent(name,id){
    if(id?.includes(','))throw Error('duplicate '+name)
    if(results.some(x=>x.name===name&&x.state==='UNKNOWN'))throw Error(name+' lookup failed')
  }
  const identity=inspect('identity',()=>call('sts','get-caller-identity').Account,()=>'(account hidden)')
  if (!identity) return results
  inspect('stack',()=>call('cloudformation','describe-stacks','--stack-name',stackName).Stacks[0],s=>s.StackStatus)
  const table=inspect('table',()=>call('dynamodb','describe-table','--table-name','BlanketRun').Table,
    t=>[t.TableName,t.BillingModeSummary?.BillingMode??'PROVISIONED',...t.KeySchema.map(k=>
      k.AttributeName+'='+t.AttributeDefinitions.find(a=>a.AttributeName===k.AttributeName)?.AttributeType+'-'+k.KeyType)].join(' '))
  if(!table)inspect('TTL',()=>requireParent('table',table))
  else inspect('TTL',()=>call('dynamodb','describe-time-to-live','--table-name','BlanketRun')
    .TimeToLiveDescription,t=>(t.AttributeName??'-')+' '+t.TimeToLiveStatus)
  const pool=inspect('pool',()=>call('cognito-idp','list-user-pools','--page-size','60').UserPools
    .filter(p=>p.Name==='blanket-run-users').map(p=>p.Id).join(','))
  if(pool&&!pool.includes(',')) {
    inspect('client',()=>{
      const clients=call('cognito-idp','list-user-pool-clients','--page-size','60','--user-pool-id',pool)
        .UserPoolClients.filter(c=>c.ClientName==='blanket-run-web')
      if(clients.length>1)throw Error('duplicate app clients')
      const [client]=clients
      if(!client) return
      const c=call('cognito-idp','describe-user-pool-client','--user-pool-id',pool,'--client-id',client.ClientId).UserPoolClient
      return c.ClientId+(c.ClientSecret?' UNSAFE: secret configured':' public')
    })
  } else inspect('client',()=>requireParent('pool',pool))
  inspect('legacy IAM role',()=>call('iam','get-role','--role-name','blanket-run-lambda').Role.RoleName)
  for(const name of ['blanket-run-http','blanket-run-sweep']) {
    inspect(name,()=>call('lambda','get-function-configuration','--function-name',name),
      f=>[f.FunctionName,f.Runtime,f.Handler,f.Role.split('/').at(-1)].join(' '))
  }
  const api=inspect('API',()=>call('apigatewayv2','get-apis').Items
    .filter(a=>a.Name==='blanket-run-api').map(a=>a.ApiId).join(','))
  if(api&&!api.includes(',')) {
    inspect('JWT',()=>call('apigatewayv2','get-authorizers','--api-id',api).Items
      .filter(a=>a.AuthorizerType==='JWT').map(a=>a.AuthorizerId).join(','))
    inspect('routes',()=>call('apigatewayv2','get-routes','--api-id',api).Items,
      a=>a.filter(r=>r.AuthorizationType==='JWT').length+'/'+a.length+' JWT')
    inspect('CORS',()=>call('apigatewayv2','get-api','--api-id',api).CorsConfiguration,
      c=>[...(c.AllowOrigins??[]),...(c.AllowHeaders??[])].join(' '))
  } else for(const name of ['JWT','routes','CORS'])inspect(name,()=>requireParent('API',api))
  const timer='blanket-run-sweep-1min'
  for(const [svc,op] of [['scheduler','get-schedule'],['events','describe-rule']]) {
    inspect(svc,()=>call(svc,op,'--name',timer),x=>[x.Name,x.State,x.ScheduleExpression].join(' '))
  }
  inspect('Amplify',()=>call('amplify','list-apps').apps.filter(a=>a.name==='blanket-run').map(a=>a.appId).join(','))
  inspect('monthly USD 5 budget with email alert',()=>{
    const flags=['--account-id',identity]
    const budgets=call('budgets','describe-budgets',...flags).Budgets
    for(const b of budgets.filter(b=>b.TimeUnit==='MONTHLY'&&b.BudgetType==='COST'
      &&b.BudgetLimit?.Unit==='USD'&&Number(b.BudgetLimit.Amount)===5)){
      const params=[...flags,'--budget-name',b.BudgetName]
      for(const n of call('budgets','describe-notifications-for-budget',...params).Notifications??[]){
        const subs=call('budgets','describe-subscribers-for-notification',...params,
          '--notification',JSON.stringify(n)).Subscribers
        if(subs?.some(s=>s.SubscriptionType==='EMAIL'))return 'configured (recipient hidden)'
      }
    }
  })
  return results
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  const rows=inventory()
  for(const r of rows) console.log(r.state.padEnd(8),r.name,r.detail)
  if(rows.some(r=>r.state==='UNKNOWN')||rows[0].state!=='EXISTS')process.exitCode=1
}
