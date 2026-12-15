// Run after node scripts/build.mjs; FITTING_CHROME and FITTING_PLAYWRIGHT are optional.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict'),{createServer}=require('node:http');
const {chromium}=require(process.env.FITTING_PLAYWRIGHT||'playwright');
const repo=process.argv[2]||path.resolve(__dirname,'..');
(async()=>{
 const worker=fs.readFileSync(path.join(repo,'dist/server/index.js'),'utf8'),html=zlib.gunzipSync(Buffer.from(worker.match(/const ROOM_HTML="([^"]+)"/)[1],'base64'));
 const server=createServer((req,res)=>{
  if(req.url==='/api/session.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end('window.otsaiSession={account:"",owner:false};')}
  if(req.url==='/'||req.url.startsWith('/?')){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});return res.end(html)}
  res.writeHead(404);res.end();
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.FITTING_CHROME,args:['--disable-webgl']});
 try{
  const url='http://127.0.0.1:'+server.address().port;
  const p=await browser.newPage({reducedMotion:'reduce',viewport:{width:1280,height:900}});p.setDefaultTimeout(14000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route(/^https:/,r=>r.abort());await p.goto(url);
  const q=id=>p.locator('#'+id);
  await p.locator('#outfitItems button').first().waitFor();await q('navShop').click();await q('shopUpload').waitFor();
  assert.equal(await q('shopMatches').isVisible(),false);
  await p.evaluate(async()=>{
   const u=prof(),s=n=>u.items.find(i=>i.seedSlot===n),item=(n,id,title)=>({...s(n),id,name:title});
   u.s.styleBrief='';u.s.styleAnchors=[];u.s.wear={};u.s.temp=26;u.s.humid=50;u.s.sky='맑음';
   const pants=item(8,'shoppingPants','쇼핑 갈색 와이드 팬츠'),shoes=item(19,'shoppingShoes','쇼핑 오프화이트 스니커즈');
   u.shoppingMix={savedProducts:[pants,shoes],selectedIds:[pants.id,shoes.id]};await shopRoom.refresh();
  });
  await q('shopMatchUse0').waitFor();
  assert.equal(await q('shopMatchAll').getAttribute('aria-pressed'),'true');
  assert((await q('shopMatchStatus').textContent()).includes('체험 옷 포함'));
  await q('shopMatchMine').click();await p.waitForFunction(()=>document.querySelector('#shopMatchStatus').textContent.includes('사진이 필요'));
  assert.equal(await p.locator('#shopMatchList article').count(),0);
  await p.evaluate(async()=>{
    const u=prof(),seed=n=>u.items.find(i=>i.seedSlot===n),owned=(n,id,name)=>{
      const {seedSlot,seedVersion,sampleVisual,...props}=seed(n);
      return {...props,id,name};
    };
    u.items.push(owned(1,'mineA','내 셔츠 A'),owned(4,'mineB','내 긴팔 B'),owned(2,'mineC','내 니트 C'),owned(4,'mineB-duplicate','중복 긴팔 사진'));
    await shopRoom.refresh();
  });
  await q('shopMatchUse1').waitFor();
  assert.match(await q('shopMatchStatus').textContent(),/가능한 조합 3개 · 추천 2개/);
  const cards=await p.locator('.matchCard').allTextContents();assert(cards.every(c=>c.includes('쇼핑 갈색 와이드 팬츠')&&c.includes('쇼핑 오프화이트 스니커즈')&&!c.includes('체험 옷')));
  const selectedNames=await p.locator('.matchCard').nth(1).locator('li>span>span').allTextContents();
  await q('shopMatchUse1').click();await p.waitForFunction(()=>document.querySelector('#shopMatchUse1').getAttribute('aria-pressed')==='true');
  const boardButton=await q('pendingMake').isVisible()?q('pendingMake'):q('shopFullBoard');
  await boardButton.click();const result=await q('fitBoardItems').locator('li').allTextContents();
  assert.deepEqual(result.map(s=>s.split(' · ').at(-1)).sort(),selectedNames.sort());await q('dialog').press('Escape');
  await q('shopMatchSwitch').click();await q('shopMatchNext').click();
  assert.equal(await q('shopMatchRange').textContent(),'3–3 / 3');
  await q('shopMatchUse0').click();
  await p.waitForFunction(()=>document.querySelector('#shopMatchUse0').getAttribute('aria-pressed')==='true');
  assert.equal(await p.evaluate(()=>{const u=prof(),plan=wardrobeMatches.plan(u,u.shoppingMix.savedProducts,i=>i.photos[0]),selected=wardrobeMatches.picked(plan,u.shoppingMix.wardrobeMatch);return plan.indexOf(selected.ids).toString()}),'2');
  const thirdNames=await p.locator('.matchCard').first().locator('li>span>span').allTextContents();
  await boardButton.click();const thirdBoard=await q('fitBoardItems').locator('li').allTextContents();
  assert.deepEqual(thirdBoard.map(s=>s.split(' · ').at(-1)).sort(),thirdNames.sort());await q('dialog').press('Escape');
  await p.evaluate(async()=>{const u=prof();u.s.styleAnchors=['mineB'];await shopRoom.refresh()});
  await p.waitForFunction(()=>document.querySelector('#shopMatchStatus').textContent.includes('조합 1개'));assert((await q('shopMatchList').textContent()).includes('내 긴팔 B'));
  await p.evaluate(async()=>{const u=prof();u.s.styleAnchors=[u.items.find(x=>x.seedSlot===8).id];await shopRoom.refresh()});
  await p.waitForFunction(()=>document.querySelector('#shopMatchStatus').textContent.includes('같은 분류'));assert.equal(await p.locator('.matchCard').count(),0);
  await p.evaluate(async()=>{const u=prof();u.s.styleAnchors=[];u.shoppingMix.matchScope='all';u.s.temp=14;await shopRoom.refresh()});
  await q('shopMatchMore').waitFor();await q('shopMatchMore').click();
  assert((await p.locator('.matchCard').count())>2);
  for(const width of [390,320]){
    await p.setViewportSize({width,height:844});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  // 1,000 wardrobe entries result in a bounded number of unique combinations.
  const perf=await p.evaluate(()=>{
    const u=prof(),top=u.items.find(x=>x.seedSlot===4),parts=u.shoppingMix.savedProducts;
    const items=Array.from({length:1000},(_,j)=>({...top,id:'bulk'+j,name:'긴팔 '+j,photos:['small-photo-'+j]}));
    const t=performance.now(),result=wardrobeMatches.plan({...u,items,s:{...u.s,temp:26,styleAnchors:[]},shoppingMix:{matchScope:'all'}},parts,i=>i.photos[0]);
    const simpleMs=Math.round(performance.now()-t);
    const seed=n=>u.items.find(i=>i.seedSlot===n);
    const groups=[seed(4),seed(8),seed(14),seed(19)],many=groups.flatMap((item,group)=>Array.from({length:1000},(_,n)=>({...item,id:'bulk-'+group+'-'+n,photos:['src-'+group+'-'+n],
      cut:group===0&&n<200?'hood':group===2&&n<500?'ziphood':item.cut})));
    const t2=performance.now(),big=wardrobeMatches.plan({...u,items:many,s:{...u.s,temp:14,styleAnchors:[]},shoppingMix:{matchScope:'all'}},[seed(21)],i=>i.photos[0]);
    const last=big.at(big.count-1n),index=big.indexOf(last.ids);
    return {ms:simpleMs,count:String(result.count),recommended:result.looks.length,largeMs:Math.round(performance.now()-t2),
      largeCount:String(big.count),lastIndex:String(index),largeRecommended:big.looks.length};
  });
  assert.equal(perf.count,'1000');assert.equal(perf.recommended,2);assert.equal(perf.largeCount,'900000000000');
  assert.equal(perf.lastIndex,'899999999999');assert(perf.largeRecommended<=16);assert.deepEqual(errors,[]);
  console.log('PASS exact dynamic counts, catalogue outside shortlist, saved selections, actual fitting inputs, locks, duplicates, mobile, deep pagination.',perf);
 }finally{await browser.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
