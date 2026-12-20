import test from 'node:test'
import assert from 'node:assert/strict'
import {api} from '../scripts/api.mjs'

const host='https://synthetic.execute-api.ap-south-1.amazonaws.com'
test('business conflicts are terminal, with a single /api prefix and Bearer token',async()=>{
  let calls=0
  const call=api(host,async(url,r)=>{
    calls++
    assert.equal(url,host+'/api/trips/T/claim')
    assert.equal(r.headers.authorization,'Bearer synthetic')
    assert.equal(r.redirect,'error')
    return Response.json({code:'TAKEN',retryable:false},{status:409})
  })
  const result=await call({token:'synthetic',sub:'fake'},'/trips/T/claim',{expectedVersion:1})
  assert.equal(calls,1)
  assert.equal(result.status,409)
  assert.match(result.key,/^[0-9a-f-]{36}$/)
})
test('429 and transient 503 retry at most twice with a stable request key',async()=>{
  const sent=[]
  const call=api(host,async(url,r)=>{
    sent.push([r.headers['idempotency-key'],r.body])
    return Response.json({},{status:sent.length===1?429:503})
  })
  await assert.rejects(call({token:'synthetic'},'/trips/T/claim',{expectedVersion:1}),/Unresolved/)
  assert.equal(sent.length,3)
  assert.deepEqual(sent[0],sent[1])
  assert.deepEqual(sent[1],sent[2])
})
test('an unwanted URL cannot carry credentials away from the API',async()=>{
  let sent=false
  const call=api(host,async()=>{sent=true})
  await assert.rejects(call({token:'synthetic'},'https://unapproved.invalid'))
  assert.equal(sent,false)
})
