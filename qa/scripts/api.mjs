import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

export function api(origin,send=fetch) {
  assert(/^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com$/.test(origin),'unexpected API origin')
  return async function call(user,path,body,key=randomUUID(),method=body?'POST':'GET'){
    assert(/^\/[A-Za-z0-9_/-]+$/.test(path))
    const headers={}
    if(user)headers.authorization='Bearer '+user.token
    if(body)Object.assign(headers,{'content-type':'application/json','idempotency-key':key})
    const encoded=body?JSON.stringify(body):undefined
    for(let i=0;i<3;i++){
      try {
        const res=await send(origin+'/api'+path,{method,headers,body:encoded,redirect:'error',signal:AbortSignal.timeout(25000)})
        if(res.status!==429&&res.status<500){
          return {status:res.status,data:await res.json(),key,sub:user?.sub}
        }
      } catch { /* A lost response reuses the exact original intent. */ }
      if(i<2)await sleep(150*2**i+Math.floor(Math.random()*75))
    }
    throw Error('Unresolved request after three attempts')
  }
}
export async function ok(response,status=200){
  const r=await response
  const safeCode=/^[A-Z_]{2,45}$/.test(r.data?.code)?r.data.code:'Unexpected response'
  assert.equal(r.status,status,safeCode)
  return r.data
}
