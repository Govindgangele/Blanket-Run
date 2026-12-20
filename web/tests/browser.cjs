// Optional browser check. Run with a loopback Vite dev server and the host Playwright runtime.
// Scripted responses test the web app, not any domain transitions, live identities or API guarantees.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const boards = require('../../fixtures/boards.json')
const previews = require('../../fixtures/previews.json')
const {paths} = require('../../shared/openapi.json')
const url='http://127.0.0.1:5173/'
const cors={'Access-Control-Allow-Origin':url.slice(0,-1),
  'Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type, Idempotency-Key'}

// Check what actually left the page, including the two same-key replays.
function checkWrites(writes) {
  const operations=Object.entries(paths).flatMap(([template,methods])=>
    Object.entries(methods).filter(([,op])=>op.requestBody).map(([method,op])=>({
      method:method.toUpperCase(),op,
      path:new RegExp('^'+template.replace(/\{\w+\}/g,'[A-Za-z0-9_-]{1,64}')+'$'),
    })))
  const observed=new Set()
  for(const write of writes) {
    const route=operations.find(r=>r.method===write.method && r.path.test(write.path))
    assert.ok(route,write.method+' '+write.path)
    const {op}=route
    observed.add(op.operationId)
    assert.equal(write.contentType,'application/json')
    assert.equal(write.authorized,true)
    assert.match(write.key,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
    const body=JSON.parse(write.body)
    const schema=op.requestBody.content['application/json'].schema
    for(const field of schema.required) assert.ok(Object.hasOwn(body,field),op.operationId+' needs '+field)
    for(const [field,value] of Object.entries(body)) {
      const spec=schema.properties[field]
      const label=op.operationId+'.'+field
      assert.ok(spec,label)
      if(spec.type==='array') {
        assert.ok(Array.isArray(value) && value.length>=spec.minItems && value.length<=spec.maxItems,label)
        assert.equal(new Set(value).size,value.length,label)
        for(const item of value) assert.match(item,new RegExp(spec.items.pattern),label)
      } else if(spec.type==='integer') {
        assert.ok(Number.isSafeInteger(value),label)
        if(spec.minimum!==undefined) assert.ok(value>=spec.minimum,label)
        if(spec.maximum!==undefined) assert.ok(value<=spec.maximum,label)
        if(spec.not) assert.notEqual(value,spec.not.const,label)
      } else {
        assert.equal(typeof value,spec.type,label)
        if(spec.pattern) assert.match(value,new RegExp(spec.pattern),label)
        if(spec.enum) assert.ok(spec.enum.includes(value),label)
        if(spec.minLength) assert.ok(value.length>=spec.minLength,label)
        if(spec.maxLength) assert.ok(value.length<=spec.maxLength,label)
        if(spec.format==='date-time') assert.ok(Number.isFinite(Date.parse(value)),label)
      }
    }
  }
  assert.deepEqual(observed,new Set(operations.map(r=>r.op.operationId)))
  console.log('Checked headers, routes and bodies of '+writes.length+' intercepted writes across '+observed.size+' OpenAPI operations.')
}

async function run(page) {
  const writes=[],errors=[]
  const epoch=Date.parse(boards.waiting.serverTime)
  let current,reply,preview,site,candidates
  function set(role,scene,siteId='NORTH') {
    site=siteId
    candidates=previews.review
    current=structuredClone(boards[scene])
    current.role=role
    current.serverTime=boards.waiting.serverTime
    if (role!=='WAREHOUSE') delete current.wh
    if (role==='SHELTER') {
      current.orders=current.orders.filter(o=>o.siteId===site)
      current.trips=current.trips.filter(t=>t.destinationId===site)
    }
    if (role==='VOLUNTEER') {
      current.orders=[]
      if (['claimed','picked','review','rerouted','acknowledged'].includes(scene)) current.slotTripId=current.trips[0].id
    }
    preview={...previews.waiting,expectedVersion:current.wh?.version}
  }
  const time=()=>new Date(epoch+Date.now()-started).toISOString()
  let started=Date.now()
  page.setDefaultTimeout(20000)
  page.on('pageerror',e=>errors.push(e.message))
  // Mount the real Console without a Cognito session. The dev selectors cannot submit commands.
  await page.route('**/src/Demo.tsx*',route=>route.fulfill({contentType:'text/javascript',
    body:"export { Demo } from '/tests/ConsoleFixture.tsx'"}))
  await page.route('https://dispatch.invalid/**',async route=>{
    const request=route.request()
    const target=new URL(request.url())
    if(!target.pathname.startsWith('/api/') || target.search) {
      errors.push('Unexpected URL in the write suite')
      return route.abort()
    }
    const path=target.pathname.slice(4)
    const respond=(json,status=200)=>route.fulfill({status,json,headers:cors})
    if (request.method()==='OPTIONS') return route.fulfill({status:204,headers:cors})
    if (request.method()==='GET') {
      if (path==='/me') return respond({role:current.role,actorRef:current.role==='VOLUNTEER'?'V01':current.role,siteId:site,serverTime:time()})
      if (path==='/board') return respond({...current,serverTime:time()})
      if (path.endsWith('/candidates')) return respond(candidates)
      if (path==='/allocation-preview') return respond(preview)
      if (path.endsWith('/events')) return respond({items:[]})
      return respond({},404)
    }
    const headers=request.headers()
    const key=headers['idempotency-key']
    writes.push({path,key,body:request.postData(),method:request.method(),
      authorized:headers.authorization==='Bearer test-only',contentType:headers['content-type']})
    if (reply==='drop') return route.abort()
    if (['TAKEN','QUEUE_CHANGED','ROUTE_CHANGED','ACK_REQUIRED','COUNT_MISMATCH','WRONG_STATE'].includes(reply))
      return respond({code:reply,message:'Conflict',retryable:false},409)
    const resourceId=path.startsWith('/trips/')?'BR-101':path.startsWith('/orders')?'N':'WH'
    const version=(request.postDataJSON().expectedVersion??0)+1
    return respond({op:reply,version,eventId:'event-1',resourceId,serverTime:time(),
      ...(reply==='allocate' && {tripIds:{N:'BR-101'}})},reply==='createOrder'?201:200)
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const fill=(name,value)=>page.locator('dialog [name='+name+']').fill(value)
  const see=text=>page.getByText(text,{exact:false}).first().waitFor()
  const fresh=async(role,scene,siteId)=>{
    set(role,scene,siteId)
    started=Date.now()
    await page.goto(url)
    await see('Updated ')
  }
  const send=async(op,path)=>{
    const count=writes.length
    reply=op
    await click('Review details')
    await click('Confirm')
    await see('event-1')
    assert.equal(writes.length,count+1)
    const last=writes.at(-1)
    assert.equal(last.path,path)
    assert.match(last.key,/^[a-f0-9-]{36}$/)
    assert.equal(last.method,op==='editOrder'?'PATCH':'POST')
    await see('Updated ')
    return JSON.parse(last.body)
  }

  await fresh('WAREHOUSE','waiting')
  await click('Record stock')
  await fill('delta','10')
  await fill('reference','D-123')
  await fill('reason','Winter donation')
  reply='drop'
  await click('Review details')
  await click('Confirm')
  await see('Outcome unknown')
  await page.reload()
  await see('Retry same request')
  assert.ok(await button('Record stock').isDisabled())
  reply='stock'
  await click('Retry same request')
  await see('event-1')
  assert.deepEqual(writes[0],writes[1])
  assert.equal(writes[0].path,'/stock')
  assert.equal(JSON.parse(writes[0].body).delta,10)
  await click('Dismiss')
  await click('Pause dispatch')
  await fill('reason','Recount')
  assert.equal((await send('pause','/warehouse/pause')).paused,true)
  await click('Dismiss')
  await click('Approve allocation')
  await click('Review details')
  reply='QUEUE_CHANGED'
  await click('Confirm')
  await see('Requests or stock changed')
  await click('Dismiss')
  await click('Approve allocation')
  const allocation=await send('allocate','/allocate')
  assert.deepEqual(allocation,{expectedVersion:1,winners:['N'],validUntil:preview.validUntil})
  await fresh('WAREHOUSE','waiting')
  await click('Approve allocation')
  await click('Review details')
  current.wh.version++
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await see('Stock or demand changed')
  assert.ok(await button('Confirm').isDisabled())
  await page.keyboard.press('Escape')
  await fresh('WAREHOUSE','waiting')
  await click('Approve allocation')
  await click('Review details')
  started-=31000
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await page.getByRole('dialog').getByText(/Preview expired/).waitFor()
  assert.ok(await button('Confirm').isDisabled())
  await page.keyboard.press('Escape')

  await fresh('SHELTER','rerouted')
  await click('New request')
  await fill('quantity','12')
  await fill('receiveBy','2026-12-19T21:00')
  const request=await send('createOrder','/orders')
  assert.equal(request.receiveBy,'2026-12-19T15:30:00.000Z')
  await fresh('SHELTER','waiting')
  await click('Edit request')
  await fill('quantity','21')
  assert.equal((await send('editOrder','/orders/N')).quantity,21)
  await fresh('SHELTER','claimed')
  await click('Cancel request')
  await fill('reason','Covered')
  assert.equal((await send('cancelOrder','/orders/N/cancel')).expectedTripVersion,2)

  await fresh('VOLUNTEER','reserved')
  await click('Claim trip')
  await page.locator('[name=capacity]').check()
  await click('Review details')
  reply='TAKEN'
  current.trips=[]
  await click('Confirm')
  await see('Already claimed')
  await see('No trips available')
  set('VOLUNTEER','reserved')
  await click('Refresh board')
  await see('New trips available')
  await click('Claim trip')
  await page.locator('[name=capacity]').check()
  set('VOLUNTEER','claimed')
  assert.deepEqual(await send('claim','/trips/BR-101/claim'),{expectedVersion:1})
  await see('Pickup hold')
  await click('Give up claim')
  set('VOLUNTEER','reserved')
  await send('unclaim','/trips/BR-101/unclaim')
  await see('Claim trip')
  await fresh('WAREHOUSE','reserved')
  await click('Release reservation')
  await fill('reason','Warehouse issue')
  await send('release','/trips/BR-101/release')
  await fresh('WAREHOUSE','claimed')
  await click('Verify pickup')
  await fill('label','BR-101')
  await fill('driverRef','V01')
  await click('Review details')
  await page.context().setOffline(true)
  await page.getByRole('dialog').getByText(/Refresh the board/).waitFor()
  assert.ok(await button('Confirm').isDisabled())
  await page.keyboard.press('Escape')
  await page.context().setOffline(false)
  await see('Updated ')
  await click('Verify pickup')
  await fill('label','BR-101')
  await fill('driverRef','V01')
  set('WAREHOUSE','picked')
  const pickup=await send('pickup','/trips/BR-101/pickup')
  assert.deepEqual(pickup,{expectedVersion:2,label:'BR-101',driverRef:'V01'})
  await see('In transit')
  assert.equal(await button('Verify pickup').count(),0)
  assert.equal(new Set(writes.map(w=>w.key)).size,writes.length-1)
  assert.equal(writes.length,13)
  console.log('Passed the ten pre-departure operations and recovery checks.')

  const check=name=>page.locator('dialog [name='+name+']').check()
  const pressFocus=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  const tripPath='/trips/BR-101/'
  const count=async(quantity='20')=>{
    await fill('label','BR-101')
    await fill('countedQuantity',quantity)
    await click('Review details')
  }
  const noButton=async name=>assert.equal(await button(name).count(),0)

  // A former destination cannot finish an open receipt dialog after a refresh.
  await fresh('SHELTER','picked')
  await click('Receive blankets')
  await count()
  set('SHELTER','rerouted')
  await pressFocus()
  await see('Action unavailable')
  assert.ok(await button('Confirm').isDisabled())
  assert.ok(!(await page.locator('main').innerText()).includes('River Shelter'))
  await page.keyboard.press('Escape')
  await noButton('Receive blankets')

  await fresh('SHELTER','picked')
  await click('Report an issue')
  await fill('reason','Another donor covered this request')
  set('SHELTER','review')
  assert.equal((await send('report',tripPath+'report')).expectedRouteRevision,1)
  await noButton('Receive blankets')
  await fresh('WAREHOUSE','review')
  await click('Resume delivery')
  await check('agreement')
  await check('intact')
  await fill('reason','Resolved at gate')
  assert.match((await send('resume',tripPath+'resume')).reason,/20 intact/)

  await fresh('WAREHOUSE','review')
  await click('Reroute trip')
  await check('agreement')
  await fill('reason','Confirmed by phone')
  await click('Review details')
  current.wh.version++
  await pressFocus()
  await see('Action unavailable')
  assert.ok(await button('Confirm').isDisabled())
  await page.keyboard.press('Escape')
  await fresh('WAREHOUSE','review')
  await click('Reroute trip')
  await check('agreement')
  await fill('reason','Confirmed again')
  set('WAREHOUSE','rerouted')
  const moved=await send('reroute',tripPath+'reroute')
  assert.equal(moved.orderId,'R')
  assert.equal(moved.queueVersion,previews.review.queueVersion)
  await see('Route changed')
  await fresh('SHELTER','rerouted','RIVER')
  await noButton('Receive blankets')
  await fresh('VOLUNTEER','rerouted')
  await click('Accept route')
  await check('stopped')
  set('VOLUNTEER','acknowledged')
  assert.deepEqual(await send('acknowledge',tripPath+'acknowledge'),{expectedVersion:5,expectedRouteRevision:2})
  await noButton('Accept route')

  // A competing report wins after the review step. The client must not display a receipt.
  await fresh('SHELTER','picked')
  await click('Receive blankets')
  await count()
  set('SHELTER','review')
  reply='WRONG_STATE'
  await click('Confirm')
  await see('The record changed')
  await see('Delivery on hold')
  await noButton('Receive blankets')
  assert.equal(await page.locator('.receipt').count(),0)

  await fresh('SHELTER','picked')
  await click('Receive blankets')
  await count('19')
  await see('No delivery receipt')
  await noButton('Confirm')
  reply='report'
  await click('Send report')
  await see('Incident report confirmed')
  assert.equal(writes.at(-1).path,tripPath+'report')
  assert.match(JSON.parse(writes.at(-1).body).reason,/19 usable/)

  // An accepted receipt can be recovered with its original key even after the trip closes.
  await fresh('SHELTER','acknowledged','RIVER')
  await click('Receive blankets')
  await count()
  reply='drop'
  set('SHELTER','delivered','RIVER')
  await click('Confirm')
  await see('Outcome unknown')
  await page.reload()
  await see('Retry same request')
  reply='receive'
  await click('Retry same request')
  await see('Delivery receipt')
  await see('event-1')
  assert.deepEqual(writes.at(-1),writes.at(-2))
  assert.equal(writes.at(-1).path,tripPath+'receive')
  assert.deepEqual(JSON.parse(writes.at(-1).body),{expectedVersion:6,expectedRouteRevision:2,label:'BR-101',countedQuantity:20})
  await noButton('Receive blankets')

  await fresh('WAREHOUSE','review')
  candidates={queueVersion:current.wh.version,orderIds:[]}
  await click('Refresh candidates')
  await see('No matching request')
  await noButton('Reroute trip')
  await click('Start return')
  await fill('reason','No other site available')
  const returning={...current.trips[0],state:'RETURNING',version:5,routeRevision:2,issue:undefined}
  current.trips=[returning]
  assert.equal((await send('start-return',tripPath+'start-return')).expectedRouteRevision,1)
  await click('Dismiss')
  await click('Check in return')
  await check('damaged')
  await count()
  await see('No blankets will be restocked')
  reply='report'
  current.trips=[{...returning,version:6,issue:'Damaged'}]
  await click('Send report')
  await see('Return incident open')
  await noButton('Check in return')
  assert.equal(writes.at(-1).path,tripPath+'report')

  // Independent intact return. There is no UI for clearing an existing incident.
  await fresh('WAREHOUSE','review')
  current.trips=[returning]
  await click('Refresh board')
  await click('Check in return')
  await fill('label','BR-101')
  await fill('countedQuantity','20')
  current.trips=[{...returning,state:'RETURNED',version:6}]
  current.wh={...current.wh,onHand:20,out:0,version:4}
  assert.equal((await send('confirm-return',tripPath+'confirm-return')).countedQuantity,20)
  await see('Return receipt')
  await noButton('Check in return')
  assert.equal(new Set(writes.map(w=>w.key)).size,writes.length-2)
  checkWrites(writes)
  assert.deepEqual(errors,[])
  console.log('Passed all seven post-pickup operations, stale reviews, conflicts, discrepancy reports and receipt replay.')
}

;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try {
    const page=await browser.newPage({viewport:{width:360,height:800}})
    await run(page)
  } finally { await browser.close() }
})().catch(error=>{console.error(error);process.exitCode=1})
