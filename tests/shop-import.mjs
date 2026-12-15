import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
const listing='https://www.musinsa.com/products/7428315';
const app=(route,url)=>worker.fetch(new Request('https://example.com/api/shop-'+route+'?'+new URLSearchParams({url})),{});
const originalFetch=globalThis.fetch;
try{
  globalThis.fetch=async()=>{throw Error('Verified listing must load without requesting the restricted product page')};
  for(const address of [listing,listing+'?source=share','https://www.musinsa.com/app/goods/7428315']){
    const result=await app('product',address);assert.equal(result.status,200);
    const item=await result.json();assert.equal(item.url,listing);assert.match(item.name,/코듀로이/);
    assert.deepEqual(item.images.map(i=>i.alt),['브라운 팬츠','블랙 팬츠']);
    assert.ok(item.images.every(i=>new URL(i.src).hostname==='image.msscdn.net'&&i.outline));
  }
  const catalog=await (await app('product',listing)).json();
  for(const photo of catalog.images){
    const bare=new URL(photo.src);bare.search='';bare.pathname=bare.pathname.replace('/thumbnails/','/');
    for(const address of [photo.src,photo.src.replace('1200','480'),bare.href]){
      const rec=await (await app('product',address)).json();
      assert.equal(rec.url,listing);assert.equal(rec.name,catalog.name);
      assert.equal(rec.preferredSrc,photo.src);assert.deepEqual(rec.images[0],photo);
    }
  }
  const alternate='https://image.msscdn.net/thumbnails/images/prd_img/20260930/7428315/different.jpg?w=640';
  const unknown=await (await app('product',alternate)).json();
  assert.equal(unknown.url,listing);assert.deepEqual(unknown.images,[{src:alternate}]);
  for(const [status,expected] of [[401,403],[403,403],[404,404],[410,404],[429,429],[503,502]]){
    globalThis.fetch=async()=>new Response(null,{status});
    const result=await app('product','https://www.musinsa.com/products/1234567');
    assert.equal(result.status,expected);assert.ok((await result.json()).error);
  }
  globalThis.fetch=async()=>new Response(Uint8Array.of(255,216,255,217),{headers:{'content-type':'image/jpg'}});
  const media=await app('image','https://image.msscdn.net/example.jpg');assert.equal(media.status,200);
  assert.equal(media.headers.get('content-type'),'image/jpeg');
  assert.equal((await app('image','https://image.msscdn.net.example.com/x.jpg')).status,415);
  console.log('PASS verified product, independent product IDs, failure statuses and CDN media handling');
}finally{globalThis.fetch=originalFetch;}

