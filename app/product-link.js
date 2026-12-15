const productLink=(()=>{
  function publicUrl(raw){
    let u;try{const text=String(raw||'').trim();u=new URL(/^[a-z][\w+.-]*:/i.test(text)?text:'https://'+text);}catch{}
    if(!u||u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||/^([\d.]+|\[.*\])$/.test(u.hostname)||/\.(local|internal|localhost|test|invalid)$/i.test(u.hostname)||u.origin===location.origin)
      throw Error('쇼핑몰의 공개 HTTPS 상품 주소를 입력하세요.');
    u.hash='';return u;
  }
  const deadline=(signal,ms)=>AbortSignal.any([signal,AbortSignal.timeout(ms)]);
  async function direct(url,signal){
    return fetch(publicUrl(url).href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:deadline(signal,9000)});
  }
  async function metadata(raw,signal){
    const u=publicUrl(raw);
    const localFile=location.protocol==='file:';
    if((localFile||u.hostname!=='image.msscdn.net')&&/\.(?:jpe?g|png|webp|avif|gif)$/i.test(u.pathname))return {url:u.href,name:'',images:[{src:u.href}],direct:localFile};
    if(!localFile){
      const res=await fetch('/api/shop-product?'+new URLSearchParams({url:u.href}),{signal:deadline(signal,22000)}),record=await res.json();
      if(res.ok)return record;
      if(res.status!==415)throw Error(record.error||'상품 정보를 가져오지 못했습니다.');
    }
    try{
      const response=await direct(u,signal);if(!response.ok||!response.headers.get('content-type')?.includes('html'))throw Error();
      const reader=response.body.getReader(),decoder=new TextDecoder(),chunks=[];let bytes=0;
      try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>3*1024*1024){await reader.cancel();throw Error();}chunks.push(decoder.decode(part.value,{stream:true}));}chunks.push(decoder.decode());}finally{reader.releaseLock();}
      const data=pageProduct(chunks.join(''));
      const images=[];for(const i of data.images){try{const src=publicUrl(new URL(i.src,u).href).href;if(!images.some(x=>x.src===src))images.push({...i,src});}catch{}}
      if(images.length)return {url:u.href,name:data.name,images:images.slice(0,12),direct:true};
    }catch(e){if(signal.aborted)throw e;}
    throw Error('이 쇼핑몰은 상품 정보를 공유하지 않습니다. 상품 사진을 직접 선택하세요.');
  }
  function resized(src,width){
    const u=new URL(src);
    if(u.hostname==='image.msscdn.net'&&u.pathname.startsWith('/thumbnails/')){
      u.searchParams.set('w',String(width));
    }else if(u.hostname==='cdn.shopify.com'||u.pathname.startsWith('/cdn/shop/')){
      const old=Number(u.searchParams.get('width')),h=Number(u.searchParams.get('height'));
      if(old&&h)u.searchParams.set('height',String(Math.round(h*width/old)));
      u.searchParams.set('width',String(width));
    }
    return u.href;
  }
  async function picture(src,limit,signal,directOnly=false,outline){
    const url=resized(src,limit);let res=null;
    if(!directOnly&&location.protocol!=='file:')res=await fetch('/api/shop-image?'+new URLSearchParams({url}),{signal:deadline(signal,13000)});
    if(!res||res.status===415)res=await direct(url,signal);
    if(!res.ok)throw Error('상품 사진을 불러오지 못했습니다.');
    const type=res.headers.get('content-type')||'';
    if(!/^image\/(png|jpe?g|webp|gif|avif)(;|$)/i.test(type))throw Error('사용할 수 없는 사진 형식입니다.');
    const blob=await res.blob();if(!blob.size||blob.size>7*1024*1024)throw Error('사진 크기를 확인하세요.');
    const photo=await readPhoto(blob,limit);
    if(!outline)return photo;
    const im=new Image();im.src=photo;await im.decode();
    if(Math.abs(im.naturalWidth/im.naturalHeight-417/500)>.015)throw Error('상품 사진의 구도가 변경됐어요. 다른 사진을 선택해 주세요.');
    return maskedPhoto(im,new Path2D(outline),417,500);
  }
  function maskedPhoto(im,path,boxWidth,boxHeight,padding=0){
    const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;
    const g=c.getContext('2d');g.scale(c.width/boxWidth,c.height/boxHeight);g.clip(path);g.drawImage(im,0,0,boxWidth,boxHeight);
    const rgba=g.getImageData(0,0,c.width,c.height).data;
    let x0=c.width,x1=-1,y0=c.height,y1=-1;
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(rgba[(y*c.width+x)*4+3]>20){
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    if(x1-x0<5||y1-y0<5)throw Error('옷이 보이도록 조금 더 넓게 선택해 주세요.');
    const margin=Math.max(2,Math.round(Math.max(x1-x0,y1-y0)*padding));
    const trimmed=document.createElement('canvas');trimmed.width=x1-x0+1+margin*2;trimmed.height=y1-y0+1+margin*2;
    trimmed.getContext('2d').drawImage(c,margin-x0,margin-y0);
    return trimmed.toDataURL('image/webp',.94);
  }
  // Rank full product views using the visible border, silhouette and composition.
  async function suitability(src,alt){
    const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=80;c.height=96;
    const g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='#fff';g.fillRect(0,0,80,96);g.drawImage(im,0,0,80,96);
    const {data}=g.getImageData(0,0,80,96),edge=[],row=[];
    const sample=(x,y)=>{const k=(80*y+x)*4;return [data[k],data[k+1],data[k+2]];};
    for(let x=0;x<80;x+=2)edge.push(sample(x,0),sample(x,95));for(let y=0;y<96;y+=2)edge.push(sample(0,y),sample(79,y));
    const bg=[0,1,2].map(i=>edge.map(v=>v[i]).sort((a,b)=>a-b)[edge.length>>1]);
    const delta=v=>Math.max(...v.map((n,i)=>Math.abs(n-bg[i]))),clean=edge.filter(v=>delta(v)<22).length/edge.length;
    let left=80,right=-1,top=96,bottom=-1,count=0;
    for(let y=0;y<96;y++){let lo=80,hi=-1;for(let x=0;x<80;x++){if(delta(sample(x,y))<27)continue;lo=Math.min(lo,x);hi=Math.max(hi,x);count++;}
      if(hi>lo){left=Math.min(left,lo);right=Math.max(right,hi);top=Math.min(top,y);bottom=y;}row.push(Math.max(0,hi-lo+1));}
    const bw=right-left+1,bh=bottom-top+1;if(bw<4||bh<6)return -20;
    const aspect=bw/80*im.naturalWidth/(bh/96*im.naturalHeight),fill=count/(bw*bh),widthAt=v=>row[Math.min(95,Math.round(top+(bh-1)*v))]/bw;
    const hemTaper=Math.max(0,widthAt(.49)-widthAt(.91));
    return 6*clean+2*Math.min(...bg)/255+(top>1&&bottom<94?1.6:0)+(left>0&&right<79?1.1:0)
       +1.9*(1-Math.min(1,Math.abs(aspect-.87)))+2*hemTaper-3*Math.max(0,fill-.78)
       -(/swatch|색상표|color chip/i.test(alt)?9:0)-(/on.model|model wearing|착용컷|모델 착용/i.test(alt)?3:0);
  }
  async function load(raw,signal,onProgress){
    const data=await metadata(raw,signal),choices=data.images.map((i,n)=>({...i,n}));let cursor=0,completed=0;
    async function next(){while(cursor<choices.length){const i=choices[cursor++];try{i.thumb=await picture(i.src,220,signal,data.direct,i.outline);i.score=await suitability(i.thumb,i.alt||'');}catch(e){if(signal.aborted)throw e;}onProgress?.(++completed,choices.length);}}
    await Promise.all(Array.from({length:Math.min(3,choices.length)},next));
    const available=choices.filter(i=>i.thumb);if(!available.length)throw Error('이 상품의 사진을 열 수 없습니다. 다른 상품 주소나 사진을 선택하세요.');
    const best=data.preferredSrc?available.find(i=>i.src===data.preferredSrc):available.find(i=>i.outline)||available.reduce((a,b)=>a.score>=b.score?a:b);
    if(!best)throw Error('링크에서 선택한 색상의 사진을 읽을 수 없어요. 잠시 후 다시 시도해 주세요.');
    return {name:data.name,url:data.url,choices:available,best,full:(i,activeSignal=signal)=>picture(i.src,1000,activeSignal,data.direct,i.outline)};
  }
  function inferType(title,defaultGroup='top'){
      const checks=[['shoes','boots',/부츠|boots?/i],['shoes','loafers',/로퍼|loafers?/i],['shoes','running',/러닝화|running shoe/i],['shoes','sneakers',/신발|운동화|스니커|sneakers?|shoes?|trainers?/i],['outer','overshirt',/오버셔츠|overshirt/i],['outer','parka',/바람막이|parka|windbreaker/i],['outer','jacket',/재킷|자켓|점퍼|jacket/i],['top','tee',/티셔츠|반팔|t[ -]?shirt|\btee\b/i],['top','shirt',/셔츠|옥스퍼드|shirt|oxford/i],['top','knit',/니트|스웨터|knit|sweater/i],['top','hood',/후드|후디|hood/i],['bottom','shorts',/반바지|쇼츠|shorts/i],['bottom','wide',/팬츠|바지|데님|pant|jeans?|trousers?/i],['hat','beanie',/비니|beanie/i],['hat','cap',/모자|볼캡|\bcap\b/i]];
      const found=checks.find(c=>c[2].test(title));return found?{group:found[0],cut:found[1]}:{group:defaultGroup,cut:Object.keys(cuts[defaultGroup])[0]};
    }
  async function loadImage(raw,signal){
    const url=publicUrl(raw);
    if(url.hostname==='image.msscdn.net'){
      const record=await metadata(url.href,signal),selected=record.images[0];
      return {src:await picture(selected.src,1000,signal,false,selected.outline),name:record.name,url:record.url,choice:selected};
    }
    return {src:await picture(url.href,1000,signal),name:'',url:url.href};
  }
  return {load,loadImage,publicUrl,inferType,maskedPhoto};
})();

