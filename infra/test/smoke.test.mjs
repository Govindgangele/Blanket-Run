import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {smoke} from '../smoke.mjs'

const paths=JSON.parse(readFileSync(new URL('../../shared/openapi.json',import.meta.url))).paths
function stub(change){
  const outputs={UserPoolId:'synthetic',AllowedOrigin:'https://demo.synthetic.amplifyapp.com',TableName:'BlanketRun',
    ApiOrigin:'https://synthetic.execute-api.ap-south-1.amazonaws.com',AppClientId:'app',ActiveRun:'demo-fixture'}
  const routes=Object.entries(paths).flatMap(([p,v])=>Object.keys(v).map(m=>({RouteKey:m.toUpperCase()+' /api'+p,
    AuthorizationType:'JWT',AuthorizerId:'auth'})))
  if(change==='public')routes.at(-1).AuthorizationType='NONE'
  const config=(_,op,...args)=>{
    if(op==='describe-stacks')return {Stacks:[{Tags:[{Key:'Project',Value:'BlanketRunDemo'}],
      StackStatus:'CREATE_COMPLETE',Outputs:Object.entries(outputs).map(([OutputKey,OutputValue])=>({OutputKey,OutputValue}))}]}
    if(op==='get-routes')return {Items:routes}
    if(op==='get-authorizers')return {Items:[{AuthorizerType:'JWT',AuthorizerId:'auth',
      JwtConfiguration:{Issuer:'https://cognito-idp.ap-south-1.amazonaws.com/synthetic',Audience:['app']}}]}
    if(op==='get-function-configuration'){
      const name=args.at(-1).split('-').at(-1)
      return {State:'Active',Handler:name+'.handler',Runtime:'nodejs24.x',Environment:{Variables:{
        APP_CLIENT_ID:'app',TABLE_NAME:'BlanketRun',ALLOWED_ORIGIN:outputs.AllowedOrigin,
        RUN_ID:change==='drift'&&name==='sweep'?'wrong':outputs.ActiveRun}}}
    }
    if(op==='get-schedule')return {State:'ENABLED',ScheduleExpression:'rate(1 minute)',Target:{Arn:'test:function:blanket-run-sweep'}}
    throw Error('Unexpected command')
  }
  const send=async(url,opts)=>{
    if(url.endsWith('/api/me'))return new Response(null,{status:change==='missing401'?200:401})
    if(opts.method==='OPTIONS')return new Response(null,{headers:{'access-control-allow-origin':
      change==='wide'?opts.headers.Origin:outputs.AllowedOrigin,'access-control-allow-headers':'authorization,content-type,idempotency-key'}})
    return new Response('<script src="/app.js"></script>',{headers:{'content-type':'text/html'}})
  }
  return [config,send]
}
test('read-only smoke validates both Lambdas, 24 JWT routes, auth rejection and the hosted SPA',async()=>{
  assert.equal((await smoke(...stub())).jwtRoutes,24)
})
for(const problem of ['public','drift','missing401','wide'])test('smoke catches '+problem,async()=>{
  await assert.rejects(smoke(...stub(problem)))
})
