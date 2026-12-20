import test from 'node:test'
import assert from 'node:assert/strict'
import {inventory} from '../inventory.mjs'
test('no credentials stops all follow-up requests',()=>{
  const rows=inventory(()=>{throw Error('Unavailable')})
  assert.deepEqual(rows.map(r=>r.state),['UNKNOWN'])
})
test('read-only inspection keeps denied calls distinct from confirmed absences',()=>{
  const rows=inventory((service,op)=>{
    assert.match(op,/^(list-|get-|describe-)/)
    if(service==='sts')return {Account:'000000000000'}
    if(service==='dynamodb')throw Error('access denied')
    if(service==='budgets')return {Budgets:[]}
    throw Object.assign(Error(),{missing:true})
  })
  assert.equal(rows.find(r=>r.name==='table').state,'UNKNOWN')
  assert.equal(rows.find(r=>r.name==='API').state,'MISSING')
  assert(!JSON.stringify(rows).includes('000000000000'))
})
test('an inaccessible parent does not make its children look absent',()=>{
  const rows=inventory(s=>{if(s==='sts')return {Account:'123456789012'};throw Error('denied')})
  for(const child of ['JWT','CORS','routes','client','TTL'])
    assert.equal(rows.find(r=>r.name===child).state,'UNKNOWN')
})
test('CLI pagination, application secret and email are handled safely',()=>{
  const stub=(svc,op,...args)=>{
    if(svc==='sts')return {Account:'123456789012'}
    if(op==='list-user-pools'||op==='list-user-pool-clients')assert(args.includes('--page-size'))
    if(op==='list-user-pools')return {UserPools:[{Id:'pool',Name:'blanket-run-users'}]}
    if(op==='list-user-pool-clients')return {UserPoolClients:[{ClientId:'client',ClientName:'blanket-run-web'}]}
    if(op==='describe-user-pool-client')return {UserPoolClient:{ClientId:'client',ClientSecret:'hidden-secret'}}
    if(op==='describe-budgets')return {Budgets:[{TimeUnit:'MONTHLY',BudgetType:'COST',BudgetLimit:{Unit:'USD',Amount:'5.00'},BudgetName:'test'}]}
    if(op==='describe-notifications-for-budget')return {Notifications:[{Threshold:80}]}
    if(op==='describe-subscribers-for-notification')return {Subscribers:[{SubscriptionType:'EMAIL',Address:'hidden@example.com'}]}
    throw Object.assign(Error('missing'),{missing:true})
  }
  const rows=inventory(stub)
  assert.match(rows.find(r=>r.name==='client').detail,/UNSAFE/)
  assert.equal(rows.at(-1).state,'EXISTS')
  assert.doesNotMatch(JSON.stringify(rows),/hidden-secret|hidden@example|123456789012/)
})
