const cloud = (() => {
  const session=window.otsaiSession||{account:"",owner:false};
  const cacheKey="cloud:v1:"+session.account;
  let db, etag="", base=null, ready=false, busy=false, localChain=Promise.resolve(), timer, again=false, revision=0, offline=false;
  let blocked=false;
  const builtins=new Map(), imageHashes=new Map();
  function note(message) {
    const status=document.getElementById("cloudStatus");
    if(status&&status.textContent!==message)status.textContent=message;
  }
  function accountBar() {
    const link=document.getElementById("cloudAccount");
    if(session.account){link.textContent="로그아웃";link.href="/signout-with-chatgpt?return_to=%2F";note("내 옷장 불러오는 중");}
    else if(fileDemo()){note("개인 시연 · 이 창에서 추가한 옷과 사진은 새로고침하면 사라져요.");}
    else{
      link.onclick=keepForLogin;
      note("체험 중 · 추가한 옷과 사진은 새로고침하면 사라져요.");
    }
    if(session.account)link.onclick=()=>{
      if(new URL(link.href,location.href).pathname!=="/signout-with-chatgpt")return;
      const token=draftToken();if(token)forgetDraft(token);
    };
  }
  function registerAssets(){
    for(const [id,src] of [["studio",studioPortrait],["owner",personalPortrait],...catalogPhotos.map((v,i)=>["catalog-"+i,v])]){
      if(src)builtins.set(src,"@builtin/"+id);
    }
  }
  const builtinValues=new Map();
  function convert(value,fn) {
    if(typeof value==="string")return fn(value);
    if(Array.isArray(value))return value.map(v=>convert(v,fn));
    if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,convert(v,fn)]));
    return value;
  }
  async function imageHash(data){
    let key=imageHashes.get(data);
    if(!key){
      const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(data));
      key=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
      if(imageHashes.size>100)imageHashes.clear();
      imageHashes.set(data,key);
    }
    return key;
  }
  async function pack(snapshot) {
    const found=new Set(), ids=new Map(), media={};
    convert(snapshot,s=>{if(s.startsWith("data:image/")&&!builtins.has(s))found.add(s);return s;});
    for(const data of found){const id=await imageHash(data);ids.set(data,id);media[id]=data;}
    const model=convert(snapshot,s=>{
      if(builtins.has(s))return builtins.get(s);
      if(ids.has(s))return "@image/"+ids.get(s);
      return s.startsWith("@")?"@text/"+s:s;
    });
    return {model,media};
  }
  function hydrate(model,media){
    return convert(model,s=>{
      if(s.startsWith("@text/"))return s.slice(6);
      if(s.startsWith("@builtin/"))return builtinValues.get(s)||"";
      if(s.startsWith("@image/")){const data=media[s.slice(7)];if(!data)throw Error("사진이 누락됐어요.");return data;}
      return s;
    });
  }
  function same(a,b){return a===b||JSON.stringify(a)===JSON.stringify(b);}
  const record=v=>v&&typeof v==="object"&&!Array.isArray(v);
  function merge(before,mine,theirs){
    if(same(before,mine))return theirs;
    if(same(before,theirs)||same(mine,theirs))return mine;
    if([before,mine,theirs].every(Array.isArray)&&[...before,...mine,...theirs].every(v=>record(v)&&typeof v.id==="string")){
      const maps=[before,mine,theirs].map(a=>new Map(a.map(v=>[v.id,v])));
      return [...new Set([...mine,...theirs].map(v=>v.id))].map(id=>merge(...maps.map(m=>m.get(id)))).filter(v=>v!==undefined);
    }
    if(record(mine)&&record(theirs)&&(record(before)||before===undefined)){
      return Object.fromEntries([...new Set([...Object.keys(mine),...Object.keys(theirs)])].map(k=>[k,merge(before?.[k],mine[k],theirs[k])]).filter(([,v])=>v!==undefined));
    }
    return mine;
  }
  function reconcile(before,mine,theirs){
    if(!before)return theirs;
    const joined=merge(before,mine,theirs);
    if(!joined.profiles.some(p=>p.id===joined.active))joined.active=joined.profiles[0]?.id;
    return joined.profiles.length?joined:theirs;
  }
  function idleForRemote(){
    return !document.querySelector("dialog[open]")&&!document.activeElement?.matches("textarea,input:not([type=button]),select")&&!document.hidden;
  }
  async function network(method,input,tag){
    const headers={"X-Otsai-Account":session.account};
    if(method==="PUT"){headers["Content-Type"]="application/json";headers[tag?"If-Match":"If-None-Match"]=tag||"*";}
    else if(tag)headers["If-None-Match"]=tag;
    const res=await fetch("/api/wardrobe",{method,headers,credentials:"same-origin",cache:"no-store",body:input?JSON.stringify(input):undefined,signal:AbortSignal.timeout(25000)});
    if(res.status===409){blocked=true;note("로그인 계정이 변경됐어요");location.reload();throw Error("account");}
    if(res.status===401){blocked=true;note("로그인이 만료됐어요 · 다시 로그인해 주세요");let a=document.getElementById("cloudAccount");a.textContent="다시 로그인";a.href="/signin-with-chatgpt?return_to=%2F";throw Error("auth");}
    if(!res.ok&&![304,412].includes(res.status)){
      let error;try{error=(await res.json()).error;}catch{}
      const e=new Error(error||"연결되면 다시 저장할게요");e.status=res.status;throw e;
    }
    return res;
  }
  const strongTag=value=>value?.replace(/^W\//,"")||"";
  const responseTag=res=>strongTag(res.headers.get("x-otsai-revision")||res.headers.get("etag"));
  async function loadRemote(){
    const res=await network("GET");
    return res.status===204?null:{...(await res.json()),etag:responseTag(res)};
  }
  const cacheRead=key=>req(db.transaction("desk").objectStore("desk").get(key));
const handoffKey="otsai:login-draft:v1",draftPrefix="guest-transfer:",draftLife=24*60*60*1000;
  const guestHint="이번 체험에 추가했어요. 새로고침하면 사라져요.";
  let dbOpening=null,guestInitial="",guestEdited=false,preparing=false,transfer=null,reviewButton=null,importing=false;
  function openDesk(){
    if(!dbOpening){
      dbOpening=new Promise((resolve,reject)=>{
        const op=indexedDB.open("fit-fm-studio-v1",1);
        op.onupgradeneeded=()=>op.result.createObjectStore("desk");
        op.onsuccess=()=>{db=op.result;resolve(db)};
        op.onerror=()=>reject(op.error);
      }).catch(error=>{dbOpening=null;throw error});
    }
    return dbOpening;
  }
  function draftToken(){
    try{return sessionStorage.getItem(handoffKey)||""}catch{return ""}
  }
  async function draftTransaction(token,operation){
    const desk=await openDesk();
    return new Promise((resolve,reject)=>{
      const tx=desk.transaction("desk","readwrite"),store=tx.objectStore("desk");
      const key=draftPrefix+token,get=store.get(key);let result;
      get.onsuccess=()=>{result=operation(get.result,store,key)};
      tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  async function pruneDrafts(){
    const desk=await openDesk();
    const tx=desk.transaction("desk","readwrite"),store=tx.objectStore("desk");
    const cursor=store.openKeyCursor(IDBKeyRange.bound(draftPrefix,draftPrefix+"\uffff"));
    cursor.onsuccess=()=>{
      const it=cursor.result;if(!it)return;
      const created=Number(String(it.key).slice(draftPrefix.length).split("-")[0]);
      if(created<Date.now()-draftLife)store.delete(it.key);
      it.continue();
    };
  }
  function clearMarker(token){
    try{if(draftToken()===token)sessionStorage.removeItem(handoffKey)}catch{}
  }
  async function forgetDraft(token){
    clearMarker(token);
    if(token)await draftTransaction(token,(record,store,key)=>{
      if(record&&(!record.account||record.account===session.account))store.delete(key);
    }).catch(()=>{});
  }
  function fileDemo(){return location.protocol==="file:"}
  function guestChanged(){
    if(fileDemo()||guestEdited||!guestInitial||!state)return;
    if(JSON.stringify(state)!==guestInitial){
      guestEdited=true;guestInitial="";
      document.getElementById("cloudAccount").textContent="로그인하고 보관";
      note("체험 중 · 이 탭의 옷과 사진을 로그인한 계정으로 옮길 수 있어요.");
    }
  }
  function savedFeedback(signedMessage){
    if(session.account){notify(signedMessage);return}
    guestChanged();notify(guestHint);
    const host=dialog.open?document.getElementById("modalBody"):document.getElementById("toast");
    if(!host)return;
    let notice;
    if(dialog.open){
      document.getElementById("guestSavedMessage")?.remove();
      notice=document.createElement("p");notice.id="guestSavedMessage";notice.textContent=guestHint;host.append(notice);
    }
    if(fileDemo())return;
    const action=document.createElement("button");action.type="button";action.className="toastKeep";
    action.textContent="로그인하고 보관";
    action.onclick=()=>document.getElementById("cloudAccount").click();
    (notice||host).append(" ",action);
  }
  async function keepForLogin(event){
    if(fileDemo()||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button>0)return;
    guestChanged();
    if(!guestEdited)return;
    event.preventDefault();if(preparing)return;
    const link=event.currentTarget,token=Date.now()+"-"+crypto.randomUUID();
    preparing=true;link.setAttribute("aria-busy","true");
    try{
      const previous=draftToken(),snapshot=structuredClone(state);
      const draft={receipt:crypto.randomUUID(),account:"",created:Date.now(),snapshot};
      await draftTransaction(token,(_,store,key)=>store.put(draft,key));
      sessionStorage.setItem(handoffKey,token);
      if(draftToken()!==token)throw Error("저장 공간을 사용할 수 없어요.");
      if(previous&&previous!==token)await forgetDraft(previous);
      const target=new URL("/signin-with-chatgpt",location.origin);
      target.searchParams.set("return_to",location.pathname+location.search+location.hash);
      location.assign(target.href);
    }catch{
      await forgetDraft(token);
      const message="로그인용 임시 보관이 되지 않았어요. 이 탭을 유지한 채 브라우저 저장 공간을 확인해 주세요.";
      note(message);notify(message);
    }finally{preparing=false;link.removeAttribute("aria-busy")}
  }
  async function pendingDraft(account){
    const token=draftToken();if(!token||fileDemo())return null;
    const found=await draftTransaction(token,(row,store,key)=>{
      if(!row)return null;
      if(row.created<Date.now()-draftLife){store.delete(key);return null}
      if(row.account&&row.account!==account)return null;
      if(account&&!row.account){row.account=account;store.put(row,key)}
      return {token,...row};
    });
    if(!found)clearMarker(token);
    return found;
  }
  function importedProfile(source,draft,profiles){
    const marker=draft.receipt+":"+source.id;
    const existing=profiles.find(p=>p.guestTransferId===marker);
    if(existing)return {profile:existing,added:false};
    let item=structuredClone(source);
    if(profiles.some(p=>p.id===source.id)){
      const newId=crypto.randomUUID();
      // Result keys contain JSON arrays, sometimes as strings inside a second JSON array.
      const rekey=value=>{
        if(typeof value==="string"){
          if(value===source.id)return newId;
          if(value.startsWith("[")&&value.includes(source.id)){
            try{return JSON.stringify(rekey(JSON.parse(value)))}catch{}
          }
          return value;
        }
        if(Array.isArray(value))return value.map(rekey);
        if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[rekey(k),rekey(v)]));
        return value;
      };
      item=rekey(item);
    }
    item.guestTransferId=marker;
    if(item.name==="나의 옷장")item.name="체험 옷장";
    const label=item.name;let suffix=2;
    while(profiles.some(p=>p.name===item.name)){item.name=label+" ("+suffix+")";suffix++}
    return {profile:item,added:true};
  }
  function addTransfer(accountState,draft){
    const next=structuredClone(accountState);
    for(const source of draft.snapshot.profiles){
      const {profile,added}=importedProfile(source,draft,next.profiles);
      if(added)next.profiles.push(profile);
      if(source.id===draft.snapshot.active)next.active=profile.id;
    }
    return next;
  }
  async function saveTransfer(draft){
    // Wait for an older account write before starting this conditional read/merge/write.
    while(busy&&!blocked)await new Promise(resolve=>setTimeout(resolve,80));
    if(blocked||draft.token!==draftToken())throw Error("현재 로그인 계정을 확인해 주세요.");
    busy=true;
    try{
      for(let attempt=0;attempt<3;attempt++){
        const remote=await loadRemote(),before=structuredClone(state),mine=await pack(before);
        const merged=remote?hydrate(reconcile(base,mine.model,remote.model),{...mine.media,...remote.media}):before;
        const combined=addTransfer(merged,draft),packed=await pack(combined);
        const media=Object.fromEntries(Object.entries(packed.media).filter(([id])=>!remote?.media?.[id]));
        const reply=await network("PUT",{model:packed.model,media},remote?.etag||"");
        if(reply.status===412)continue;
        base=packed.model;etag=responseTag(reply);offline=false;
        state=reconcile(before,state,combined);
        revision++;render();await checkpoint().catch(()=>{});
        return;
      }
      throw Error("다른 기기에서 옷장이 바뀌었어요. 다시 가져오기를 눌러 주세요.");
    }finally{busy=false;again=false;schedule(150)}
  }
  function clearReview(){
    reviewButton?.remove();reviewButton=null;transfer=null;
  }
  function reviewTransfer(){
    const draft=transfer;if(!draft||importing)return;
    modal("체험 옷장을 가져올까요?",'<p>이 탭에서 고른 옷, 인물 사진과 쇼핑 상품을 현재 로그인한 계정에 별도 옷장으로 추가해요.</p><p id="transferStatus" role="status" aria-live="polite"></p><div class="actions"><button type="button" id="transferDiscard" class="btn">초안 버리기</button><button type="button" id="transferAccept" class="btn dark">이 계정에 가져오기</button></div>');
    const accept=document.getElementById("transferAccept"),discard=document.getElementById("transferDiscard"),status=document.getElementById("transferStatus");
    discard.onclick=async()=>{if(importing)return;await forgetDraft(draft.token);clearReview();closeModal();notify("체험 초안을 지웠어요.")};
    accept.onclick=async()=>{
      if(importing)return;
      importing=true;accept.disabled=discard.disabled=true;status.textContent="계정 옷장에 저장하는 중…";
      try{
        await saveTransfer(draft);await forgetDraft(draft.token);clearReview();
        if(accept.isConnected&&dialog.open)closeModal();
        note("내 옷장 · 동기화됨");notify("체험 옷장을 계정에 보관했어요.");
      }catch(error){
        const message=error.status===413||error.status===422?error.message:"계정에 가져오지 못했어요. 연결을 확인하고 다시 시도해 주세요.";
        status.textContent=message;if(!status.isConnected)notify(message);
      }finally{importing=false;accept.disabled=discard.disabled=false}
    };
  }
  async function offerTransfer(){
    try{transfer=await pendingDraft(session.account)}catch{note("체험 옷장을 읽지 못했어요. 새로고침해 다시 시도해 주세요.");return}
    if(!transfer)return;
    reviewButton=document.createElement("button");reviewButton.className="btn small";reviewButton.textContent="체험 옷장 가져오기";
    reviewButton.onclick=reviewTransfer;document.getElementById("cloudStatus").after(reviewButton);
    if(!dialog.open)reviewTransfer();
  }
  function checkpoint(){
    if(!session.account||!state||!db)return Promise.resolve();
    const write=()=>new Promise((ok,no)=>{
      const tx=db.transaction("desk","readwrite");
      tx.objectStore("desk").put({data:state,etag,base},cacheKey);
      tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error);
    });
    localChain=localChain.catch(()=>{}).then(write);
    return localChain;
  }
  async function open(){
    accountBar();registerAssets();for(const [src,id] of builtins)builtinValues.set(id,src);
    if(fileDemo())return null;
    pruneDrafts().catch(()=>{});
    if(!session.account){
      if(draftToken()){
        try{
          const pending=await pendingDraft("");
          if(pending){
            const snapshot=pending.snapshot;await forgetDraft(pending.token);
            guestEdited=true;document.getElementById("cloudAccount").textContent="로그인하고 보관";
            return snapshot;
          }
        }catch{}
      }
      return null;
    }
    try{await openDesk()}catch{}
    let cached,legacy;
    try{if(db)cached=await cacheRead(cacheKey);
      if(!cached&&session.owner){legacy=db?await cacheRead("state"):null;if(!legacy)legacy=JSON.parse(localStorage.getItem("fit-fm-v1")||"null");}
    }catch{}
    etag=strongTag(cached?.etag);base=cached?.base||null;
    try{
      const remote=await loadRemote();offline=false;
      if(remote){
        const local=cached?.data?await pack(cached.data):null;
        const joined=local?reconcile(base,local.model,remote.model):remote.model;
        etag=remote.etag;base=remote.model;return hydrate(joined,{...local?.media,...remote.media});
      }
      etag="";base=null;
    }catch(e){offline=true;note("서버 연결 대기 중");}
    return cached?.data||legacy||null;
  }
  async function sync(){
    if(!ready||!session.account||blocked)return;
    if(busy){again=true;return;}
    busy=true;
    try{
      const start=revision, snapshot=structuredClone(state), packed=await pack(snapshot);
      if(revision!==start){again=true;return;}
      let local=packed.model;
      const dirty=!same(local,base);
      if(!dirty||offline){
        if(!dirty&&!idleForRemote())return;
        const head=await network("HEAD",null,etag);
        if(head.status!==304&&responseTag(head)!==etag){
          const remote=await loadRemote();
          if(remote){
            if(!idleForRemote()||revision!==start){return;}
            local=reconcile(base,local,remote.model);
            state=hydrate(local,{...packed.media,...remote.media});base=remote.model;etag=remote.etag;
            render();await checkpoint();
          }
        }
      }
      offline=false;
      if(same(local,base)){note("내 옷장 · 동기화됨");return;}
      note("내 옷장 저장 중");
      const known=new Set();convert(base,s=>{if(s.startsWith("@image/"))known.add(s.slice(7));return s;});
      const media=Object.fromEntries(Object.entries(packed.media).filter(([id])=>!known.has(id)));
      const res=await network("PUT",{model:local,media},etag);
      if(res.status===412){offline=true;again=idleForRemote();note("다른 기기의 변경을 확인하고 있어요");return;}
      base=local;etag=responseTag(res);await checkpoint();
      note(revision===start?"내 옷장 · 동기화됨":"내 옷장 저장 중");
    }catch(e){
      if(!blocked){offline=true;note(e.status===413||e.status===422?e.message:"연결 대기 · 이 기기에 저장 중");}
    }finally{busy=false;if(again){again=false;schedule(400);}}
  }
  function schedule(ms=550){clearTimeout(timer);timer=setTimeout(sync,ms);}
  function changed(){
    if(!session.account){guestChanged();return Promise.resolve();}
    revision++;schedule();return checkpoint().catch(()=>{note("기기 저장 공간을 확인해 주세요");return false});
  }
  function start(){
    ready=true;
    if(!session.account){if(!fileDemo()&&!guestEdited)guestInitial=JSON.stringify(state);return}
    if(draftToken())offerTransfer();
    schedule(60);setInterval(()=>{if(!document.hidden)sync();},5000);
    window.addEventListener("pageshow",event=>{if(event.persisted)location.reload()});
    window.addEventListener("online",()=>schedule(30));
    window.addEventListener("focus",()=>schedule(30));
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)schedule(30);});
  }
  return {open,changed,start,savedFeedback};
})();
