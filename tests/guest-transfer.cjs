// Run after node scripts/build.mjs; FITTING_CHROME and FITTING_PLAYWRIGHT are optional.
// Local browser plus the real application Worker. Authentication and object storage are in-process fixtures.
const assert=require('node:assert/strict'),{createServer}=require('node:http'),{createHash}=require('node:crypto'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.FITTING_PLAYWRIGHT||'playwright');
(async()=>{
 const worker=(await import(pathToFileURL(path.resolve(process.argv[2]||path.resolve(__dirname,'../dist/server/index.js'))).href)).default;
 const entries=new Map(),counters={get:0,put:0},accounts=['alice','bob'];let failOnce=false,interrupt=false;
 const BUCKET={
  async head(k){const o=entries.get(k);return o&&{httpEtag:o.etag}},
  async get(k){const o=entries.get(k);return o&&{httpEtag:o.etag,body:new Response(o.data).body,json:async()=>JSON.parse(o.data)}},
  async put(k,data,opts={}){const o=entries.get(k),h=opts.onlyIf;
   if(h?.get("if-none-match")==="*"&&o||h?.has("if-match")&&h.get("if-match")!==o?.etag)return null;
   const etag='"'+createHash('md5').update(data).digest('hex')+'"';entries.set(k,{data,etag});return {httpEtag:etag};
  }
 };
 const srv=createServer(async(req,res)=>{try{
  const u=new URL(req.url,'http://'+req.headers.host),cookie=(req.headers.cookie||'').match(/(?:^|; )testacct=(alice|bob)(?:;|$)/)?.[1];
  if(u.pathname==='/signin-with-chatgpt'){const next=u.searchParams.get('return_to')||'/';res.setHeader('Content-Type','text/html;charset=utf-8');res.end(accounts.map(name=>'<a href="/login/'+name+'?next='+encodeURIComponent(next)+'">'+name+'</a>').join(' '));return}
  if(u.pathname.startsWith('/login/')||u.pathname==='/signout-with-chatgpt'){
    const name=u.pathname.split('/').at(-1),next=u.searchParams.get('next')||'/';res.writeHead(302,{'set-cookie':'testacct='+(accounts.includes(name)?name:'')+'; Path=/; SameSite=Lax',location:next});res.end();return;
  }
  const bytes=[];for await(const chunk of req)bytes.push(chunk);
  const headers=new Headers(req.headers);if(cookie){headers.set('oai-authenticated-user-id',cookie);headers.set('oai-authenticated-user-email',cookie+'@example.test')}
  let payload=bytes.length?Buffer.concat(bytes):undefined;
  if(u.pathname==='/api/wardrobe'){
    if(req.method==='GET')counters.get++;
    if(req.method==='PUT'&&payload){counters.put++;if(failOnce&&payload.includes(Buffer.from('guestTransferId'))){failOnce=false;res.writeHead(412);res.end();return}}
  }
  const result=await worker.fetch(new Request(u,{method:req.method,headers,body:payload}),{BUCKET});
  if(interrupt&&u.pathname==='/api/wardrobe'&&req.method==='PUT'&&payload?.includes(Buffer.from('guestTransferId'))&&result.ok){interrupt=false;res.writeHead(503);res.end();return}
  res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch(e){console.error(e.message);res.writeHead(500);res.end()}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+srv.address().port,br=await chromium.launch({executablePath:process.env.FITTING_CHROME,args:['--disable-webgl']});
 try{
  const ctx=await br.newContext(),p=await ctx.newPage(),errors=[];
  await ctx.route(/^https:/,r=>r.abort());p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(20000);
  const ready=async()=>{await p.locator('#outfitItems button').first().waitFor()};
  await p.goto(origin+'/login/alice');await ready();
  await p.evaluate(()=>{prof().name='기존 앨리스 옷장';persist()});
  await p.waitForFunction(()=>document.getElementById('cloudStatus').textContent.includes('동기화됨'));
  await p.locator('#cloudAccount').click();await ready();
  assert.equal(await p.evaluate(()=>window.otsaiSession.account),'');
  async function registerItem(name){
   await p.locator('#navCloset').click();await p.locator('#addCloset').click();await p.locator('#iName').fill(name);
   await p.locator('#iName').evaluate(el=>el.form.requestSubmit());
   await p.waitForFunction(w=>prof().items.some(x=>x.name===w),name);
   assert.match(await p.locator('#toast').textContent(),/새로고침하면 사라져요/);
   if(await p.locator('#dialog').isVisible())await p.locator('#dialog').press('Escape');
  }
  await registerItem('임시 옷');await p.reload();await p.locator('#navStudio').click();await ready();
  assert.equal(await p.evaluate(()=>prof().items.some(x=>x.name==='임시 옷')),false);
  await registerItem('보관할 실제 옷');
  for(const width of [390,320]){
    await p.setViewportSize({width,height:844});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow at '+width+'px');
  }
  await p.setViewportSize({width:1280,height:900});
  const original=await p.evaluate(()=>{
    const profile=prof(),person=activePerson(profile),item=profile.items.find(x=>x.name==='보관할 실제 옷'),im=catalogPhotos[0];
    const nested=JSON.stringify([JSON.stringify([profile.id,person.id,'test-photo']),true,[]]);
    profile.shoppingMix={savedProducts:[{...item,id:'new-product',fitPhoto:im,photos:[im]}],selectedIds:['new-product']};
    person.shopFittingPhotos={[nested]:{src:im,kind:'manual'}};
    persist();return {id:profile.id,person:person.id,key:nested};
  });
  await p.locator('#cloudAccount').click();await p.getByText('alice',{exact:true}).waitFor();
  const pending=await p.evaluate(()=>sessionStorage.getItem('otsai:login-draft:v1'));assert(pending);
  await p.getByText('alice',{exact:true}).click();await p.locator('#transferAccept').waitFor();
  await ctx.clearCookies();
  await p.locator('#transferAccept').click();await p.waitForFunction(()=>document.getElementById('cloudAccount').textContent.includes('다시 로그인'));
  await p.locator('#dialog').press('Escape');await p.locator('#cloudAccount').click();await p.getByText('alice',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>sessionStorage.getItem('otsai:login-draft:v1')),pending);
  await p.getByText('alice',{exact:true}).click();await p.locator('#transferAccept').waitFor();
  const another=await ctx.newPage();await another.goto(origin);assert.equal(await another.locator('#transferAccept').count(),0);
  // A simultaneous revision triggers one conditional conflict; a lost ack is retried from the already-persisted server state.
  failOnce=true;interrupt=true;
  await p.locator('#transferAccept').click();await p.waitForFunction(()=>document.querySelector('#transferStatus')?.textContent.includes('다시'));
  await p.locator('#transferAccept').click();await p.waitForFunction(()=>!document.getElementById('dialog').open);
  const verified=await p.evaluate(old=>{
    const restored=prof();return {old:state.profiles.some(x=>x.name==='기존 앨리스 옷장'),number:state.profiles.filter(x=>x.guestTransferId).length,
      person:restored.activePerson===old.person,ids:restored.id===old.id&&restored.shoppingMix.selectedIds.includes('new-product'),result:!!activePerson(restored).shopFittingPhotos[old.key],persisted:restored.items.some(x=>x.name==='보관할 실제 옷'),token:sessionStorage.getItem('otsai:login-draft:v1')};
  },original);
  assert.deepEqual(verified,{old:true,number:1,person:true,ids:true,result:true,persisted:true,token:null});
  await p.reload();await p.waitForFunction(()=>typeof state!=='undefined'&&state&&prof().items.some(x=>x.name==='보관할 실제 옷'));await another.close();
  await p.locator('#cloudAccount').click();await p.goto(origin+'/login/bob');await ready();
  assert.equal(await p.evaluate(()=>state.profiles.some(x=>x.items.some(i=>i.name==='보관할 실제 옷'))),false);
  assert.equal(await p.locator('#transferAccept').count(),0);assert.deepEqual(errors,[]);
  console.log('PASS guest refresh warning, explicit IDB login draft, actual account-scoped Worker PUT, existing wardrobe preserved, product/person/photo key retained, concurrent revision + lost acknowledgement retry, second tab isolation, signout/second account.');
 }finally{await br.close();srv.closeAllConnections();srv.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
