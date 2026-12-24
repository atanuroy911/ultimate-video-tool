const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createTransport}=require('./transport');const {WebSocket,WebSocketServer}=require('ws');
(async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'uvt-client-transport-'));let transport;const upstream=http.createServer((req,res)=>{if(req.url==='/api/cookie'){res.setHeader('Set-Cookie','vt_token=paired; HttpOnly; Secure; SameSite=Strict');res.end('{}');return;}if(req.url==='/api/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({source:'processing-server',cookie:req.headers.cookie||''}));return;}if(req.url.startsWith('/media/')){res.writeHead(206,{'Content-Range':'bytes 0-2/8'});res.end('vid');return;}res.end('THIS IS THE SERVER PAGE, NOT THE EDITOR');});const sockets=new WebSocketServer({server:upstream,path:'/ws'});sockets.on('connection',socket=>socket.on('message',data=>socket.send(data)));
 try{
  await fs.writeFile(path.join(temp,'index.html'),'<main>CLIENT EDITOR</main>');await new Promise(r=>upstream.listen(0,'127.0.0.1',r));transport=await createTransport({server:'http://127.0.0.1:'+upstream.address().port,dist:temp});
  assert.equal((await fetch(transport.origin+'/api/health')).status,403,'the native local session is required');
  const headers={cookie:'uvt_local_session='+transport.secret+'; vt_token=paired'};
  assert.match(await (await fetch(transport.origin+'/p/example',{headers})).text(),/CLIENT EDITOR/,'editor navigation must use the client bundle');
  const api=await (await fetch(transport.origin+'/api/health',{headers})).json();assert.equal(api.source,'processing-server');assert.equal(api.cookie.trim(),'vt_token=paired','the local session secret must never reach the processing server');
  const media=await fetch(transport.origin+'/media/test.mp4',{headers:{...headers,Range:'bytes=0-2'}});assert.equal(media.status,206);assert.equal(await media.text(),'vid');
  const cookie=await fetch(transport.origin+'/api/cookie',{method:'POST',headers});assert.match(cookie.headers.get('set-cookie'),/HttpOnly/);assert.doesNotMatch(cookie.headers.get('set-cookie'),/; Secure/);
  assert.equal((await fetch(transport.origin+'/api/health',{headers:{...headers,Origin:'https://other.example'}})).status,403);
  const message=await new Promise((resolve,reject)=>{const socket=new WebSocket(transport.origin.replace('http','ws')+'/ws',{headers});socket.once('error',reject);socket.once('open',()=>socket.send('live-preview'));socket.once('message',data=>{resolve(String(data));socket.close();});});assert.equal(message,'live-preview');
  // the window that opens before its server: the page is there, questions wait and are answered by the port the server really took; the page's address stays
  await fs.mkdir(path.join(temp,'assets'));await fs.writeFile(path.join(temp,'assets','a.js'),'1');
  let up,fail;const early=await createTransport({server:'http://127.0.0.1:9',dist:temp,ready:new Promise(r=>{up=r;})});
  try{
   const mine={cookie:'uvt_local_session='+early.secret};let answered=false;
   assert.match(await (await fetch(early.origin+'/',{headers:mine})).text(),/CLIENT EDITOR/,'the page does not wait');
   assert.match((await fetch(early.origin+'/assets/a.js',{headers:mine})).headers.get('cache-control'),/immutable/);
   assert.equal((await fetch(early.origin+'/assets/gone.js',{headers:mine})).headers.get('cache-control'),'no-cache','a page sent in place of a missing file is never kept');
   assert.equal((await fetch(early.origin+'/__client/ready')).status,403);
   const asked=fetch(early.origin+'/api/health',{headers:mine}).then(r=>{answered=true;return r.json();}),said=fetch(early.origin+'/__client/ready',{headers:mine});
   const live=new Promise((resolve,reject)=>{const s=new WebSocket(early.origin.replace('http','ws')+'/ws',{headers:mine});s.once('error',reject);s.once('open',()=>s.send('hi'));s.once('message',d=>{resolve(String(d));s.close();});});
   await new Promise(r=>setTimeout(r,150));assert.equal(answered,false);
   up('http://127.0.0.1:'+upstream.address().port);
   assert.equal((await asked).source,'processing-server');assert.equal((await said).status,204);assert.equal(await live,'hi');
   const port=Number(new URL(early.origin).port),other=await createTransport({server:early.server(),dist:temp,port});
   assert.notEqual(other.origin,early.origin,'a taken address is not fought over');await other.close();
   await early.close();const again=await createTransport({server:early.server(),dist:temp,port});assert.equal(again.origin,early.origin,'the page keeps its address');await again.close();
  }finally{await early.close().catch(()=>{});}
  const never=await createTransport({server:'http://127.0.0.1:9',dist:temp,ready:new Promise((_,r)=>{fail=r;})});
  const lost=fetch(never.origin+'/api/health',{headers:{cookie:'uvt_local_session='+never.secret}});await new Promise(r=>setTimeout(r,50));fail(new Error('no'));assert.equal((await lost).status,503);await never.close();
  console.log('Independent client: own editor, authenticated proxy, media ranges, cookies, origin boundary and live WebSocket pass.');
 }finally{await transport?.close();for(const socket of sockets.clients)socket.terminate();await new Promise(r=>sockets.close(r));await new Promise(r=>upstream.close(r));if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep))throw new Error('Unsafe test cleanup');await fs.rm(temp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exit(1);});
