// Optional local Chrome check. Every request is intercepted. No credentials or AWS calls.
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {chromium}=require('playwright')
const boards=require('../../fixtures/boards.json')
const root=join(__dirname,'..')
const app='https://web.invalid'
const origin='https://dispatch.invalid'
const settings={VITE_API_URL:origin,VITE_USER_POOL_ID:'ap-south-1_Example',VITE_CLIENT_ID:'example123'}
const uuid='ed1de677-36fc-4a29-a561-7330df83cb31'
const errors=[]

// Only the last in-memory test build substitutes SDK calls. Production code has no test switch.
const scriptedAuth={
  name:'scripted-auth-test',enforce:'pre',
  resolveId(id) { if (id==='aws-amplify/auth') return '\0test-auth' },
  load(id) {
    if (id!=='\0test-auth') return
    return `
      export async function fetchAuthSession() {
        if (window.unavailable) throw Error('internal diagnostic')
        if (window.deferLookup) {
          window.deferLookup=false
          await new Promise(resolve=>window.finishLookup=resolve)
        }
        return sessionStorage.getItem('test-user') ? {userSub:'local',tokens:{accessToken:'test-access',idToken:'unused'}} : {}
      }
      export async function signIn() {
        return {isSignedIn:false,nextStep:{signInStep:'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED'}}
      }
      export async function confirmSignIn() {
        sessionStorage.setItem('test-user','local')
        return {isSignedIn:true}
      }
      export async function signOut() {
        if (window.failExit) throw Error('exit failed')
        sessionStorage.removeItem('test-user')
      }
    `
  },
}

async function bundle(configured,scripted=false) {
  const {build}=await import('vite')
  process.env.VITE_UNRELATED_TEST='unrelated-env-marker'
  for(const [key,value] of Object.entries(settings)) process.env[key]=configured?value:''
  const output=await build({root,envDir:false,logLevel:'error',
    plugins:scripted?[scriptedAuth]:[],build:{write:false}})
  const files=new Map()
  for(const asset of [output].flat().flatMap(x=>x.output)) {
    if(asset.type==='chunk') {
      assert.doesNotMatch(asset.code,/Synthetic · Practice|Sample account|127\.0\.0\.1:4100|BR-101|unrelated-env-marker/)
      if (!scripted) assert.doesNotMatch(asset.code,/test-access|test-user/)
    }
    files.set(asset.fileName,asset.code||asset.source)
  }
  assert.ok(files.has('THIRD_PARTY_LICENSES.md'))
  return files
}

async function open(browser,files,api,hash='') {
  const page=await browser.newPage({viewport:{width:360,height:800},serviceWorkers:'block'})
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    const path=url.pathname.slice(1)||'index.html'
    if(url.origin===origin && api) return api(route,url)
    if(url.origin!==app) { errors.push('Unexpected external request');return route.abort() }
    if(path.startsWith('fonts/')) return route.fulfill({path:join(root,'public',path)})
    const body=files.get(path)
    if(!body) return route.abort()
    const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':
      path.endsWith('.png')?'image/png':'text/html'
    return route.fulfill({body:typeof body==='string'?body:Buffer.from(body),contentType:type})
  })
  await page.goto(app+'/'+hash)
  return page
}

const button=(page,name)=>page.getByRole('button',{name,exact:true})
const see=(page,text)=>page.getByText(text,{exact:false}).first().waitFor()
async function fits(page) {
  await page.evaluate(()=>document.fonts.ready)
  assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog')].
    every(el=>el.scrollWidth<=el.clientWidth+1)), 'Horizontal overflow at '+page.viewportSize().width)
}
async function signin(page) {
  await page.getByLabel('Username').fill('fictional')
  await page.getByLabel('Password',{exact:true}).fill('temporary')
  await button(page,'Sign in').click()
  const password=page.getByLabel('New password',{exact:true})
  await password.waitFor()
  assert.ok(await password.evaluate(el=>el===document.activeElement))
  await password.fill('example')
  const confirm=page.getByLabel('Confirm new password')
  await confirm.fill('different')
  await button(page,'Set password').click()
  await see(page,'must match')
  await confirm.fill('example')
  await button(page,'Set password').click()
  await see(page,'Updated ')
}

