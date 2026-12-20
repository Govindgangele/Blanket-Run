import { readFileSync } from 'node:fs'
import {
  Stack, CfnParameter, CfnOutput, RemovalPolicy, Duration, Tags,
  aws_amplify as amplify, aws_apigatewayv2 as api, aws_cognito as cognito,
  aws_dynamodb as ddb, aws_iam as iam, aws_lambda as lambda,
  aws_logs as logs, aws_scheduler as scheduler
} from 'aws-cdk-lib'
import type { Construct } from 'constructs'

export const region = 'ap-south-1'
const spec = JSON.parse(readFileSync(new URL('../shared/openapi.json', import.meta.url), 'utf8'))

export class DemoStack extends Stack {
  constructor(scope: Construct, assetDir: string) {
    super(scope, 'BlanketRunDemo', { env: { region }, description: 'Blanket Run v4 isolated demo' })
    Tags.of(this).add('Project', 'BlanketRunDemo')
    const runId = new CfnParameter(this, 'RunId', {
      type: 'String', allowedPattern: 'demo-[a-z0-9-]{8,48}'
    }).valueAsString
    const source = new CfnParameter(this, 'SourceCommit', {
      type: 'String', allowedPattern: '[a-f0-9]{40}'
    }).valueAsString
    const table = new ddb.CfnTable(this, 'Ledger', {
      tableName: 'BlanketRun', billingMode: 'PAY_PER_REQUEST',
      attributeDefinitions: ['PK', 'SK'].map(attributeName => ({attributeName, attributeType: 'S'})),
      keySchema: [{attributeName:'PK',keyType:'HASH'}, {attributeName:'SK',keyType:'RANGE'}],
      timeToLiveSpecification: {attributeName:'ttlEpoch',enabled:true}
    })
    table.applyRemovalPolicy(RemovalPolicy.RETAIN)
    const pool = new cognito.CfnUserPool(this, 'Pool', {
      userPoolName:'blanket-run-users', adminCreateUserConfig:{allowAdminCreateUserOnly:true},
      usernameConfiguration: {caseSensitive:false},
      policies:{ passwordPolicy: {minimumLength:14,requireUppercase:true,requireLowercase:true,
        requireSymbols:true,requireNumbers:true,temporaryPasswordValidityDays:1} }
    })
    const client = new cognito.CfnUserPoolClient(this,'WebClient',{
      userPoolId:pool.ref,clientName:'blanket-run-web',generateSecret:false,
      explicitAuthFlows:['ALLOW_USER_PASSWORD_AUTH','ALLOW_USER_SRP_AUTH','ALLOW_REFRESH_TOKEN_AUTH'],
      preventUserExistenceErrors:'ENABLED',enableTokenRevocation:true
    })
    const app = new amplify.CfnApp(this,'WebApp',{
      name:'blanket-run',platform:'WEB',
      customRules:[{source:'</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|mjs|png|txt|svg|woff|woff2|ttf|map|json|webp|webmanifest|html)$)([^.]+$)/>',
        target:'/index.html', status:'200'}]
    })
    const branch = 'demo'
    new amplify.CfnBranch(this,'WebBranch',{appId:app.attrAppId,branchName:branch,enableAutoBuild:false})
    const origin = 'https://' + branch + '.' + app.attrDefaultDomain
    const httpApi = new api.CfnApi(this, 'Dispatch', {
      name:'blanket-run-api', protocolType:'HTTP',
      corsConfiguration:{allowOrigins:[origin],allowMethods:['GET','PATCH','POST','OPTIONS'],
        allowHeaders:['authorization','content-type','idempotency-key'],
        exposeHeaders:['x-request-id'],maxAge:600}
    })
    const auth = new api.CfnAuthorizer(this,'Access',{
      apiId:httpApi.ref, name:'blanket-run-jwt', authorizerType:'JWT',
      identitySource:['$request.header.Authorization'],
      jwtConfiguration:{ audience:[client.ref],
        issuer:'https://cognito-idp.' + region + '.amazonaws.com/' + pool.ref }
    })
    const service = (id:'http'|'sweep') => {
      const name='blanket-run-'+id
      const logGroup = new logs.LogGroup(this,id+'Logs',{
        logGroupName:'/aws/lambda/'+name,retention:logs.RetentionDays.ONE_WEEK,
        removalPolicy:RemovalPolicy.DESTROY
      })
      const role=new iam.Role(this,id+'Role',{
        assumedBy:new iam.ServicePrincipal('lambda.amazonaws.com'),
        inlinePolicies:{runtime:new iam.PolicyDocument({statements:[
          new iam.PolicyStatement({resources:[table.attrArn],actions:[
            'dynamodb:GetItem','dynamodb:BatchGetItem','dynamodb:Query','dynamodb:PutItem',
            'dynamodb:DeleteItem','dynamodb:UpdateItem','dynamodb:ConditionCheckItem'
          ],conditions:{'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['NET#'+runId]},
            Null:{'dynamodb:LeadingKeys':'false'}}}),
          new iam.PolicyStatement({resources:[logGroup.logGroupArn],
            actions:['logs:CreateLogStream','logs:PutLogEvents']})
        ]})}
      })
      // Only the two inspected, bundled entrypoints can enter the asset.
      const fn=new lambda.Function(this,id,{
        functionName:name, runtime:lambda.Runtime.NODEJS_24_X,handler:id+'.handler',role,
        code:lambda.Code.fromAsset(assetDir,{exclude:['**','!'+id+'.mjs']}),
        memorySize:256,timeout:Duration.seconds(id==='http'?20:45),
        environment:{TABLE_NAME:table.ref,RUN_ID:runId,APP_CLIENT_ID:client.ref,ALLOWED_ORIGIN:origin},
        logGroup, loggingFormat:lambda.LoggingFormat.JSON, systemLogLevelV2:lambda.SystemLogLevel.WARN
      })
      // Inline policies live on the role. Role.GetAtt already orders its creation.
      fn.node.defaultChild?.node.removeDependency(role)
      return fn
    }
    const http=service('http'), sweep=service('sweep')
    http.addPermission('FromApi',{principal:new iam.ServicePrincipal('apigateway.amazonaws.com'),
      sourceArn:'arn:'+this.partition+':execute-api:'+region+':'+this.account+':'+httpApi.ref+'/*/*/api/*'})
    const integration=new api.CfnIntegration(this,'Integration',{
      apiId:httpApi.ref,integrationType:'AWS_PROXY',integrationUri:http.functionArn,
      payloadFormatVersion:'2.0',timeoutInMillis:25000
    })
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, operation] of Object.entries(methods as Record<string,{operationId:string}>)) {
        if (!operation.operationId) continue
        new api.CfnRoute(this,'Route-'+operation.operationId,{
          apiId:httpApi.ref,routeKey:method.toUpperCase()+' /api'+path,
          target:'integrations/'+integration.ref,authorizationType:'JWT',authorizerId:auth.ref
        })
      }
    }
    const accessLogs=new logs.LogGroup(this,'AccessLogs',{
      retention:logs.RetentionDays.ONE_WEEK,removalPolicy:RemovalPolicy.DESTROY
    })
    new api.CfnStage(this,'Stage',{apiId:httpApi.ref,stageName:'$default',autoDeploy:true,
      accessLogSettings:{destinationArn:accessLogs.logGroupArn,format:JSON.stringify({
        requestId:'$context.requestId',route:'$context.routeKey',
        status:'$context.status',durationMs:'$context.responseLatency'
      })}
    })
    const timer=new iam.Role(this,'TimerRole',{
      assumedBy:new iam.ServicePrincipal('scheduler.amazonaws.com',{
        conditions:{StringEquals:{'aws:SourceAccount':this.account}}
      }),
      inlinePolicies:{invoke:new iam.PolicyDocument({statements:[
        new iam.PolicyStatement({actions:['lambda:InvokeFunction'],resources:[sweep.functionArn]})
      ]})}
    })
    new scheduler.CfnSchedule(this,'EveryMinute',{
      name:'blanket-run-sweep-1min',scheduleExpression:'rate(1 minute)',
      flexibleTimeWindow:{mode:'OFF'},state:'ENABLED',
      target:{arn:sweep.functionArn,roleArn:timer.roleArn,input:'{}',
        retryPolicy:{maximumEventAgeInSeconds:60,maximumRetryAttempts:1}}
    })
    for (const [key,value] of Object.entries({
      TableName:table.ref,UserPoolId:pool.ref,AppClientId:client.ref,ApiOrigin:httpApi.attrApiEndpoint,
      AllowedOrigin:origin,WebAppId:app.attrAppId,WebBranchName:branch,ActiveRun:runId,DeployedCommit:source
    })) new CfnOutput(this,key,{value})
  }
}
