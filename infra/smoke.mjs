// Opt-in, read-only checks against the reviewed deployment.
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {aws,stackName,requireDemo} from './aws.mjs'

export async function smoke(call=aws,request=fetch){
  const live=call('cloudformation','describe-stacks','--stack-name',stackName).Stacks[0]
  assert(live.Tags?.some(t=>t.Key==='Project'&&t.Value===stackName),'Wrong stack')
  assert(['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(live.StackStatus),'Stack is still updating')
  const o=Object.fromEntries(live.Outputs.map(t=>[t.OutputKey,t.OutputValue]))
  assert(/^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com$/.test(o.ApiOrigin))
  assert(/^https:\/\/demo\.[a-z0-9]+\.amplifyapp\.com$/.test(o.AllowedOrigin))
  const id=new URL(o.ApiOrigin).hostname.split('.')[0]
  const methods=JSON.parse(readFileSync(new URL('../shared/openapi.json',import.meta.url))).paths
  const expected=Object.keys(methods).flatMap(p=>Object.keys(methods[p]).map(m=>m.toUpperCase()+' /api'+p))
  const routes=call('apigatewayv2','get-routes','--api-id',id).Items
  assert.deepEqual(routes.map(r=>r.RouteKey).sort(),expected.sort())
  const authorizers=call('apigatewayv2','get-authorizers','--api-id',id).Items
  const jwt=authorizers.find(a=>a.AuthorizerType==='JWT'&&a.JwtConfiguration?.Issuer===
    'https://cognito-idp.ap-south-1.amazonaws.com/'+o.UserPoolId&&a.JwtConfiguration.Audience?.length===1
    &&a.JwtConfiguration.Audience[0]===o.AppClientId)
  assert(jwt&&routes.every(r=>r.AuthorizationType==='JWT'&&r.AuthorizerId===jwt.AuthorizerId),'Check JWT coverage')
  for(const name of ['http','sweep']){
    const f=call('lambda','get-function-configuration','--function-name','blanket-run-'+name)
    assert(f.Runtime==='nodejs24.x'&&f.Handler===name+'.handler'&&f.State==='Active','Check runtime and handler')
    const cfg=f.Environment?.Variables
    assert(cfg&&cfg.RUN_ID===o.ActiveRun&&cfg.TABLE_NAME===o.TableName&&cfg.APP_CLIENT_ID===o.AppClientId
      &&cfg.ALLOWED_ORIGIN===o.AllowedOrigin,'Lambda configuration mismatch')
  }
  const schedule=call('scheduler','get-schedule','--name','blanket-run-sweep-1min')
  assert(schedule.State==='ENABLED'&&schedule.ScheduleExpression==='rate(1 minute)'&&
    schedule.Target.Arn.endsWith(':function:blanket-run-sweep'),'Check timer target')
  const get=(url,options={})=>request(url,{...options,signal:AbortSignal.timeout(12000),redirect:'error'})
  assert.equal((await get(o.ApiOrigin+'/api/me')).status,401)
  const cors=origin=>get(o.ApiOrigin+'/api/orders/N',{method:'OPTIONS',headers:{Origin:origin,
    'Access-Control-Request-Method':'PATCH','Access-Control-Request-Headers':'authorization,content-type,idempotency-key'}})
  const approved=await cors(o.AllowedOrigin)
  assert(approved.ok&&approved.headers.get('access-control-allow-origin')===o.AllowedOrigin)
  const headers=(approved.headers.get('access-control-allow-headers')??'').toLowerCase().split(',').map(s=>s.trim())
  for(const h of ['authorization','content-type','idempotency-key'])assert(headers.includes(h))
  const other=await cors('https://unapproved.invalid')
  assert(!['*','https://unapproved.invalid'].includes(other.headers.get('access-control-allow-origin')))
  for(const page of ['/','/trips/BR-101']){
    const res=await get(o.AllowedOrigin+page)
    assert(res.ok&&res.headers.get('content-type')?.includes('text/html')&&/<script\b/i.test(await res.text()),'Web index or SPA fallback missing')
  }
  return {jwtRoutes:routes.length,unauthenticated:401,originRestricted:true,bothFunctionsAligned:true,
    scheduleConfigured:true,hostedIndex:true,deepLink:true}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{requireDemo('smoke');console.log(await smoke())}
  catch(err){console.error('Smoke check failed',err.name,err.stack?.match(/smoke\.mjs:\d+:\d+/)?.[0]??'');process.exitCode=1}
}