async function workflows(browser,files) {
  let role='WAREHOUSE',status=200,attempts=0,offered=false,wrongSite=false,preview=false,slow,hold=false
  let receiptAttempts=0
  const north=boards.picked
  const trip={...north.trips[0],id:uuid,driverRef:'V01'}
  const api=async(route,url)=>{
    if(url.pathname.endsWith('/receive')) receiptAttempts++
    const headers={'Access-Control-Allow-Origin':app,'Access-Control-Allow-Headers':'authorization',
      'Access-Control-Allow-Methods':'GET, OPTIONS'}
    const req=route.request()
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers})
    if(req.method()!=='GET' || req.headers().authorization!=='Bearer test-access') {
      errors.push('Unexpected request method or token')
      return route.abort()
    }
    const respond=(json,code=200)=>route.fulfill({json,headers,status:code})
    if(url.pathname==='/api/me') {
      attempts++
      if(status!==200) return respond({},status)
      return respond({role,serverTime:north.serverTime,actorRef:role==='VOLUNTEER'?'V01':uuid,
        siteId:role==='SHELTER'?'NORTH':undefined})
    }
    if(url.pathname==='/api/board') {
      if (slow) await slow
      const out={...north,trips:[trip],orders:north.orders.map(o=>o.tripId?{...o,tripId:uuid}:o),role}
      if(role!=='WAREHOUSE') delete out.wh
      if(role==='VOLUNTEER') {
        out.orders=[]
        if(offered) out.trips=boards.reserved.trips
        else {
          out.slotTripId=uuid
          out.trips=hold ? [{...boards.claimed.trips[0],id:uuid,pickupAddress:'Fictional pickup',
            contact:'Fictional dispatch',expiresAt:new Date(Date.parse(north.serverTime)+1700).toISOString()}] :
            [{...trip,address:'Fictional gate',contact:'Fictional dispatch'}]
        }
      }
      if(role==='SHELTER' && !wrongSite) out.orders=out.orders.filter(o=>o.siteId==='NORTH')
      return respond(out)
    }
    if(url.pathname==='/api/allocation-preview') {
      if (!preview) return respond({},503)
      return respond({expectedVersion:north.wh.version,remainingAvailable:0,winners:[],
        validUntil:new Date(Date.parse(north.serverTime)+30000).toISOString(),
        skipped:[{orderId:'R',reason:'Insufficient available stock'}]})
    }
    if(url.pathname==='/api/trips/'+uuid+'/events') {
      const next=url.searchParams.get('cursor')==='a+b='
      return respond({items:[{eventId:next?'event-two':'event-one',role:'WAREHOUSE',op:'pickup',tripId:uuid,
        at:north.serverTime,routeRevision:1,quantity:20}],nextCursor:next?undefined:'a+b='})
    }
    return respond({},404)
  }

  const page=await open(browser,files,api,'#activity')
  await signin(page)
  await see(page,'event-one')
  assert.equal(await page.evaluate(()=>document.activeElement.id),'activity')
  await button(page,'Next events').click()
  await see(page,'event-two')
  await button(page,'Previous').click()
  await see(page,'event-one')
  await button(page,'Refresh events').click()
  await see(page,'event-one')
  await page.reload()
  await see(page,'event-one')
  await see(page,'Details unavailable')
  preview=true
  await button(page,'Retry').click()
  await see(page,'Insufficient available stock')
  for(const width of [360,768,1366]) {
    await page.setViewportSize({width,height:850})
    await fits(page)
    await page.screenshot({path:join(root,'test-results','stage4-board-'+width+'.png'),fullPage:true})
  }
  await page.setViewportSize({width:360,height:800})
  await page.getByRole('link',{name:'Trips',exact:true}).press('Enter')
  await page.waitForFunction(()=>document.activeElement.id==='trips')
  await page.keyboard.press('Tab')
  assert.ok(await page.getByLabel('Trip filter').evaluate(el=>el===document.activeElement))
  const record=button(page,'Record stock')
  await record.press('Enter')
  await page.waitForFunction(()=>document.activeElement.id==='action-heading')
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.querySelector('dialog'))
  assert.ok(await record.evaluate(el=>el===document.activeElement))
  const independent=await open(browser,files,api)
  await button(independent,'Sign in').waitFor()
  assert.equal(await independent.locator('header').count(),0)
  await independent.close()
  console.log('Passed simulated invitation, reload, independent context, deep link, pagination, keyboard and UUID layout at 360/768/1366.')

  const refresh=()=>button(page,'Refresh board').click()
  role='VOLUNTEER'
  await refresh()
  await see(page,'Fictional gate')
  assert.equal(new URL(page.url()).hash,'#volunteer')
  assert.equal(await page.locator('nav').count(),0)
  await fits(page)
  const before=attempts
  status=503
  // Wait for an actual foreground poll, without pressing Refresh.
  await see(page,'Could not refresh (503)')
  assert.ok(attempts>before)
  const privateHidden=async()=>{
    assert.doesNotMatch(await page.locator('body').innerText(),/Fictional gate|Fictional pickup|Fictional dispatch/)
  }
  await privateHidden()
  assert.ok(await button(page,'Report an issue').isDisabled())
  status=200
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await see(page,'Fictional gate')
  await page.context().setOffline(true)
  await see(page,'Offline.')
  await privateHidden()
  await page.context().setOffline(false)
  await see(page,'Fictional gate')
  let finish
  slow=new Promise(resolve=>finish=resolve)
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await see(page,'Stop handoffs until refreshed')
  await privateHidden()
  assert.ok(await button(page,'Report an issue').isDisabled())
  slow=undefined
  finish()
  await see(page,'Fictional gate')
  await page.evaluate(()=>window.unavailable=true)
  await refresh()
  await see(page,'Check the connection')
  await privateHidden()
  assert.doesNotMatch(await page.locator('body').innerText(),/internal diagnostic/)
  await page.evaluate(()=>window.unavailable=false)
  await refresh()
  await see(page,'Fictional gate')
  hold=true
  await refresh()
  await see(page,'Fictional pickup')
  await see(page,'Hold expired')
  await privateHidden()
  const start=Date.now()
  offered=true
  await see(page,'New trips available')
  const elapsed=Date.now()-start
  assert.ok(elapsed<15000)
  await privateHidden()
  console.log('Passed simulated poll failure, slow focus, offline, renewal failure, expired hold and reopened trip in '+elapsed+' ms.')

  role='SHELTER'
  await refresh()
  await button(page,'Receive blankets').click()
  await page.locator('dialog [name=label]').fill(uuid)
  await page.locator('dialog [name=countedQuantity]').fill('20')
  await button(page,'Review details').click()
  await button(page,'Confirm').waitFor()
  assert.equal(await page.locator('dialog .eyebrow code').innerText(),uuid)
  await fits(page)
  await page.screenshot({path:join(root,'test-results','stage4-uuid-count.png')})
  await page.context().setOffline(true)
  await see(page,'Refresh the board before continuing')
  assert.ok(await button(page,'Confirm').isDisabled())
  await page.keyboard.press('Escape')
  wrongSite=true
  await page.context().setOffline(false)
  await see(page,'Board unavailable for this account')
  assert.equal(await page.locator('article').count(),0)
  wrongSite=false
  await refresh()
  await button(page,'Receive blankets').waitFor()
  status=403
  await refresh()
  await see(page,'Access changed')
  assert.equal(await page.locator('header').count(),0)
  status=200
  await signin(page)
  await page.evaluate(()=>window.failExit=true)
  await button(page,'Sign out').click()
  await see(page,'Sign-out failed')
  await page.reload()
  await button(page,'Sign in').waitFor()
  assert.equal(await page.locator('header').count(),0)
  await signin(page)
  await button(page,'Sign out').click()
  await button(page,'Sign in').waitFor()
  await page.reload()
  await button(page,'Sign in').waitFor()
  assert.equal(await page.locator('article').count(),0)
  console.log('Passed stale count, wrong-site response, denial, interrupted and normal sign-out with test doubles.')

  // Advance past the cutoff while the board is still under 15 seconds old.
  const clock=Date.now()
  await page.clock.setFixedTime(clock)
  trip.receiveBy=new Date(Date.parse(north.serverTime)+10000).toISOString()
  await signin(page)
  await button(page,'Receive blankets').click()
  await page.locator('dialog [name=label]').fill(uuid)
  await page.locator('dialog [name=countedQuantity]').fill('20')
  await button(page,'Review details').click()
  await page.evaluate(()=>{window.deferLookup=true})
  await button(page,'Confirm').click()
  await page.waitForFunction(()=>!!window.finishLookup)
  await page.clock.setFixedTime(clock+11000)
  await page.evaluate(()=>window.finishLookup())
  await see(page,'Action stopped before sending')
  assert.equal(receiptAttempts,0)
  assert.equal(await button(page,'Retry same request').count(),0)
  console.log('Passed simulated receiving cutoff during session renewal with zero receipt requests.')
}

;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try {
    const gate=await open(browser,await bundle(false))
    await see(gate,'Setup required')
    await fits(gate)
    await gate.close()
    const login=await open(browser,await bundle(true))
    await button(login,'Sign in').waitFor()
    await fits(login)
    await login.close()
    console.log('Passed production setup gate, bundled SDK signed-out view and fixture exclusion. No live login.')
    await workflows(browser,await bundle(true,true))
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
})().catch(error=>{console.error(error,errors);process.exitCode=1})
