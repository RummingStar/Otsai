// Only the explicit generation action sends the current person's photo and selected garments.
const fitRequestBoard=(()=>{
  const names={top:'상의',bottom:'하의',outer:'아우터',shoes:'신발',hat:'모자'};
  const order=['top','bottom','outer','shoes','hat'];
  function instructions(items){
    const parts=items.map((item,i)=>(i+1)+'. '+(names[item.group]||'아이템')+' '+item.name);
    const categories=new Set(items.map(i=>i.group)),details=[];
    if(categories.has('top')&&categories.has('outer'))details.push('상의를 안쪽에, 아우터를 바깥쪽에 입히고 목과 소매에서 두 겹의 경계가 자연스럽게 보이도록 해 주세요.');
    if(categories.has('bottom'))details.push('바짓단의 길이와 폭은 상품 사진을 따르고 발등 위에 생기는 접힘을 자연스럽게 표현해 주세요.');
    if(categories.has('hat'))details.push('모자가 이마와 정수리를 따라 머리 각도에 맞게 놓이도록 해 주세요.');
    return '첨부한 보드 왼쪽의 원본 인물을 기준으로 전신 착용 사진 한 장을 만들어 주세요. 오른쪽 상품 사진의 옷과 액세서리를 모두 착용하고, 목록에 없는 부위는 원본 착장을 유지해 주세요.\n'+parts.join('\n')+'\n얼굴, 목 길이, 어깨너비, 허리 위치, 팔다리 비율, 자세와 카메라 각도는 원본에 맞춰 주세요. 옷은 몸의 곡면을 따라 주름과 그림자가 생기게 하고 색, 소재와 실루엣을 유지해 주세요. '+details.join(' ')+' 머리부터 신발 끝까지 여백을 두고 밝은 단색 배경에 담아 주세요. 결과에는 완성된 착장 사진만 보여 주세요.';
  }
const hints={
    checking:'전체 착장 생성 연결을 확인하고 있어요.',
    ready:'버튼을 누르면 전신 사진과 선택한 옷 사진을 OpenAI에 보내요. 완성된 착장이 여기에 표시돼요.',
    demo:'버튼을 누르면 전신 사진과 선택한 옷 사진을 Hugging Face의 FLUX.2 Klein 공개 데모에 보내요. 완성된 착용 사진은 이 화면에 표시돼요.'
  };
  let configured=null,checkedAt=0,pendingCheck=null;
  function getAvailability(){
    let state;
    if(location.protocol==='file:'||!window.otsaiSession?.account)state='demo';
    else if(configured===null)state='checking';
    else state=configured===true?'ready':'demo';
    return {state,hint:hints[state],provider:state==='ready'?'openai':state==='demo'?'huggingface':null};
  }
  function checkAvailability(){
    if(location.protocol==='file:'||!window.otsaiSession?.account)return Promise.resolve(getAvailability());
    if(pendingCheck)return pendingCheck;
    if(Date.now()-checkedAt<30000)return Promise.resolve(getAvailability());
    pendingCheck=(async()=>{
      try{
        const response=await fetch('/api/outfit-photo',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(!response.ok)throw Error();
        const data=await response.json();
        if(typeof data.available!=='boolean')throw Error();
        configured=data.available;
      }catch{configured='offline'}
      checkedAt=Date.now();pendingCheck=null;
      document.dispatchEvent(new Event('outfitavailabilitychange'));
      return getAvailability();
    })();
    return pendingCheck;
  }

  async function imageSource(src,signal){
    const url=new URL(src,location.href),local=url.origin===location.origin;
    if(!local&&!['https:','data:','blob:'].includes(url.protocol))throw Error('이미지 주소를 열 수 없어요. 사진 파일을 다시 등록해 주세요.');
    const pending=AbortSignal.any([signal,AbortSignal.timeout(20000)]);
    const response=await fetch(url.href,{signal:pending,mode:'cors',credentials:local?'same-origin':'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error('이미지를 불러올 수 없어요.');
    const blob=await response.blob(),objectURL=URL.createObjectURL(blob),image=new Image();
    try{image.src=objectURL;await image.decode();if(signal.aborted)throw new DOMException('중단','AbortError');return image}
    finally{URL.revokeObjectURL(objectURL)}
  }
  function contain(ctx,image,rect,crop){
    const [x,y,w,h]=rect,[l,t,r,b]=crop||[0,0,1,1],iw=image.naturalWidth,ih=image.naturalHeight;
    const sw=(r-l)*iw,sh=(b-t)*ih,k=Math.min(w/sw,h/sh),dw=sw*k,dh=sh*k;
    ctx.drawImage(image,l*iw,t*ih,sw,sh,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
  }
  async function garmentSheet(items,signal){
    const cols=Math.min(2,items.length),cell=480,rows=Math.ceil(items.length/cols);
    const canvas=document.createElement('canvas');canvas.width=cols*cell;canvas.height=rows*cell;
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    for(const [i,item] of items.entries()){
      const x=(i%cols)*cell,y=Math.floor(i/cols)*cell;
      const img=await imageSource(item.src,signal);
      contain(ctx,img,[x+8,y+8,cell-16,cell-16],item.crop);
    }
    signal.throwIfAborted();
    const blob=await new Promise(done=>canvas.toBlob(done,'image/jpeg',.93));
    if(!blob)throw Error('옷 사진을 준비할 수 없어요.');
    return blob;
  }
  async function make(person,items,signal){
    const pad=32,heading=68,cols=items.length===1?1:2,cellW=400,cellH=Math.min(470,Math.max(240,Math.floor(2200/Math.ceil(items.length/cols)))),left=740;
    const rows=Math.ceil(items.length/cols),height=Math.max(1250,heading+pad*2+rows*cellH);
    const canvas=document.createElement('canvas');canvas.width=left+cols*cellW+pad*3;
    const measure=canvas.getContext('2d');measure.font='22px sans-serif';
    const lines=[];
    for(const paragraph of instructions(items).split('\n')){
      let line='';
      for(const word of paragraph.split(/\s+/)){
        const combined=line?line+' '+word:word;
        if(line&&measure.measureText(combined).width>canvas.width-pad*2){lines.push(line);line=word}else line=combined;
      }
      if(line)lines.push(line);
    }
    canvas.height=height+pad*3+(lines.length+1)*32;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#171a1c';ctx.font='bold 28px sans-serif';
    ctx.fillText('인물 원본',pad,50);ctx.fillText('착용할 아이템',left+2*pad,50);
    try{contain(ctx,await imageSource(person.image,signal),[pad,heading,left,height-heading-pad])}
    catch(e){if(signal.aborted)throw e;throw Error('원본 인물 사진을 열 수 없어요. 전신 사진 파일을 다시 등록해 주세요.')}
    for(const [i,item] of items.entries()){
      const x=left+2*pad+(i%cols)*cellW,y=heading+Math.floor(i/cols)*cellH;
      ctx.fillStyle='#272d31';ctx.font='bold 23px sans-serif';ctx.fillText((i+1)+'. '+(names[item.group]||'아이템'),x+8,y+28);
      ctx.font='19px sans-serif';ctx.fillText(item.name,x+8,y+57,cellW-24);
      try{contain(ctx,await imageSource(item.src,signal),[x+10,y+68,cellW-20,cellH-83],item.crop)}
      catch(e){if(signal.aborted)throw e;throw Error('“'+item.name+'” 사진을 읽을 수 없어요. 쇼핑몰에서 이미지 읽기를 제한할 수 있어요. 상품 사진 파일을 등록한 뒤 다시 저장해 주세요.')}
    }
    ctx.fillStyle='#212521';ctx.font='bold 25px sans-serif';ctx.fillText('사진 생성 요청',pad,height+pad);
    ctx.font='22px sans-serif';
    lines.forEach((line,i)=>ctx.fillText(line,pad,height+pad+(i+1)*32));
    if(signal.aborted)throw new DOMException('중단','AbortError');
    const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.95));if(!blob)throw Error('요청 보드 파일을 만들 수 없어요.');return blob;
  }
function open({person,items,isCurrent,saveResult,generate,renderPreview,requestedProvider}){
    if(!person?.image||!items.length||!isCurrent())return;
    items=[...items].sort((a,b)=>order.indexOf(a.group)-order.indexOf(b.group));
    modal('전체 코디 피팅',`
      <div id="fitBoard">
        <div class="boardLead"><strong id="fitBoardMode"></strong><p id="fitBoardNotice"></p></div>
        <ul id="fitBoardItems" aria-label="요청할 품목"></ul>
        <section id="directOutfit" hidden>
          <p class="shopNote" id="directConsent"></p>
          <div class="actions"><button type="button" class="btn" id="directGenerate">OpenAI로 보내고 피팅하기</button><button type="button" class="btn" id="directStop" hidden>대기 중단</button></div>
        </section>
        <p id="fitBoardStatus" role="status" aria-live="polite"></p>
        <section id="localFitting" hidden aria-labelledby="localFittingTitle">
          <h3 id="localFittingTitle">피팅 미리보기</h3><p id="localFittingNote" role="status"></p>
          <div id="localFittingContent"></div>
        </section>
        <details id="fitBoardHandoff">
          <summary>ChatGPT로 전체 착장 만들기</summary>
          <p class="shopNote">인물 사진, 선택한 상품과 요청문을 한 장에 담아요. ChatGPT에서 이 이미지를 직접 첨부하고 ‘이미지에 적힌 대로 피팅해 줘’라고 입력하세요.</p>
          <div class="actions"><button type="button" class="btn" id="fitBoardDownload">요청 이미지 받기</button><a id="fitBoardExternal" class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">ChatGPT 열기</a></div>
          <details><summary>요청문 보기</summary><textarea readonly id="fitBoardPrompt" aria-label="생성 요청문" rows="5"></textarea><button type="button" class="textbtn" id="fitBoardCopy">요청문 복사</button></details>
        </details>
        <details id="fitBoardImport" class="handoff-import">
          <summary>완성된 착용 사진 가져오기</summary>
          <label for="fitBoardFile">촬영하거나 생성한 전신 착용 사진</label>
          <input type="file" id="fitBoardFile" accept="image/*">
          <img id="fitBoardPreview" class="handoff-preview" alt="적용할 착용 사진" hidden>
          <fieldset id="fitBoardCoverage" hidden><legend>사진에서 확인되는 품목</legend></fieldset>
          <button type="button" id="fitBoardSave" class="btn" disabled>이 코디에 적용</button>
        </details>
      </div>`);
    const host=$('fitBoard'),scope=$('fitBoardCoverage'),send=$('fitBoardSave'),download=$('fitBoardDownload'),file=$('fitBoardFile'),preview=$('fitBoardPreview'),status=$('fitBoardStatus'),prompt=$('fitBoardPrompt'),copy=$('fitBoardCopy');
    const consent=$('directConsent'),direct=$('directGenerate'),stop=$('directStop'),handoff=$('fitBoardHandoff'),external=$('fitBoardExternal'),imported=$('fitBoardImport');
    const ctrl=new AbortController(),urls=new Set(),checks=[];
    let completed='',source='board',revision=0,saving=false,board=null,directJob=null,state='checking',handoffStep=0,modeShown='';
    const live=()=>host.isConnected&&dialog.open&&!ctrl.signal.aborted;
    const hasAll=items.every(i=>i.src&&names[i.group])&&new Set(items.map(i=>i.group)).size===items.length;
    let previewing=false;
    function cleanup(){ctrl.abort();directJob?.abort();watch.disconnect();dialog.removeEventListener('close',cleanup);for(const url of urls)URL.revokeObjectURL(url);urls.clear();board=null;completed=''}
    const watch=new MutationObserver(()=>{if(!host.isConnected)cleanup()});watch.observe($('modalBody'),{childList:true});dialog.addEventListener('close',cleanup,{once:true});
    function current(){if(!live())return false;if(isCurrent())return true;status.textContent='인물 또는 옷이 바뀌었어요. 현재 코디에서 다시 열어 주세요.';return false}
    function actions(){
      const ready=(state==='ready'||state==='demo')&&hasAll&&Boolean(generate);
      $('directOutfit').hidden=!ready;
      direct.disabled=Boolean(directJob)||saving||previewing;stop.hidden=!directJob;
      file.disabled=Boolean(directJob)||saving;
      scope.hidden=!completed;
      send.disabled=saving||Boolean(directJob)||!completed||!checks.some(c=>c.box.checked);
      const primary=completed?send:ready?direct:handoffStep===0&&hasAll?download:handoffStep===1?external:null;
      for(const button of [direct,download,external,send])button.classList.toggle('dark',button===primary);
    }
    function display(value){
      if(!live())return;
      state=value.state;
      const heading={checking:'앱 생성 연결 확인 중',ready:'앱에서 전체 착장 만들기',demo:'내 사진으로 전체 착장 만들기'};
      $('fitBoardMode').textContent=hasAll?heading[state]:'상품 사진이 더 필요해요';
      $('fitBoardNotice').textContent=hasAll?value.hint:'사진을 추가한 뒤 요청할 수 있어요. 이미 완성된 착용 사진은 지금 가져올 수 있어요.';
      const providerName=state==='demo'?'Hugging Face':'OpenAI';
      direct.textContent=providerName+'로 보내고 생성';
      consent.textContent='전송할 옷 · '+items.map(i=>i.name).join(', ');
      if(modeShown!==state){
        handoff.open=false;
        if(!hasAll)imported.open=true;
        modeShown=state;
      }
      actions();
    }
    for(const item of items){
      const text=(names[item.group]||'아이템')+' · '+item.name,li=document.createElement('li');li.textContent=text;$('fitBoardItems').append(li);
      const label=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.checked=true;box.onchange=actions;
      label.append(box,document.createTextNode(text));scope.append(label);checks.push({box,item});
    }
    prompt.value=instructions(items);
    if(!hasAll){download.disabled=true;status.textContent='상품 사진을 확인해 주세요 · '+items.filter(i=>!i.src).map(i=>i.name).join(', ')}
    display(getAvailability());checkAvailability().then(display);
    async function apply(){
      if(saving||!completed||!current())return;
      const applied=checks.filter(c=>c.box.checked).map(c=>c.item);if(!applied.length)return;
      saving=true;actions();
      try{
        const ok=await saveResult(completed,applied,source);
        if(!live())return;
        if(ok===false)throw Error();
        const photo=completed;
        closeModal();
        if(requestedProvider&&source!=='board'){
          modal('완성된 착용 사진','<img id="oneClickFitResult" class="try-other-photo" alt="현재 코디로 생성한 전신 착용 사진"><p class="shopNote" id="oneClickFitItems"></p>');
          $('oneClickFitResult').src=photo;$('oneClickFitItems').textContent=applied.map(i=>i.name).join(' · ');
        }else notify('현재 코디에 착용 사진을 적용했어요.');
      }catch{
        if(current()){imported.open=true;status.textContent='사진을 적용하지 못했어요. 이 창에서 다시 적용할 수 있어요.'}
      }finally{saving=false;if(live())actions()}
    }
    async function showPreview(){
      if(previewing||!current())return;
      const panel=$('localFitting'),title=$('localFittingTitle'),note=$('localFittingNote'),content=$('localFittingContent');
      previewing=true;panel.hidden=false;actions();
      note.textContent='이 기기에서 선택한 옷을 맞춰 보는 중이에요.';
      try{
        if(!hasAll)throw Error();
        const canvas=await renderPreview();
        if(!current())return;
        canvas.setAttribute('role','img');canvas.setAttribute('aria-label',person.name+'의 코디 합성 미리보기');
        title.textContent='피팅 미리보기';content.replaceChildren(canvas);
        note.textContent='인물과 옷 사진을 이 기기에서 겹쳐 본 모습이에요. 실제 핏과 차이가 있을 수 있어요.';
      }catch{
        if(!current())return;
        title.textContent='선택한 옷 모아보기';
        note.textContent='현재 사진으로는 착용 모습을 미리보기 어려워요. 정면 전신 사진과 옷의 앞면 사진을 등록해 주세요.';
        const list=document.createElement('ul');
        for(const item of items){
          const li=document.createElement('li');
          if(item.src){const img=new Image();img.alt='';img.referrerPolicy='no-referrer';img.src=item.src;li.append(img);}
          li.append(document.createTextNode(item.name));list.append(li);
        }
        content.replaceChildren(list);
      }finally{
        previewing=false;if(live())actions();
      }
    }
    stop.onclick=()=>{if(directJob){directJob.abort();status.textContent='결과 대기를 중단했어요. 이미 전송한 요청은 계속 처리될 수 있어요.'}};
    direct.onclick=async()=>{
      const provider=state==='demo'?'huggingface':state==='ready'&&window.otsaiSession?.account?'openai':null;
      if(!provider||!hasAll||!generate||directJob||saving||!current())return;
      const job=new AbortController();directJob=job;revision++;completed='';preview.hidden=true;preview.removeAttribute('src');direct.textContent='착용 사진 만드는 중…';actions();
      let limited=false;
      const timer=setInterval(()=>{if(!isCurrent())job.abort()},300);
      const deadline=setTimeout(()=>job.abort('deadline'),8*60*1000);
      const report=message=>{if(live()&&!job.signal.aborted&&isCurrent())status.textContent=message};
      try{
        report('인물과 상품 사진을 준비하는 중…');
        const src=await generate(job.signal,report,provider);
        if(job.signal.aborted||!current())return;
        completed=src;source=provider;file.value='';
        for(const c of checks)c.box.checked=true;
        preview.src=src;preview.hidden=false;report('완성된 사진을 현재 코디에 적용하는 중…');
        await apply();
      }catch(e){
        if(job.signal.reason==='deadline'&&live())status.textContent='피팅 서버의 대기 시간이 길어 결과 받기를 중단했어요. 잠시 뒤 다시 시도해 주세요.';
        else if(!job.signal.aborted){report(e.message||'앱에서 착용 사진을 만들지 못했어요.');limited=provider==='huggingface'&&e.code==='HF_LIMIT';}
        else if(live()&&!isCurrent())status.textContent='인물 또는 코디가 바뀌어 이전 결과 대기를 중단했어요.';
      }finally{clearTimeout(deadline);clearInterval(timer);if(directJob===job){directJob=null;if(live()){direct.textContent=(provider==='huggingface'?'Hugging Face':'OpenAI')+'로 다시 보내고 생성';actions()}}}
      if(limited&&current())await showPreview();
    };
    copy.onclick=async()=>{
      if(!current())return;
      try{await navigator.clipboard.writeText(prompt.value);if(current())status.textContent='요청문을 복사했어요.'}
      catch{if(!current())return;prompt.closest('details').open=true;prompt.focus();prompt.select();status.textContent='선택된 요청문을 기기의 복사 메뉴로 복사해 주세요.'}
    };
    external.onclick=e=>{if(!current()){e.preventDefault();return}handoffStep=2;imported.open=true;status.textContent='ChatGPT에서 만든 전신 사진을 저장한 뒤 여기서 가져오세요.';actions()};
    download.onclick=async()=>{
      if(!current()||download.disabled)return;download.disabled=true;status.textContent='요청 이미지를 준비하고 있어요…';
      try{
        board=board||await make(person,items,ctrl.signal);if(!current())return;
        const url=URL.createObjectURL(board);urls.add(url);const a=document.createElement('a');a.href=url;a.download='outfit-request.jpg';host.append(a);a.click();a.remove();
        setTimeout(()=>{if(urls.delete(url))URL.revokeObjectURL(url)},15000);handoffStep=1;actions();
        status.textContent='요청 이미지를 받았어요. ChatGPT를 열고 이 파일을 첨부해 주세요.';external.focus();
      }catch(e){if(live())status.textContent=e.message||'요청 이미지를 저장하지 못했어요.'}finally{if(live())download.disabled=!hasAll}
    };
    file.onchange=async()=>{
      const rev=++revision,input=file.files?.[0];completed='';source='board';preview.hidden=true;preview.removeAttribute('src');actions();if(!input||!current())return;
      try{
        if(board?.size===input.size){const [a,b]=await Promise.all([board.arrayBuffer(),input.arrayBuffer()]),original=new Uint8Array(a),selected=new Uint8Array(b);if(original.every((v,i)=>v===selected[i]))throw Error('요청 보드를 선택했어요. 완성된 착용 사진을 골라 주세요.')}
        const src=await readPhoto(input,2000);if(rev!==revision||!current())return;completed=src;preview.src=src;preview.hidden=false;imported.open=true;status.textContent='사진에서 실제로 보이는 품목을 확인하고 적용해 주세요.';actions();
      }catch(e){if(rev===revision&&current()){file.value='';status.textContent=e.message?.startsWith('요청 보드')?e.message:'사진을 열 수 없어요. JPG, PNG 또는 WebP 사진을 선택해 주세요.'}}
    };
    send.onclick=apply;
    if(requestedProvider==='local'){
      host.prepend($('localFitting'));
      void showPreview();
    }
    else if(requestedProvider&&requestedProvider===getAvailability().provider&&!direct.disabled)direct.click();
  }
  return {open,getAvailability,checkAvailability,garmentSheet};
})();
