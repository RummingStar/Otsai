const privateHeaders = {
  "cache-control":"private, no-store",
  "vary":"Cookie, Authorization",
  "x-content-type-options":"nosniff",
  "cross-origin-resource-policy":"same-origin",
  "referrer-policy":"same-origin"
};
const mediaKey = /^@image\/([a-f0-9]{64})$/;
const maxBytes = 18 * 1024 * 1024;
const utf8 = new TextEncoder();

class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function result(body, status = 200, extra = {}) {
  return new Response(body, {status, headers:{...privateHeaders,...extra}});
}
function json(data, status = 200, extra = {}) {
  return result(JSON.stringify(data), status, {"content-type":"application/json; charset=utf-8",...extra});
}
async function hash(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(value)));
  return Array.from(bytes, x=>x.toString(16).padStart(2,"0")).join("");
}
async function visitor(req) {
  const id=req.headers.get("oai-authenticated-user-id");
  const email=req.headers.get("oai-authenticated-user-email");
  if (!id || !email) return {account:"", owner:false};
  return {account:await hash(id),owner:false};
}
function fail(status,msg) {throw new Problem(status,msg);}
async function readJSON(req) {
  if (!req.body || Number(req.headers.get("content-length")||0)>maxBytes) fail(413,"사진을 줄이고 다시 저장해 주세요.");
  const reader=req.body.getReader(), decoder=new TextDecoder(), chunks=[]; let size=0;
  try {
    while (true) {
      const {value,done}=await reader.read(); if(done)break;
      size+=value.length;
      if(size>maxBytes) {await reader.cancel();fail(413,"사진을 줄이고 다시 저장해 주세요.");}
      chunks.push(decoder.decode(value,{stream:true}));
    }
    chunks.push(decoder.decode());
    try{return JSON.parse(chunks.join(""));}catch{fail(400,"저장 형식을 확인해 주세요.");}
  } finally {reader.releaseLock();}
}
function inspectModel(model) {
  if(!model||model.version!==1||!Array.isArray(model.profiles)||!model.profiles.length||model.profiles.length>60||
    !model.profiles.every(p=>p&&typeof p.id==="string"&&Array.isArray(p.items)&&p.items.length<=650&&Array.isArray(p.people)&&p.s&&typeof p.s==="object")||
    !model.profiles.some(p=>p.id===model.active))fail(422,"옷장 형식을 확인해 주세요.");
  let nodes=0;
  const used=new Set();
  function visit(v,depth) {
    if(++nodes>180000||depth>48)fail(413,"옷장이 너무 큽니다.");
    if(typeof v==="string"){
      if(v.length>100000||v.startsWith("data:"))fail(422,"사진 형식을 확인해 주세요.");
      const m=mediaKey.exec(v);if(m)used.add(m[1]);
    }else if(v&&typeof v==="object"){
      for(const k of Object.keys(v)){
        if(["__proto__","prototype","constructor"].includes(k))fail(422,"옷장 형식을 확인해 주세요.");
        visit(v[k],depth+1);
      }
    }
  }
  visit(model,0);return used;
}
// The hosting edge can weaken HTTP ETags while compressing JSON. The storage
// revision identifies the original object, independent of its wire encoding.
function storageTag(value){return value?.replace(/^W\//,"")||"";}
function revisions(obj){return {etag:obj.httpEtag,"x-otsai-revision":obj.httpEtag};}
async function wardrobe(req,env,account){
  const key="wardrobes/v1/"+account+"/wardrobe.json";
  if(!env.BUCKET)fail(503,"서버 저장소에 연결하지 못했어요.");
  if(req.method==="GET"||req.method==="HEAD"){
    const obj=req.method==="HEAD"?await env.BUCKET.head(key):await env.BUCKET.get(key);
    if(!obj)return result(null,204);
    if(storageTag(req.headers.get("if-none-match"))===obj.httpEtag)return result(null,304,revisions(obj));
    return result(req.method==="HEAD"?null:obj.body,200,{"content-type":"application/json; charset=utf-8",...revisions(obj)});
  }
  if(req.method!=="PUT")return result(null,405,{allow:"HEAD, GET, PUT"});
  if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("sec-fetch-site")==="cross-site")fail(403,"이 사이트에서 다시 시도해 주세요.");
  if(!/^application\/json\b/i.test(req.headers.get("content-type")||""))fail(415,"지원하지 않는 형식입니다.");
  const match=storageTag(req.headers.get("if-match")),create=req.headers.get("if-none-match")==="*";
  if((create&&match)||(!create&&!/^"[a-zA-Z0-9-]{1,90}"$/.test(match||"")))fail(428,"최신 옷장을 먼저 불러와 주세요.");
  const current=await env.BUCKET.get(key);
  if(create?!!current:!current||current.httpEtag!==match){await current?.body?.cancel();fail(412,"다른 기기에서 옷장이 변경됐어요.");}
  const input=await readJSON(req);
  const used=inspectModel(input?.model),provided=input.media;
  if(!provided||typeof provided!=="object"||Array.isArray(provided))fail(422,"사진 형식을 확인해 주세요.");
  const prior=current?await current.json():{media:{}},media=Object.create(null);
  for(const id of Object.keys(provided)){
    const data=provided[id];
    if(!used.has(id)||typeof data!=="string"||!/^data:image\/(?:webp|jpeg|png|gif|avif);base64,/.test(data)||await hash(data)!==id)fail(422,"사진 데이터를 확인해 주세요.");
  }
  for(const id of used){
    media[id]=provided[id]||prior.media[id];if(!media[id])fail(422,"저장할 사진이 누락됐어요.");
  }
  const record=JSON.stringify({model:input.model,media});
  if(utf8.encode(record).length>maxBytes)fail(413,"계정 저장 용량을 넘었어요. 사진을 줄여 주세요.");
  const conditional=new Headers(create?{"If-None-Match":"*"}:{"If-Match":match});
  const saved=await env.BUCKET.put(key,record,{onlyIf:conditional,httpMetadata:{contentType:"application/json"}});
  if(!saved)fail(412,"다른 기기에서 옷장이 변경됐어요.");
  return result(null,204,revisions(saved));
}
function decode64(data){
  const text=atob(data), bytes=new Uint8Array(text.length);
  for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i);
  return bytes;
}
async function ownerPreset(secret,encoded=OWNER_PRESET){
  const bytes=decode64(encoded);
  const key=await crypto.subtle.importKey("raw",decode64(secret),"AES-GCM",false,["decrypt"]);
  const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.subarray(0,12)},key,bytes.subarray(12));
  return unpack(new Uint8Array(clear));
}
async function ownerPhotoScript(secret){
  const script=await new Response(await ownerPreset(secret)).text();
  const prefix="window.otsaiPreset=";
  if(!script.startsWith(prefix))throw Error("Invalid photo preset");
  const profile=JSON.parse(script.slice(prefix.length).trim().replace(/;$/,""));
  delete profile.rearViews;
  delete profile.sideViews;
  return prefix+JSON.stringify(profile)+";";
}
function unpack(bytes) {
  return new Response(bytes).body.pipeThrough(new DecompressionStream("gzip"));
}
async function weather(req){
  if(req.method!=="GET")return result(null,405,{allow:"GET"});
  const params=new URL(req.url).searchParams;
  const coord=(key,limit)=>{
    const raw=params.get(key);
    if(!raw||!/^[-+]?\d{1,3}(?:\.\d{1,2})?$/.test(raw)||Math.abs(Number(raw))>limit)fail(400,"위치를 확인해 주세요.");
    return Number(raw).toFixed(2);
  };
  const latitude=coord("latitude",90),longitude=coord("longitude",180);
  const url=new URL("https://api.open-meteo.com/v1/forecast");
  url.search=new URLSearchParams({latitude,longitude,
    current:"temperature_2m,relative_humidity_2m,weather_code",timezone:"auto",timeformat:"unixtime"});
  const met=new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
  met.search=new URLSearchParams({lat:latitude,lon:longitude});
  async function forecast(endpoint){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
    try{
      const response=await fetch(endpoint.href,{signal:controller.signal,headers:{Accept:"application/json",
        "User-Agent":"OtsaiWeather/1.0"}});
      if(!response.ok)throw Error("upstream "+response.status);
      const data=await response.json();
      if(endpoint===url){
        const {current,utc_offset_seconds}=data;
        if(current&&Math.abs(Date.now()-current.time*1000)<3600000)return {current,utc_offset_seconds};
      }else{
        const now=Date.now();
        const point=data.properties?.timeseries?.find(p=>{const age=now-Date.parse(p.time);return age>=0&&age<3600000});
        const d=point?.data?.instant?.details,symbol=point?.data?.next_1_hours?.summary?.symbol_code||point?.data?.next_6_hours?.summary?.symbol_code;
        if(d&&symbol){
          const code=/snow|sleet/.test(symbol)?71:/thunder|rain|shower/.test(symbol)?61:/fog|cloudy/.test(symbol)?3:/clearsky|fair/.test(symbol)?0:null;
          if(code!==null)return {provider:"met.no",utc_offset_seconds:0,current:{time:Date.parse(point.time)/1000,temperature_2m:d.air_temperature,relative_humidity_2m:d.relative_humidity,weather_code:code}};
        }
      }
      throw Error("missing current data");
    }finally{clearTimeout(timer);}
  }
  try{return json(await Promise.any([forecast(url),forecast(met)]));}
  catch(error){console.warn("Weather sources unavailable",error.errors?.map(e=>e.message).join(", "));}
  return json({error:"날씨 제공처의 응답을 받지 못했어요."},503);
}
export default {
  async fetch(req,env) {
    try {
      const path=new URL(req.url).pathname;
      if(path==="/assets/denim-campus-v1.webp"){
        if(req.method!=="GET"&&req.method!=="HEAD")return result(null,405,{allow:"GET, HEAD"});
        const headers={"content-type":"image/webp","cache-control":"public, max-age=31536000, immutable","x-content-type-options":"nosniff"};
        return new Response(req.method==="HEAD"?null:Uint8Array.from(atob(HERO_WEBP),c=>c.charCodeAt(0)),{headers});
      }
      if(path==="/api/shop-product"||path==="/api/shop-image"){
        try{return await shopImport(req,path==="/api/shop-image"?"image":"page");}
        catch(error){if(error instanceof Problem)throw error;return json({error:"쇼핑몰에 연결하지 못했습니다. 잠시 후 다시 시도하세요."},502);}
      }
      if(path==="/api/outfit-photo")return await fullOutfitPhoto(req,env);
      if(path==="/api/weather")return await weather(req);
      if(path==="/api/wardrobe"){
        const user=await visitor(req);if(!user.account)fail(401,"저장하려면 로그인해 주세요.");
        if(req.headers.get("x-otsai-account")!==user.account)fail(409,"로그인 계정이 변경됐어요. 페이지를 다시 열어 주세요.");
        return await wardrobe(req,env,user.account);
      }
      if(req.method!=="GET"&&req.method!=="HEAD")return result(null,405,{allow:"GET, HEAD"});
      if(path==="/api/session.js"){
        if(req.headers.get("sec-fetch-site")==="cross-site")return result(null,403);
        const user=await visitor(req);
        return result(req.method==="HEAD"?null:"window.otsaiSession="+JSON.stringify(user)+";",200,{"content-type":"text/javascript; charset=utf-8"});
      }
      if(path==="/api/owner-looks.js"){
        const user=await visitor(req);
        if(!user.owner||req.headers.get("sec-fetch-site")==="cross-site")return result(null,403);
        const js=await ownerPreset(env.OWNER_LOOKS_KEY,OWNER_LOOKS);
        return result(req.method==="HEAD"?null:js,200,{"content-type":"text/javascript; charset=utf-8"});
      }
      if(path==="/api/owner-preset.js"){
        const user=await visitor(req);
        if(!user.owner||req.headers.get("sec-fetch-site")==="cross-site")return result(null,403);
        return result(req.method==="HEAD"?null:await ownerPhotoScript(env.OWNER_PRESET_KEY),200,{"content-type":"text/javascript; charset=utf-8"});
      }
      if(path==="/"||path==="/index.html")return result(req.method==="HEAD"?null:unpack(decode64(ROOM_HTML)),200,{"content-type":"text/html; charset=utf-8"});
      return result(null,404);
    }catch(error){
      if(error instanceof Problem)return json({error:error.message},error.status);
      console.error("Wardrobe request failed",error.name);
      return json({error:"서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."},503);
    }
  }
};
