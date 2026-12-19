// Read-only fixtures on loopback. For UI development only. Never expose this service.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
const getFile=name=>JSON.parse(readFileSync(new URL('../fixtures/'+name+'.json',import.meta.url)))
const boards=getFile('boards'), previews=getFile('previews')
const fail=code=>({code,message:'Local fixture only. Check README.md for supported scenes.',retryable:false})
createServer((req,res)=>{
 const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*','X-Data-Source':'fixture','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
 if(req.method!=='GET')return send(405,fail('READ_ONLY'))
 const {pathname,searchParams:s}=new URL(req.url,'http://127.0.0.1')
 const scene=s.get('scene')??'waiting', as=s.get('as')??'W'
 if(!Object.hasOwn(boards,scene)||!['W','N','R','V01','V02'].includes(as))return send(400,fail('BAD_QUERY'))
 const board=structuredClone(boards[scene])
 const role=as==='W'?'WAREHOUSE':as.startsWith('V')?'VOLUNTEER':'SHELTER'
 const siteId=as==='N'?'NORTH':as==='R'?'RIVER':as==='W'?'MAIN':undefined
 board.role=role
 if(as!=='W')delete board.wh
 if(role==='SHELTER'){
    board.orders=board.orders.filter(o=>o.siteId===siteId)
    board.trips=board.trips.filter(t=>t.destinationId===siteId)
    for(const t of board.trips)delete t.driverRef
 }
 if(role==='VOLUNTEER'){
    board.orders=[]
    board.trips=board.trips.filter(t=>t.state==='RESERVED'||t.driverRef===as)
    for(const t of board.trips)if(t.driverRef===as){
      board.slotTripId=t.id;t.pickupAddress='Fictional pickup gate, Sector 1';t.address='Fictional receiving gate, '+t.area;t.contact='Demo dispatch'
    }
 }
 if(pathname==='/api/me')return send(200,{role,siteId,actorRef:as,serverTime:board.serverTime})
 if(pathname==='/api/board')return send(200,board)
 if(pathname==='/api/allocation-preview'&&scene==='waiting'&&as==='W')return send(200,previews.waiting)
 if(pathname==='/api/trips/BR-101/candidates'&&scene==='review'&&as==='W')return send(200,previews.review)
 if(pathname==='/api/trips/BR-101'&&board.trips.length&&(role!=='VOLUNTEER'||board.slotTripId))return send(200,board.trips[0])
 if(pathname.startsWith('/api/orders/')){
   const o=board.orders.find(x=>x.id===pathname.split('/').at(-1))
   if(o)return send(200,o)
 }
 return send(404,fail('FIXTURE_NOT_FOUND'))
}).listen(4100,'127.0.0.1',()=>console.log('Mock boards only. Try http://127.0.0.1:4100/api/board?scene=review&as=W'))
