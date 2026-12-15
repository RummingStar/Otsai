const productStores=['taylorstitch.com','thisisneverthat.com','musinsa.com','29cm.co.kr','spao.com','8seconds.co.kr','ssg.com','ssfshop.com','wconcept.co.kr','coor.kr','uniformbridge.co.kr','cafe24.com','myshopify.com'];
const productMedia=[...productStores,'cdn.shopify.com','pstatic.net','musinsa.kr','musinsacdn.com','cafe24img.com','cafe24img.poxo.com','makeshop.co.kr','ssgcdn.com','wconceptcdn.com','29cm.co.kr'];
productMedia.push('image.msscdn.net');
// Reference photographs verified on the public listing. Coordinates use a
// 417 × 500 frame and trace just the selected trousers in each model shot.
const musinsaReferences={
  '7428315':{
    name:'[기모추가] 맞핀턱 코듀로이 커브드 벌룬 밴딩팬츠',
    images:[
      {src:'https://image.msscdn.net/thumbnails/images/goods_img/20260930/7428315/7428315_17907542944078_big.jpg?w=1200',alt:'브라운 팬츠',outline:'M141 53 Q176 65 239 68 Q260 106 278 158 Q298 228 308 303 Q316 355 314 400 Q314 410 305 417 Q314 421 324 431 Q325 443 304 454 Q288 460 254 452 Q255 437 245 415 Q231 382 232 338 Q228 372 223 390 L212 424 Q207 436 212 452 Q188 449 159 473 Q147 472 139 466 Q134 456 138 435 Q135 417 147 399 Q137 389 134 355 Q129 301 128 254 Q126 204 129 146 L132 92 Q133 66 141 53 Z'},
      {src:'https://image.msscdn.net/thumbnails/images/prd_img/20260930/7428315/detail_7428315_17907542952900_big.jpg?w=1200',alt:'블랙 팬츠',outline:'M67 82 Q104 88 172 87 Q194 126 203 174 Q214 219 213 256 Q211 303 217 350 L221 378 Q216 389 207 401 Q216 397 224 403 L217 434 L207 447 Q191 450 168 437 Q155 432 157 414 Q158 403 151 388 Q143 351 140 317 Q134 356 129 381 Q126 404 112 429 L103 440 L107 447 Q81 468 55 473 Q41 474 33 464 Q32 454 25 442 Q19 434 28 416 L45 385 L48 360 Q40 344 44 309 Q44 273 47 241 L54 162 L60 106 Q60 94 67 82 Z'}
    ]
  }
};
function musinsaReference(page){
  if(!['www.musinsa.com','musinsa.com','m.musinsa.com'].includes(page.hostname))return null;
  const id=/^\/(?:products|app\/goods|goods)\/(\d+)\/?$/.exec(page.pathname)?.[1];
  const record=id&&musinsaReferences[id];
  return record?{...record,url:'https://www.musinsa.com/products/'+id}:null;
}
function musinsaImageReference(image){
  // Match the original file, independently of display width. Two photos of
  // the same listing can show different products or different model poses.
  const key=url=>url.pathname.replace(/^\/thumbnails\//,'/');
  const path=key(image),id=/^\/images\/(?:goods_img|prd_img)\/\d{8}\/(\d+)\//.exec(path)?.[1];
  const record=id&&musinsaReferences[id];
  const selected=record?.images.find(photo=>key(new URL(photo.src))===path);
  if(selected)return {name:record.name,url:'https://www.musinsa.com/products/'+id,preferredSrc:selected.src,images:[selected,...record.images.filter(p=>p!==selected)]};
  return {name:record?.name||'',url:id?'https://www.musinsa.com/products/'+id:image.href,images:[{src:image.href}]};
}
function shopAddress(raw,domains){
  let u;try{u=new URL(raw);}catch{}
  if(!u||u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>3000)fail(400,'공개 HTTPS 상품 주소를 입력해 주세요.');
  const h=u.hostname.toLowerCase();
  if(!domains.some(domain=>h===domain||h.endsWith('.'+domain)))fail(415,'이 쇼핑몰의 주소를 직접 불러올 수 없습니다.');
  u.hash='';return u;
}
async function shopRead(start,domains,kind){
  let url=shopAddress(start,domains);
  const signal=AbortSignal.timeout(9500);
  for(let hop=0;hop<4;hop++){
    const res=await fetch(url.href,{redirect:'manual',signal,headers:{'Accept':kind==='image'?'image/avif,image/webp,image/jpeg,image/png':kind==='json'?'application/json':'text/html,application/xhtml+xml','User-Agent':'OtsaiProductPreview/1.0'}});
    if([301,302,303,307,308].includes(res.status)&&res.headers.get('location')){await res.body?.cancel();url=shopAddress(new URL(res.headers.get('location'),url).href,domains);continue;}
    if(!res.ok){
      await res.body?.cancel();
      if(res.status===404||res.status===410)fail(404,'상품을 찾을 수 없어요. 판매 중인 상품 상세 주소를 확인해 주세요.');
      if(res.status===401||res.status===403)fail(403,kind==='image'?'쇼핑몰에서 이 사진의 외부 표시를 제한하고 있어요.':'쇼핑몰에서 상품 페이지의 자동 조회를 제한하고 있어요.');
      if(res.status===429)fail(429,'쇼핑몰의 요청이 일시적으로 몰렸어요. 잠시 후 다시 시도해 주세요.');
      fail(502,'쇼핑몰 응답이 원활하지 않아요. 잠시 후 다시 시도해 주세요.');
    }
    const type=(res.headers.get('content-type')||'').replace(/^image\/jpg(?=\s*;|$)/i,'image/jpeg'),image=/^image\/(?:jpeg|png|webp|avif|gif)(?:;|$)/i.test(type);
    if(kind==='image'?!image:kind==='json'?!/json|text\/javascript/i.test(type):!/text\/html|xhtml/i.test(type)){await res.body?.cancel();fail(422,'상품 정보 형식을 확인할 수 없습니다.');}
    const max=kind==='image'?7*1024*1024:3*1024*1024;
    if(+(res.headers.get('content-length')||0)>max){await res.body?.cancel();fail(413,'원본 파일이 너무 큽니다. 다른 상품 사진을 선택하세요.');}
    const reader=res.body.getReader(),chunks=[];let size=0;
    try{for(;;){const v=await reader.read();if(v.done)break;size+=v.value.length;if(size>max){await reader.cancel();fail(413,'상품 정보가 너무 큽니다.');}chunks.push(v.value);}}finally{reader.releaseLock();}
    const body=new Blob(chunks,{type});if(kind==='image')return {body,type};
    const encoding=/charset=["']?([\w-]+)/i.exec(type)?.[1]||'utf-8';
    let decoder;try{decoder=new TextDecoder(encoding);}catch{decoder=new TextDecoder();}
    return {text:decoder.decode(await body.arrayBuffer()),url:url.href};
  }
  fail(422,'상품 주소가 여러 번 이동합니다. 상품 상세 페이지 주소를 복사하세요.');
}
async function shopImport(req,kind){
  if(req.method!=='GET')return result(null,405,{allow:'GET'});
  const raw=new URL(req.url).searchParams.get('url');
  if(kind==='image'){const {body,type}=await shopRead(raw,productMedia,'image');return result(body,200,{'content-type':type,'cache-control':'public, max-age=3600'});}
  if(URL.canParse(raw)&&new URL(raw).hostname==='image.msscdn.net'){
    const image=shopAddress(raw,['image.msscdn.net']);
    return json(musinsaImageReference(image));
  }
  const page=shopAddress(raw,productStores);let data,base=page.href;
  const reference=musinsaReference(page);
  if(reference)return json(reference);
  const isShopify=page.hostname.endsWith('.myshopify.com')||/(^|\.)taylorstitch\.com$/.test(page.hostname);
  if(isShopify&&/\/products\/[\w%-]+\/?$/.test(page.pathname)){
    const api=new URL(page);api.pathname=api.pathname.replace(/\/$/,'')+'.js';api.search='';
    try{
      const payload=JSON.parse((await shopRead(api.href,productStores,'json')).text);
      const variantId=page.searchParams.get('variant'),variant=variantId&&payload.variants?.find(v=>String(v.id)===variantId);
      const media=(payload.media||[]).filter(m=>m.media_type==='image').map(m=>({src:m.preview_image?.src||m.src,alt:m.alt||''}));
      const variantPhoto=variant?.featured_image?.src;
      data={name:payload.title,images:variantPhoto?[{src:variantPhoto,alt:variant.title}]:media.length?media:(payload.images||[]).map(src=>({src}))};
    }catch{}
  }
  if(!data?.images?.length){const doc=await shopRead(page.href,productStores,'html');data=pageProduct(doc.text);base=doc.url;}
  const seen=new Set(),images=[];
  for(const item of data.images){
    try{const src=shopAddress(new URL(shopText(item.src),base).href,productMedia).href;if(seen.has(src))continue;seen.add(src);images.push({src,alt:shopText(item.alt).slice(0,180)});}catch{}
    if(images.length>=12)break;
  }
  if(!images.length)fail(422,'페이지에 공개된 상품 사진이 없습니다. 상품 상세 주소를 확인하세요.');
  return json({name:shopText(data.name).slice(0,120),url:page.href,images});
}

