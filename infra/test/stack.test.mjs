import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {App} from 'aws-cdk-lib'
import {DemoStack} from '../stack.ts'

test('isolated synthesis with temporary handlers, never a release asset', t=>{
  const temp = mkdtempSync(join(tmpdir(),'blanket-synth-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  for(const id of ['http','sweep']) writeFileSync(join(temp,id+'.mjs'),'export const handler=async()=>"'+id+'"')
  writeFileSync(join(temp,'private.txt'),'must not ship')
  const outdir=join(temp,'cdk.out'), app=new App({outdir,autoSynth:false})
  const stack=new DemoStack(app,temp)
  const assembly=app.synth()
  const {Resources:r,Outputs:o}=assembly.getStackArtifact(stack.artifactId).template
  if(process.env.BR_LINT_TEMPLATE)writeFileSync(process.env.BR_LINT_TEMPLATE,
    JSON.stringify(assembly.getStackArtifact(stack.artifactId).template,null,2),{flag:'wx'})
  const props=type=>Object.values(r).filter(x=>x.Type==='AWS::'+type).map(x=>x.Properties)
  const [table]=props('DynamoDB::Table')
  assert.equal(props('DynamoDB::Table').length,1)
  assert.equal(table.BillingMode,'PAY_PER_REQUEST')
  assert.deepEqual(table.KeySchema.map(a=>a.AttributeName),['PK','SK'])
  assert.equal(table.TimeToLiveSpecification.AttributeName,'ttlEpoch')
  assert.equal(props('Cognito::UserPool')[0].AdminCreateUserConfig.AllowAdminCreateUserOnly,true)
  assert.equal(props('Cognito::UserPoolClient')[0].GenerateSecret,false)
  const routes=props('ApiGatewayV2::Route')
  const spec=JSON.parse(readFileSync(new URL('../../shared/openapi.json',import.meta.url)))
  const expected=Object.entries(spec.paths).flatMap(([p,v])=>Object.keys(v).map(m=>m.toUpperCase()+' /api'+p))
  assert.deepEqual(routes.map(x=>x.RouteKey).sort(),expected.sort())
  assert.equal(routes.length,24)
  assert(routes.every(x=>x.AuthorizationType==='JWT'&&x.AuthorizerId.Ref==='Access'))
  assert.deepEqual(props('ApiGatewayV2::Authorizer')[0].JwtConfiguration.Audience,[{Ref:'WebClient'}])
  const cors=props('ApiGatewayV2::Api')[0].CorsConfiguration
  assert.deepEqual(cors.AllowOrigins,[o.AllowedOrigin.Value])
  assert(cors.AllowHeaders.includes('idempotency-key'))
  assert.deepEqual(cors.ExposeHeaders,['x-request-id'])
  assert.equal(props('Amplify::Branch')[0].EnableAutoBuild,false)
  const fns=props('Lambda::Function')
  assert.deepEqual(fns.map(f=>f.Handler).sort(),['http.handler','sweep.handler'])
  for(const f of fns) {
    assert.equal(f.Runtime,'nodejs24.x')
    assert.equal(r[f.Role['Fn::GetAtt'][0]].Type,'AWS::IAM::Role')
    assert.deepEqual(f.Environment.Variables,{TABLE_NAME:{Ref:'Ledger'},RUN_ID:{Ref:'RunId'},
      APP_CLIENT_ID:{Ref:'WebClient'}, ALLOWED_ORIGIN:o.AllowedOrigin.Value})
    const folder='asset.'+f.Code.S3Key.split('.')[0]
    assert.deepEqual(readdirSync(join(outdir,folder)),[f.Handler.split('.')[0]+'.mjs'])
  }
  const permissions=props('Lambda::Permission')
  assert.equal(permissions.length,1)
  assert.match(JSON.stringify(permissions[0].FunctionName),/http/i)
  assert.equal(props('Scheduler::Schedule')[0].ScheduleExpression,'rate(1 minute)')
  assert.match(JSON.stringify(props('Scheduler::Schedule')[0].Target.Arn),/sweep/i)
  assert.equal(props('Logs::LogGroup').length,3)
  assert(!JSON.stringify(props('ApiGatewayV2::Stage')).includes('Authorization'))
  const policies=JSON.stringify(props('IAM::Role'))
  assert.match(policies,/dynamodb:LeadingKeys/)
  assert.doesNotMatch(policies,/dynamodb:Scan|"Resource":"\*"|AmazonDynamoDBFullAccess/)
})
