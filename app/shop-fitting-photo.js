// Completed photographs belong to the photographed person and the exact outfit revision.
const shopFittingPhoto=(()=>{
  let target=null,controller=null,recovery=null,failedImage="";
  const result=()=>target&&activePerson(prof())?.shopFittingPhotos?.[target.key];
  function verified(){
    const r=result();
    if(r?.src&&r.src!==failedImage&&(r.kind==='real'||r.source))return r;
    const ref=target?.reference;
    return ref?.src&&ref.src!==failedImage?{src:ref.src,kind:'ai',source:ref.source,appliedIds:target.outfit.map(i=>i.id)}:null;
  }
  function showAvailability(){
    const hint=$('shopGenerationHint');
    hint.hidden=!target||$('pendingMake').hidden||Boolean(controller);
    const availability=fitRequestBoard.getAvailability(),button=$('pendingMake');
    button.dataset.provider=availability.provider||'';
    if(!controller)button.textContent=availability.provider?'사진 보내고 착장 생성':'착용 사진 옵션';
    const text=hint.hidden?'':availability.hint;
    if(hint.textContent!==text)hint.textContent=text;
  }
  function buttons(){
    const record=verified(),busy=Boolean(controller);
    $('shopComparePerson').hidden=!record;
    const scope=$('shopPhotoScope');scope.textContent='';
    if(record){
      if(Array.isArray(record.appliedIds)){
        const applied=target.outfit.filter(i=>record.appliedIds.includes(i.id));
        const skipped=target.outfit.filter(i=>!record.appliedIds.includes(i.id));
        scope.textContent='사진에 적용한 옷 · '+applied.map(i=>i.name).join(', ')+(skipped.length?' / 생성에서 제외한 옷 · '+skipped.map(i=>i.name).join(', '):'');
      }else scope.textContent='이 사진에는 적용한 옷 목록이 기록되어 있지 않아요.';
    }
    $('shopPhotoActions').hidden=!target;
    $('shopPhotoOptions').hidden=!target;
    $('shopFullBoard').hidden=!record;
    $('shopFullBoard').disabled=!target||busy;$('shopMakePhoto').disabled=!target||busy;
    $('shopMakePhoto').textContent=busy?'사진 생성 중…':record?'착용 사진 관리':'상의·하의 AI 피팅';
    $('pendingMake').disabled=!target||busy;
    const partial=record&&Array.isArray(record.appliedIds)&&target.outfit.some(i=>!record.appliedIds.includes(i.id));
    $('pendingMake').hidden=!target||Boolean(record&&!partial);
    $('shopLocalPreview').hidden=$('pendingMake').hidden;$('shopLocalPreview').disabled=busy;
    $('pendingMake').textContent=busy?'착용 사진 생성 중…':'이 조합으로 착용 사진 만들기';
    $('shopComparePerson').classList.toggle('dark',!partial);
    showAvailability();
    $('shopCancelPhoto').hidden=!busy;
    $('shopExternalRecovery').hidden=busy||!recovery;
    $('shopPhotoLabel').hidden=!target;
    $('shopPhotoLabel').textContent=busy?'착용 사진 생성 중':!record?'코디 선택 완료 · 착용 사진 생성 전':partial?'착용 사진 준비됨 · 일부 품목 적용':record.kind==='ai'&&record.source!=='board'?'AI 착용 사진 준비됨':'등록한 착용 사진';
  }
  function sync(profile,outfit,garmentFirst,empty,shoppingItems){
    const fingerprint=!empty&&profile.portrait&&tryOnService.outfitKey(profile,outfit);
    const key=fingerprint&&JSON.stringify([fingerprint,garmentFirst,outfit.map(i=>profile.fitLayers?.[i.id]?.removeBg!==false)]);
    const changed=key!==target?.key;
    if(changed){
      controller?.abort();controller=null;failedImage='';recovery=null;
      $('shopPhotoMessage').textContent='';
    }
    target=key?{key,outfit,shoppingItems,person:profile.activePerson,profile:profile.id,reference:resolvedTryOnPhoto(profile,outfit)}:null;
    buttons();
    return verified()?.src||'';
  }
  function current(key){return Boolean(target&&key===target.key&&target.profile===prof().id&&target.person===prof().activePerson)}
  async function save(key,src,kind,source,appliedIds){
    if(!current(key))return false;
    const person=activePerson(prof());
    person.shopFittingPhotos||={};
    const next={src,kind,source,savedAt:Date.now(),outfitItems:outfitPhotoHistory.compactItems(target.outfit),...(appliedIds?{appliedIds}:{})};
    person.shopFittingPhotos[key]=outfitPhotoHistory.withEarlier(person.shopFittingPhotos[key],next);
    failedImage='';buttons();await shopRoom.refresh();
    const ok=await persist();
    if(current(key))$('shopPhotoMessage').textContent=window.otsaiSession?.account&&ok!==false?'이 사람의 같은 코디에서 다시 볼 수 있어요.':'이번 체험에서 착용 사진을 볼 수 있어요.';
    return true;
  }
  function choices(outfit){
    return [outfit.find(i=>i.group==='bottom'),outfit.find(i=>i.group==='outer')||outfit.find(i=>i.group==='top')].filter(item=>item&&tryOnService.garmentPhoto(item));
  }
  async function generate(snapshot,picks){
    if(controller||!current(snapshot.key))return;
    const ctl=new AbortController();controller=ctl;recovery=null;
    let expired=false;
    const timer=setTimeout(()=>{expired=true;ctl.abort()},12*60*1000);
    function report(message){if(current(snapshot.key)&&controller===ctl)$('shopPhotoMessage').textContent=message}
    try{
      buttons();report('피팅 서비스를 연결하는 중…');
      const src=await tryOnService.refineOutfit(prof(),picks,ctl.signal,report);
      if(!ctl.signal.aborted&&current(snapshot.key))await save(snapshot.key,src,'ai','original-person',picks.map(c=>c.item.id));
    }catch(error){
      if(current(snapshot.key)&&controller===ctl&&(expired||!ctl.signal.aborted))recovery={snapshot,picks};
      if(controller===ctl)report(expired?'피팅 서비스 응답이 늦어 요청을 중단했어요. 다시 시도할 수 있어요.':ctl.signal.aborted?'생성을 중단했어요.':error.message||'착용 사진을 만들지 못했어요. 다시 시도해 주세요.');
    }finally{clearTimeout(timer);if(controller===ctl){controller=null;buttons()}}
  }
  function handoff(snapshot,picks){
    if(!current(snapshot.key))return;
    tryOnService.handoffShopping(prof(),picks,()=>current(snapshot.key),(src,selected)=>save(snapshot.key,src,'ai','imported',selected.map(c=>c.item.id)));
  }
  function openBoard(requestedProvider){
    if(!target||controller)return;
    const snapshot=target,profile=prof(),account=window.otsaiSession?.account||'',fingerprint=tryOnService.outfitKey(profile,snapshot.outfit);
    const isCurrent=()=>current(snapshot.key)&&account===(window.otsaiSession?.account||'')&&tryOnService.outfitKey(prof(),target.outfit)===fingerprint;
    tryOnService.startBoard(profile,snapshot.outfit,isCurrent,(src,applied,engine)=>{
      const generated=engine==='openai'||engine==='huggingface';
      return isCurrent()?save(snapshot.key,src,generated?'ai':'imported',generated?engine:'board',applied.map(i=>i.id)):false;
    },requestedProvider);
  }
  function open(){
    if(!target||controller)return;
    const snapshot=target,picks=choices(snapshot.outfit);
    modal('이 코디의 착용 사진','<p id="photoOutfitNames" class="shopNote"></p><div id="photoInputTypes"></div><p id="shopSelectedScope" class="tryon-scope"></p>'+
      '<p class="tryon-consent" id="shopTransmission">생성하면 등록한 원본 전신 사진과 선택한 옷 사진을 Hugging Face의 FASHN 공개 데모로 전송해요.</p>'+
      '<div class="actions"><button type="button" class="btn" id="shopExternalPhoto">공식 데모로 피팅</button><button type="button" class="btn dark" id="shopConfirmPhoto">사진 전송하고 생성</button></div>'+
      '<details class="shopImportPhoto"><summary>완성된 착용 사진 등록</summary><label for="shopPhotoType">사진 종류</label><select id="shopPhotoType"><option value="real">촬영한 착용 사진</option><option value="ai">AI로 만든 착용 사진</option></select>'+
      '<label for="shopFinishedFile">이 조합으로 완성한 전신 사진</label><input type="file" id="shopFinishedFile" accept="image/*"><p id="shopImportNote" role="status"></p></details>');
    $('photoOutfitNames').textContent=snapshot.outfit.map(i=>i.name).join(' · ');
    const rows=picks.map(item=>{
      const row=document.createElement('div'),label=document.createElement('label'),check=document.createElement('input'),type=document.createElement('select');
      row.className='shopGenerateItem';check.type='checkbox';
      check.checked=true;
      type.disabled=!check.checked;type.setAttribute('aria-label',item.name+' 사진 유형');type.add(new Option('옷 단독 사진','flat-lay'));type.add(new Option('모델 착용 사진','model'));
      label.append(check,document.createTextNode(item.name));row.append(label,type);$('photoInputTypes').append(row);
      check.onchange=()=>{type.disabled=!check.checked;updateSelection()};return {item,type,check};
    });
    function updateSelection(){
      const selected=rows.filter(r=>r.check.checked).map(r=>r.item.id),excluded=snapshot.outfit.filter(i=>!selected.includes(i.id));
      $('shopConfirmPhoto').disabled=!selected.length;$('shopExternalPhoto').disabled=!selected.length;
      $('shopSelectedScope').textContent=(selected.length===2?'하의 다음에 상의를 입혀요. ':'')+(excluded.length?'생성에서 제외한 옷 · '+excluded.map(i=>i.name).join(', '):'선택한 옷을 모두 생성에 사용해요.');
    }
    updateSelection();
    if(!picks.length)$('shopTransmission').textContent='AI 생성에는 상의·아우터·하의 중 하나가 필요해요.';
    const selected=()=>rows.filter(r=>r.check.checked).map(r=>({item:r.item,type:r.type.value}));
    $('shopExternalPhoto').onclick=()=>handoff(snapshot,selected());
    $('shopConfirmPhoto').onclick=()=>{if(!current(snapshot.key))return;closeModal();generate(snapshot,selected())};
    const file=$('shopFinishedFile'),note=$('shopImportNote');
    file.onchange=async()=>{
      const input=file.files[0],kind=$('shopPhotoType').value;if(!input)return;
      file.disabled=true;note.textContent='착용 사진을 여는 중…';
      try{
        const src=await readPhoto(input,1600);
        if(!file.isConnected||!$('dialog').open||!current(snapshot.key))return;
        closeModal();await save(snapshot.key,src,kind,'imported');
      }catch{note.textContent='사진을 열 수 없어요. JPG, PNG 또는 WebP 파일을 선택해 주세요.'}
      finally{file.disabled=false;file.value=''}
    };
  }
  function unreadable(src){failedImage=src;buttons()}
  function bind(){
    document.addEventListener('outfitavailabilitychange',showAvailability);
    $('shopFullBoard').onclick=()=>openBoard();$('shopMakePhoto').onclick=open;
    $('shopLocalPreview').onclick=()=>openBoard('local');
    $('pendingMake').onclick=()=>openBoard($('pendingMake').dataset.provider);
    $('shopComparePerson').onclick=()=>{
      const r=verified();
      if(r)tryOnService.compareOriginal(prof().portrait,r.src,$('shopPhotoLabel').textContent);
    };
    $('shopCancelPhoto').onclick=()=>controller?.abort();
    $('shopExternalRecovery').onclick=()=>{if(recovery)handoff(recovery.snapshot,recovery.picks)};
  }
  return {openBoard,sync,bind,unreadable,key:()=>target?.key};
})();
