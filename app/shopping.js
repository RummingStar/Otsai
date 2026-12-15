const shopRoom=(()=>{
  let renderVersion=0,lastView=null;
  const photo=item=>item?.fitPhoto&&typeof item.fitPhoto==='string'?item.fitPhoto:item?.photos?.[Number.isInteger(item?.fitPhoto)?item.fitPhoto:0];
  function distance(a,b){
    const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
    return Math.hypot(...rgb(a).map((v,k)=>v-rgb(b)[k]));
  }
  function populate(select,list,selected,empty){
    select.replaceChildren(...(list.length?list.map(i=>new Option(i.name,i.id)):[new Option(empty,'')]));
    select.value=selected?.id||'';select.disabled=list.length<2;
  }
  function storeDraft(fields){
    const p=prof(),restyle=['partnerId','innerId','shirtMode'].some(key=>Object.hasOwn(fields,key));
    p.shoppingMix={...p.shoppingMix,...(restyle?{wardrobeMatch:null}:{}),...fields};refresh();persist();
  }
  function registered(mix){
    if(mix?.savedProducts){
      const byId=new Map(mix.savedProducts.map(p=>[p.id,p])),slots=new Set();
      return (mix.selectedIds||[]).map(id=>byId.get(id)).filter(item=>item&&!slots.has(item.group)&&slots.add(item.group));
    }
    return mix?.products || (mix?.product?[mix.product]:[]);
  }
  function saved(mix){return mix?.savedProducts||registered(mix);}
  function wear(selection,product){
    const at=selection.findIndex(i=>i.group===product.group);
    if(at<0)return [...selection,product];
    return selection.map((old,index)=>index===at?product:old);
  }
  let undoSelection=null;
  function focusResult(){
    const heading=$('shopResultTitle');
    if($('shop').hidden||$('dialog').open)return;
    modalOwner=null;
    if($('shop').dataset.hasProducts==='true'){
      $('shop').querySelector('.compareModes button[data-view="after"]').click();
    }
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start',behavior:'instant'});
  }
  function selectionToken(items){return JSON.stringify(items.map(i=>i.id))}
  function paintUndo(p,cart){
    if(undoSelection&&(undoSelection.profile!==p.id||undoSelection.token!==selectionToken(cart)))undoSelection=null;
    $('shopReplaced').hidden=!undoSelection;
    $('shopReplacedText').textContent=undoSelection?.message||'';
  }
  function saveProducts(products,collection=saved(prof().shoppingMix),allowUndo=true){
    const p=prof(),mix=p.shoppingMix||{};
    const next={...mix,savedProducts:collection,selectedIds:products.map(i=>i.id)};
    delete next.product;
    delete next.products;
    const old=registered(mix),added=products.filter(item=>!old.some(i=>i.id===item.id));
    const replaced=added.flatMap(item=>{
      const previous=old.find(i=>i.group===item.group);
      return previous?[{previous,item}]:[];
    });
    if(selectionToken(old)!==selectionToken(products))undoSelection=null;
    if(allowUndo&&replaced.length&&old.every(i=>collection.some(s=>s.id===i.id))){
      undoSelection={profile:p.id,prior:old.map(i=>i.id),token:selectionToken(products),message:replaced.map(({previous,item})=>previous.name+' 대신 '+item.name).join(' · ')+' 선택'};
    }
    p.shoppingMix=next;
    refresh();persist();
    if(added.length)focusResult();
  }
  function openSaved(){
    const profile=prof(),collection=saved(profile.shoppingMix);
    let selection=registered(profile.shoppingMix),filter='all',managing=false;
    const deleted=new Set();
    modal('상품 보관함','<div class="savedShop"><div class="savedToolbar">'+field('분류','shopSavedGroup',selectEl('shopSavedGroup',{all:'전체',...groups},'all'))+'<button class="textbtn" id="shopManage" aria-pressed="false">보관함 관리</button></div><div id="shopSavedList"></div><p class="shopNote" id="shopSavedStatus" role="status"></p><div class="actions"><button type="button" class="btn" id="shopSavedCancel">취소</button><button type="button" class="btn dark" id="shopSavedApply">피팅에 적용</button></div></div>');
    const list=$('shopSavedList');
    function draw(){
      list.replaceChildren();
      for(const i of collection.filter(i=>filter==='all'||i.group===filter)){
        const on=selection.some(p=>p.id===i.id),b=document.createElement('button'),im=new Image(),words=document.createElement('span'),name=document.createElement('strong'),kind=document.createElement('small'),state=document.createElement('b');
        if(!managing&&deleted.has(i.id))continue;
        b.type='button';b.className='savedProduct';b.dataset.id=i.id;b.setAttribute('aria-pressed',String(managing?deleted.has(i.id):on));im.src=photo(i);im.alt='';
        name.textContent=i.name;kind.textContent=groups[i.group]+' · '+cuts[i.group][i.cut];words.append(name,kind);state.textContent=managing?(deleted.has(i.id)?'삭제 취소':'삭제 선택'):(on?'선택됨':'선택');b.append(im,words,state);
        b.onclick=()=>{if(managing){if(deleted.has(i.id))deleted.delete(i.id);else deleted.add(i.id);}
          else selection=on?selection.filter(p=>p.id!==i.id):wear(selection,i);
          draw();list.querySelector('[data-id="'+CSS.escape(i.id)+'"]')?.focus({preventScroll:true});};
        list.append(b);
      }
      if(!list.childElementCount)list.textContent='이 분류에 보관한 상품이 없습니다.';
      const selected=selection.filter(i=>!deleted.has(i.id));
      $('shopSavedStatus').textContent=deleted.size?'삭제할 상품 '+deleted.size+'개 · 적용하면 보관함과 피팅에서 삭제됩니다.':managing?'보관함에서 삭제할 상품을 선택하세요.':selected.length?'선택한 상품 '+selected.length+'개 · '+selected.map(i=>i.name).join(', '):'피팅할 상품을 선택하세요.';
      $('shopSavedApply').textContent=deleted.size?deleted.size+'개 삭제하고 적용':'피팅에 적용';
    }
    $('shopSavedGroup').onchange=e=>{filter=e.target.value;draw();};
    $('shopSavedCancel').onclick=closeModal;
    $('shopManage').onclick=e=>{managing=!managing;e.currentTarget.setAttribute('aria-pressed',String(managing));e.currentTarget.textContent=managing?'상품 선택으로':'보관함 관리';draw();};
    $('shopSavedApply').onclick=()=>{if(prof().id!==profile.id)return;const all=saved(prof().shoppingMix).filter(i=>!deleted.has(i.id)),ids=new Set(all.map(i=>i.id));closeModal();saveProducts(selection.filter(i=>ids.has(i.id)),all);};
    draw();
  }
  const isShirt=i=>['shirt','overshirt'].includes(i.cut);
  function asWorn(item,layered,mode){
    if(!isShirt(item))return item;
    const open=layered?item.group==='outer':mode==='open';
    return {...item,group:open?'outer':'top',cut:open?'overshirt':'shirt'};
  }
  function listProducts(items){
    const list=$('shopCart');
    list.replaceChildren();
    for(const item of items){
      const row=document.createElement('li'),name=document.createElement('span'),remove=document.createElement('button');
      const img=new Image();img.src=photo(item);img.alt='';
      name.textContent=groups[item.group]+' · '+item.name;
      remove.type='button';remove.className='textbtn';remove.textContent='빼기';
      remove.setAttribute('aria-label',item.name+' 빼기');
      remove.onclick=()=>saveProducts(registered(prof().shoppingMix).filter(i=>i.id!==item.id));
      row.append(img,name,remove);list.append(row);
    }
    list.hidden=!items.length;
  }
  function suggestion(p,product,starter){
    const owned=p.items.filter(i=>photo(i)), context=outfitContext(p);
    const score=i=>scoreGarment(i,context).score;
    context.anchors=[product];
    const ranked=group=>owned.filter(i=>i.group===group).sort((a,b)=>score(b)-score(a));
    const equivalents=ranked(product.group).sort((a,b)=>
      Number(b.cut===product.cut)-Number(a.cut===product.cut)||
      distance(a.color||'#808080',product.color)-distance(b.color||'#808080',product.color));
    const partnerGroup=product.group==='bottom'?'top':'bottom',partners=ranked(partnerGroup);
    const pick=(list,id,index)=>list.find(i=>i.id===id)||(starter&&list.find(i=>catalogIndex(i)===index))||list[0];
    const base=pick(equivalents,p.shoppingMix?.baseId),partner=pick(partners,p.shoppingMix?.partnerId,partnerGroup==='top'?starter?.top:starter?.bottom);
    const inners=product.group==='outer'?ranked('top'):[];
    if(product.cut==='overshirt')inners.sort((a,b)=>Number(!['tee','longtee'].includes(a.cut))-Number(!['tee','longtee'].includes(b.cut))||a.heat-b.heat);
    const inner=pick(inners,p.shoppingMix?.innerId||(starter?null:context.choices.top),4);
    const shared=[];
    for(const group of ['top','bottom','outer','shoes','hat']){
      if(group===product.group)continue;
      if(group==='top'&&product.group==='outer'){if(inner)shared.push(inner);continue;}
      if(group===partnerGroup){if(partner)shared.push(partner);continue;}
      if(group==='outer'&&(product.group==='top'||partnerGroup==='top'||!context.layered))continue;
      if(group==='hat'&&(starter||!context.wearHat))continue;
      const chosen=pick(ranked(group),null,group==='shoes'?19:-1);if(chosen)shared.push(chosen);
    }
    return {base,partner,partners,equivalents,partnerGroup,shared,inner,inners,ranked};
  }
  function clearFrames(){
    for(const id of ['shopLeft','shopRight']){const c=$(id);c.getContext('2d').clearRect(0,0,c.width,c.height);}
  }
  function currentView(p,product,items){
    return [p.id,p.portrait,p.fitGuide,product.id,...items.flatMap(i=>[
      i.id,photo(i),i.group,i.cut,JSON.stringify(p.fitLayers?.[i.id]?.crop),p.fitLayers?.[i.id]?.removeBg])];
  }
  async function paintPhoto(canvas,src,version){
      const image=await fitPhoto.frameShoppingPhoto(src);
      if(version!==renderVersion)return;
      const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
      canvas.style.backgroundColor=image.dataset.backdrop||'';
      ctx.drawImage(image,0,0,canvas.width,canvas.height);canvas.hidden=false;
    }
  async function initialView(profile,person){
    listProducts([]);$('shopReset').hidden=true;
    const pair=$('shop').querySelector('.shopPair'),left=$('shopLeft');
    $('shopBeforeHeading').textContent=person?.demo?'스튜디오 예시 사진':'등록한 원본 사진';
    $('shopBeforeName').textContent=person?.demo?'':person?.name||'';
    $('shopAfterName').textContent='';$('shopChanges').textContent='';
    $('shopRight').hidden=true;$('shopPending').hidden=true;
    $('pendingItems').replaceChildren();$('shopSharedItems').replaceChildren();
    shopFittingPhoto.sync(profile,[],false,true,[]);
    const view=[null,profile.id,profile.activePerson,profile.portrait];
    if(lastView&&lastView.length===view.length&&view.every((value,i)=>value===lastView[i]))return;
    lastView=view;const version=++renderVersion;clearFrames();left.hidden=true;
    pair.setAttribute('aria-busy',String(Boolean(profile.portrait)));
    $('shopStatus').textContent=profile.portrait?'':'이곳에서 피팅에 사용할 전신 사진을 선택할 수 있어요.';
    if(!profile.portrait)return;
    try{
      await paintPhoto(left,preparedSubject(profile.portrait)||profile.portrait,version);
    }catch{
      if(version===renderVersion)$('shopStatus').textContent='원본 사진을 열 수 없어요. 피팅 인물을 다시 선택해 주세요.';
    }finally{if(version===renderVersion)pair.setAttribute('aria-busy','false')}
  }
  async function refresh(){
    if(!state||$('shop').hidden)return;
    const p=prof(),cart=registered(p.shoppingMix),collection=saved(p.shoppingMix);
    const empty=!cart.length,entries=cart,userForResult=activePerson(p);
    let starter=null;
    $('shop').dataset.hasProducts=String(!empty);
    $('shopPerson').textContent=p.portrait&&!userForResult?.demo?'피팅 인물 변경':'내 전신 사진 등록';
    $('shopModelName').textContent=userForResult?.demo?'스튜디오 예시 모델':userForResult?.name||'인물 미선택';
    $('shopLookbook').hidden=!privateGarmentLooks.album(p).length;
    $('shopSaved').textContent='상품 보관함 ('+collection.length+')';
    $('shopSaved').disabled=!collection.length;
    $('shopProductInfo').hidden=empty;$('shopStyling').hidden=empty;
    $('shopEmpty').hidden=!empty;
    $('shopEmpty').textContent=collection.length?'보관해 둔 상품을 다시 선택할 수 있어요.':'';
    $('shopChooseInput').hidden=!empty;
    $('shopChooseInput').textContent=collection.length?'보관함에서 상품 선택':'비교할 상품 추가';
    $('shopNeedPerson').hidden=Boolean(p.portrait);
    $('shopChanges').hidden=empty;
    $('shopResultTitle').textContent=empty?'현재 착장':'쇼핑 피팅 결과';
    paintUndo(p,cart);
    if(empty){await initialView(p,userForResult);return}
    const layered=entries.some(i=>i.group==='top')&&entries.some(i=>i.group==='outer');
    const shirt=entries.some(isShirt);
    const shirtMode=p.shoppingMix?.shirtMode||'open';
    const worn=entries.map(i=>asWorn(i,layered,shirtMode));
    // Adding shoes first must yield the same layers as adding the shirt first.
    const product=['outer','top','bottom','shoes','hat'].map(g=>worn.find(i=>i.group===g)).find(Boolean);
    if(!starter){
      const hint=privateGarmentLooks.matchingSuggestion(p,worn);
      const wantedPartner=p.shoppingMix?.partnerId,partnerGroup=product.group==='bottom'?'top':'bottom';
      const partnerOK=!wantedPartner||hint?.items.some(i=>i.id===wantedPartner&&i.group===partnerGroup);
      const innerOK=product.group!=='outer'||!p.shoppingMix?.innerId||hint?.items.some(i=>i.id===p.shoppingMix.innerId&&i.group==='top');
      const locks=p.s?.styleAnchors||[];
      if(hint&&partnerOK&&innerOK&&locks.every(id=>hint.items.some(i=>i.id===id)))starter=hint;
    }
    const first=worn[0],replaced=new Set(worn.map(i=>i.group));
    const {base,partner,partners,equivalents,partnerGroup,shared,inner,inners,ranked}=suggestion(p,product,starter);
    const before=base?[...shared,base]:[...shared];
    for(const extra of worn.filter(i=>i!==product)){
      if(before.some(i=>i.group===extra.group))continue;
      const owned=ranked(extra.group)[0];if(owned)before.push(owned);
    }
    const matchPlan=wardrobeMatches.plan(p,worn,photo);
    const selection=wardrobeMatches.picked(matchPlan,p.shoppingMix?.wardrobeMatch);
    $('shopMatches').hidden=!cart.length;
    let common=empty?before:before.filter(i=>!replaced.has(i.group));
    if(selection){
      const replacements=before.filter(i=>replaced.has(i.group));
      common=selection.owned;
      before.splice(0,before.length,...common,...replacements);
    }
    const after=empty?before:[...common,...worn];
    if(cart.length)wardrobeMatches.paint(matchPlan,selection,photo,look=>{
      const changes={wardrobeMatch:{products:matchPlan.key,scope:matchPlan.scope,ids:look.ids}};
      const chosenPartner=look.owned.find(i=>i.group===partnerGroup);
      const chosenInner=look.owned.find(i=>i.group==='top');
      if(chosenPartner)changes.partnerId=chosenPartner.id;
      if(product.group==='outer'&&chosenInner)changes.innerId=chosenInner.id;
      storeDraft(changes);
      requestAnimationFrame(()=>shopRoom.focusResult?.());
    },scope=>storeDraft({matchScope:scope,wardrobeMatch:null}));
    $('shopChanges').textContent='쇼핑 상품 · '+worn.map(i=>groups[i.group]+' '+i.name).join(' / ');
    const user=activePerson(p);
    $('shopShirtField').hidden=!shirt||layered;$('shopShirtMode').value=shirtMode;
    $('shopInnerField').hidden=product.group!=='outer';
    populate($('shopInner'),inners,inner,'피팅 사진이 있는 상의 없음');
    $('shopPerson').textContent=user&&!user.demo?'피팅 인물 변경':'내 사진 넣기';
    $('shopModelName').textContent=user?.demo?'스튜디오 예시 모델':user?.name||'인물 미선택';
    $('shopThumb').src=photo(first);$('shopName').textContent=first.name;
    $('shopSource').textContent=entries[0].link?'주소로 가져온 상품':'내가 올린 상품';$('shopKind').textContent=cuts[first.group][first.cut];
    listProducts(cart.slice(1));
    $('shopReset').hidden=false;$('shopReset').setAttribute('aria-label',first.name+' 빼기');
    $('shopUpload').textContent='사진으로 추가';
    $('shopBaseLabel').textContent='비교할 내 '+groups[product.group];
    $('shopPartnerLabel').textContent=(replaced.has(partnerGroup)?'왼쪽에 비교할 내 ':'함께 입을 내 ')+groups[partnerGroup];
    $('shopInnerLabel').textContent=replaced.has('top')?'왼쪽에 비교할 내 상의':'안에 입을 내 상의';
    populate($('shopBase'),equivalents,base,'사진이 있는 '+groups[product.group]+' 없음');
    populate($('shopPartner'),partners,partner,'사진이 있는 '+groups[partnerGroup]+' 없음');
    $('shopBeforeName').textContent=empty?'내 옷장 코디':worn.map(item=>before.find(i=>i.group===item.group)?.name).filter(Boolean).join(' + ')||(shared.length?'함께 입을 내 옷':'사진 속 기본 착장');
    $('shopAfterName').textContent=empty?'선택한 상품 없음':worn.map(i=>i.name).join(' + ');
    $('shopRule').textContent=base?'같은 종류에서 색이 가까운 내 옷을 먼저 골라요. 함께 입을 옷에는 상품 색과 오늘의 조건을 반영해요.':'사진이 있는 '+groups[product.group]+'를 옷장에 등록하면 내 옷과 바꿔 입을 수 있어요.';
    $('shopClosetLink').hidden=Boolean(base&&partner);
    $('shopNext').textContent=replaced.has(partnerGroup)?'비교할 내 '+groups[partnerGroup]+' 바꾸기':partnerGroup==='top'?'다른 상의와 입기':'다른 바지와 입기';
    $('shopNext').disabled=partners.length<2;
    const strip=$('shopSharedItems');
    strip.replaceChildren(...common.map(item=>{
      const chip=document.createElement('span'),im=new Image();im.src=photo(item);im.alt='';
      chip.append(im,document.createTextNode(item.name));return chip;
    }));
    if(!common.length)strip.textContent='두 착장에 공통으로 입은 옷이 없어요.';
    const garmentFirst=p.shoppingMix?.garmentFirst===true;
    const candidate=resolvedTryOnPhoto(p,before);
    const finished=shopFittingPhoto.sync(p,after,garmentFirst,empty,worn);
    const beforePhoto=candidate?.src===finished?null:candidate;
    const view=[empty,garmentFirst,finished,beforePhoto?.src,before.length,...currentView(p,product,[...before,...after])];
    if(lastView&&lastView.length===view.length&&lastView.every((x,n)=>x===view[n]))return;
    lastView=view;const version=++renderVersion;clearFrames();
    const pair=$('shop').querySelector('.shopPair'),status=$('shopStatus');pair.setAttribute('aria-busy',String(Boolean(p.portrait)));
    const left=$('shopLeft'),right=$('shopRight'),pending=$('shopPending'),board=$('pendingItems');
    const leftName=$('shopBeforeName'),rightName=$('shopAfterName');
    left.hidden=true;right.hidden=true;pending.hidden=true;board.replaceChildren();
    const original=p.portrait;
    if(!original){
      showItems();$('shopBeforeHeading').textContent='전신 사진 등록 전';leftName.textContent='';
      status.textContent='전신 사진을 등록하면 선택한 상품으로 피팅할 수 있어요.';
      pair.setAttribute('aria-busy','false');return;
    }
    function showItems(){
      pending.hidden=false;right.hidden=true;
      $('shopAfterHeading').textContent='선택한 쇼핑 코디';
      const cards=after.map(item=>{
        const li=document.createElement('li'),src=photo(item);
        if(src){const img=new Image();img.alt='';img.referrerPolicy='no-referrer';img.src=src;li.append(img)}
        const title=document.createElement('span');title.textContent=item.name;li.append(title);return li;
      });
      board.replaceChildren(...cards);
    }
    $('shopChanges').textContent=worn.map(item=>{
      const previous=beforePhoto&&before.find(i=>i.group===item.group);
      return groups[item.group]+' · '+(previous&&previous.id!==item.id?previous.name+' 대신 ':'')+item.name;
    }).join(' / ');
    $('shopBeforeHeading').textContent=beforePhoto?'내 옷장 착용 사진':'등록한 원본 사진';
    if(!beforePhoto)leftName.textContent=user?.name||'등록한 전신 사진';
    $('shopAfterHeading').textContent=empty?'피팅할 상품 없음':'쇼핑 상품 착용 사진';
    if(empty){rightName.textContent='보관함에서 상품을 선택해 주세요.'}
    if(!empty&&!finished)showItems();
    status.textContent=finished?'착용 사진을 불러오는 중…':'';
    try{
      const results=await Promise.allSettled([paintPhoto(left,beforePhoto?.src||preparedSubject(original)||original,version),
        finished?paintPhoto(right,finished,version):null]);
      if(version!==renderVersion)return;
      const messages=[];
      if(results[0].status==='rejected')messages.push('왼쪽 사진을 열 수 없어요.');
      if(results[1].status==='rejected'){shopFittingPhoto.unreadable(finished);showItems();messages.push('저장된 사진을 열 수 없어요. 이 조합의 착용 사진을 다시 만들어 주세요.')}
      status.textContent=messages.join(' ');
    }finally{if(version===renderVersion)pair.setAttribute('aria-busy','false')}
  }
  function upload(address,focusFile=false){
    const owner=prof().id,existing=registered(prof().shoppingMix);
    const defaultGroup=existing.length?['top','shoes','bottom','outer','hat'].find(g=>!existing.some(i=>i.group===g))||'top':'top';
    modal('쇼핑몰 상품 등록','<form class="shopModal" id="shopForm"><label for="shopUrl">상품 페이지 주소</label><div class="shopLinkRow"><input id="shopUrl" type="text" inputmode="url" autocomplete="off" placeholder="쇼핑몰 상품 주소 붙여넣기"><button type="button" class="btn" id="shopFetch">불러오기</button></div><button type="button" id="shopSample" class="textbtn">예시로 디스이즈네버댓 셔츠 불러오기</button><p class="shopNote" id="shopLinkStatus" role="status"></p><div id="shopLinkPhotos" hidden aria-label="상품 페이지의 피팅 사진"></div>'+
      '<div id="shopRecovery" hidden><a id="shopOriginal" target="_blank" rel="noopener noreferrer">원본 상품 열기</a><label for="shopPhotoUrl">상품 이미지 주소</label><div class="shopLinkRow"><input id="shopPhotoUrl" type="text" inputmode="url" placeholder="상품 사진의 이미지 주소 붙여넣기"><button class="btn" id="shopUseImage" type="button">사진 연결</button></div><p class="shopNote">상품 페이지에서 사진의 이미지 주소를 복사하거나 아래에서 사진 파일을 선택하세요. 원래 상품 링크도 함께 보관돼요.</p></div>'+
      '<label for="shopFile">또는 사진으로 추가</label><input type="file" id="shopFile" accept="image/*" multiple><div id="shopQueueBox" hidden><label for="shopQueue">편집할 상품</label><div class="selectWrap"><select id="shopQueue"></select></div></div>'+
      '<img id="shopPhotoPreview" alt="선택한 상품" hidden><button type="button" class="textbtn" id="shopEditOutline" hidden>옷 영역 조정</button>'+
      '<section id="shopOutline" hidden><strong>사진에서 입을 옷 선택</strong><p id="shopOutlineHint">옷 가장자리를 따라 점을 차례로 찍어 주세요. 키보드는 방향키로 이동하고 Enter로 점을 찍을 수 있어요.</p><canvas tabindex="0" aria-label="옷 가장자리 선택" aria-describedby="shopOutlineHint"></canvas><div class="actions"><button type="button" class="btn small" data-undo>한 점 되돌리기</button><button type="button" class="btn small dark" data-apply>이 영역 사용</button></div><p class="shopNote" role="status"></p></section>'+
      '<label for="shopProductName">상품명</label><input id="shopProductName" maxlength="60" placeholder="예: 블루 옥스퍼드 셔츠">'+
      '<div class="formgrid">'+field('분류','shopGroup',selectEl('shopGroup',groups,defaultGroup))+field('종류','shopCut',selectEl('shopCut',cuts[defaultGroup],Object.keys(cuts[defaultGroup])[0]))+'</div>'+
      '<p class="shopNote" id="shopImageHint"></p><p class="shopNote" id="shopSlotNote" aria-live="polite"></p><p class="status" id="shopUploadStatus" role="status"></p><div class="actions"><button type="button" class="btn" id="shopCancel">취소</button><button type="button" class="btn" id="shopOnly" disabled>보관만 하기</button><button class="btn dark" type="submit" id="shopTry" disabled>보관하고 입기</button></div></form>');
    const form=$('shopForm'),file=$('shopFile'),queue=$('shopQueue'),name=$('shopProductName'),group=$('shopGroup'),cut=$('shopCut'),preview=$('shopPhotoPreview'),status=$('shopUploadStatus');
    let drafts=[],index=0,ticket=0,loading=false,fetching,recoveryLink='';
    const outline=productOutlineEditor($('shopOutline'),(d,src,color)=>{
      if(!form.isConnected||drafts[index]!==d)return;
      Object.assign(d,{src,color,editingOutline:false});details();status.textContent='선택한 옷을 피팅에 사용할 수 있어요.';
    });
    $('shopEditOutline').onclick=()=>{const d=drafts[index];if(d?.src){d.editingOutline=!d.editingOutline;details()}};
    async function preparePhoto(src){
      try{return {src,color:await fitPhoto.shoppingTone(src),rawSrc:src,editingOutline:false}}
      catch{return {src:'',rawSrc:src,color:'',editingOutline:true}}
    }
    $('dialog').addEventListener('close',()=>fetching?.abort(),{once:true});
    const alive=rev=>rev===ticket&&form.isConnected&&$('dialog').open&&prof().id===owner;
    function recovery(url=''){
      recoveryLink=url;$('shopRecovery').hidden=!url;$('shopPhotoUrl').value='';
      if(url)$('shopOriginal').href=url;else $('shopOriginal').removeAttribute('href');
    }
    function addDraft(d){
      const found=drafts.findIndex(old=>old.link===d.link);
      if(found<0){index=drafts.length;drafts.push(d)}else{index=found;drafts[index]=d}
      showQueue();gallery();status.textContent='';
    }
    function gallery(){
      const d=drafts[index],el=$('shopLinkPhotos');el.replaceChildren();el.hidden=!(d?.gallery?.choices.length>1);
      if(el.hidden)return;
      const label=document.createElement('p');label.textContent='피팅에 사용할 사진';el.append(label);
      for(const c of d.gallery.choices){const b=document.createElement('button'),im=new Image();b.type='button';b.setAttribute('aria-label',c.alt||'상품 사진 '+(c.n+1));b.title=c.alt||'';b.setAttribute('aria-pressed',String(d.choice===c));im.alt='';im.src=c.thumb;b.append(im);el.append(b);
        b.onclick=async()=>{const rev=++ticket;fetching?.abort();const controller=fetching=new AbortController();loading=true;details();$('shopLinkStatus').textContent='선택한 사진을 불러오는 중…';
          try{const prepared=await preparePhoto(await d.gallery.full(c,controller.signal));if(!alive(rev))return;outline.hide();Object.assign(d,prepared,{choice:c});$('shopLinkStatus').textContent=prepared.editingOutline?'사진에서 입을 옷을 선택해 주세요.':c.outline?c.alt+' 사진을 선택했어요.':'피팅 사진을 변경했습니다.';}
          catch{if(alive(rev))$('shopLinkStatus').textContent='이 사진을 열 수 없습니다. 다른 사진을 선택하세요.';}
          finally{if(alive(rev)){loading=false;details();gallery();}}};}
    }
    async function fromLink(){
      if(loading)return;
      const input=$('shopUrl'),message=$('shopLinkStatus');let url;try{url=productLink.publicUrl(input.value).href;}catch(e){message.textContent=e.message;input.focus();return;}
      recovery();const rev=++ticket;fetching?.abort();const controller=fetching=new AbortController();loading=true;details();message.textContent='상품 정보를 불러오는 중…';
      try{const result=await productLink.load(url,controller.signal,(n,total)=>{if(alive(rev))message.textContent='피팅용 사진 확인 중 · '+n+' / '+total;});
        const prepared=await preparePhoto(await result.full(result.best));if(!alive(rev))return;
        const draft={...productLink.inferType(result.name+' '+new URL(result.url).pathname,defaultGroup),filename:result.name||'쇼핑 상품',name:(result.name||'').slice(0,60),...prepared,link:result.url,gallery:result,choice:result.best};
        addDraft(draft);
        message.textContent=prepared.editingOutline?'사진을 불러왔어요. 입을 옷의 영역을 선택해 주세요.':result.best.outline?result.best.alt+'를 불러왔어요. 아래에서 피팅할 색상을 선택하세요.':result.choices.length>1?'상품을 불러왔습니다. 아래에서 피팅 사진을 바꿀 수 있습니다.':result.name?'상품 사진과 이름을 불러왔습니다.':'사진을 불러왔어요. 상품명과 분류를 확인하세요.';
      }catch(e){
        if(!alive(rev))return;
        const cached=saved(prof().shoppingMix).find(i=>i.link===url&&photo(i));
        if(cached){
          addDraft({name:cached.name,filename:cached.name,group:cached.group,cut:cached.cut,src:photo(cached),color:cached.color,link:url});
          message.textContent='이전에 보관한 상품 사진을 불러왔어요.';
        }else{
          message.textContent=e.name==='TimeoutError'?'쇼핑몰 응답이 지연되고 있어요. 다시 시도하거나 사진을 연결하세요.':e.message||'상품을 불러오지 못했어요.';
          recovery(url);
        }
      }
      finally{if(alive(rev)){loading=false;details();}}
    }
    $('shopSample').onclick=()=>{$('shopUrl').value='https://thisisneverthat.com/products/oxford-shirt-fw25?variantId=45775882944687';fromLink();};
    $('shopFetch').onclick=fromLink;$('shopUrl').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();fromLink();}};
    $('shopUrl').oninput=()=>{recovery();$('shopLinkStatus').textContent=''};
    $('shopUseImage').onclick=async()=>{
      if(loading||!recoveryLink)return;
      const link=recoveryLink,rev=++ticket,controller=fetching=new AbortController(),fields={name:name.value,group:group.value,cut:cut.value};
      loading=true;details();$('shopLinkStatus').textContent='상품 사진을 확인하는 중…';
      try{
        const result=await productLink.loadImage($('shopPhotoUrl').value,controller.signal);
        const prepared=await preparePhoto(result.src);
        if(!alive(rev))return;
        const info=result.name?{...productLink.inferType(result.name,fields.group),name:result.name}:fields;
        addDraft({filename:result.name||'상품 사진',...info,...prepared,choice:result.choice,link});
        recovery();$('shopLinkStatus').textContent=prepared.editingOutline?'사진을 연결했어요. 아래에서 입을 옷을 선택하세요.':'원본 상품 링크에 사진을 연결했어요. 상품명과 분류를 확인하세요.';
      }catch(e){if(alive(rev))$('shopLinkStatus').textContent=e.message||'이미지 주소를 확인하거나 사진 파일을 선택하세요.';}
      finally{if(alive(rev)){loading=false;details()}}
    };
    $('shopPhotoUrl').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('shopUseImage').click()}};
    function details(){
      const d=drafts[index],g=d?.group||defaultGroup;
      $('shopFetch').disabled=$('shopSample').disabled=$('shopUseImage').disabled=loading;$('shopUrl').readOnly=loading;$('shopFetch').textContent=loading?'확인 중…':'불러오기';
      $('shopSample').hidden=Boolean(drafts.length);
      group.value=g;cut.replaceChildren(...Object.entries(cuts[g]).map(([key,text])=>new Option(text,key)));
      cut.value=d?.cut||Object.keys(cuts[g])[0];name.value=d?.name||'';
      preview.hidden=!d?.src||!!d?.editingOutline;if(d?.src)preview.src=d.src;else preview.removeAttribute('src');
      $('shopEditOutline').hidden=!d?.rawSrc||!d?.src||loading;
      $('shopEditOutline').textContent=d?.editingOutline?'영역 조정 취소':'옷 영역 조정';
      if(d?.editingOutline&&d?.rawSrc&&!loading)outline.show(d);else outline.hide();
      $('shopImageHint').textContent=g==='shoes'?'신발은 밑창 전체가 보이는 사진을 사용하세요. 한 켤레 사진은 두 신발이 떨어져 있을수록 잘 맞습니다.':'흰색 또는 투명한 배경에 상품 전체가 보이는 사진이 좋습니다.';
      const match=existing.find(i=>i.group===g),duplicates=new Set(drafts.map(d=>d.group)).size<drafts.length;
      $('shopSlotNote').textContent=duplicates?'같은 분류의 상품도 모두 보관합니다. 피팅에는 분류별로 마지막 상품이 적용됩니다.':match?'피팅 중인 ‘'+match.name+'’ 상품을 교체합니다. 기존 상품은 보관함에 남습니다.':'';
      $('shopOnly').disabled=$('shopTry').disabled=loading||!drafts.length||drafts.some(d=>!d.src||d.editingOutline);
    }
    function showQueue(){
      queue.replaceChildren(...drafts.map((d,i)=>new Option((i+1)+'. '+(d.name||d.filename),String(i))));
      queue.value=String(index);$('shopQueueBox').hidden=drafts.length<2;
    }
    name.oninput=()=>{if(drafts[index]){drafts[index].name=name.value;showQueue();}};
    group.onchange=()=>{if(drafts[index]){const d=drafts[index];d.group=group.value;d.cut=Object.keys(cuts[d.group])[0];details();}
      else cut.replaceChildren(...Object.entries(cuts[group.value]).map(([key,text])=>new Option(text,key)));};
    cut.onchange=()=>{if(drafts[index])drafts[index].cut=cut.value;};
    queue.onchange=()=>{index=Number(queue.value);details();gallery();};
    $('shopCancel').onclick=closeModal;
    file.onchange=async()=>{
      const rev=++ticket,files=[...file.files],linked=drafts.filter(d=>d.link);fetching?.abort();index=0;loading=Boolean(files.length);$('shopLinkStatus').textContent='';$('shopLinkPhotos').hidden=true;
      const preferredGroup=group.value||defaultGroup,preferredCut=cut.value;
      const hints=[['shoes',/운동화|신발|로퍼|부츠|스니커|러닝화|sneaker|shoe|loafer|boot|trainer/i],['bottom',/바지|팬츠|치마|데님|쇼츠|pant|jean|skirt|shorts/i],['outer',/아우터|재킷|자켓|코트|패딩|점퍼|jacket|coat|parka/i],['hat',/모자|비니|볼캡|버킷햇|beanie|hat|cap/i],['top',/상의|셔츠|니트|후디|티셔츠|shirt|hood|knit|sweater/i]];
      drafts=files.map(f=>{const hinted=hints.find(([,re])=>re.test(f.name))?.[0];
        const g=hinted||preferredGroup;
        const kind=g==='top'&&/셔츠|shirt/i.test(f.name)&&!/티셔츠|t.?shirt/i.test(f.name)?'shirt':g==='shoes'&&/러닝|running/i.test(f.name)?'running':g===preferredGroup&&cuts[g][preferredCut]?preferredCut:Object.keys(cuts[g])[0];
        return {filename:f.name,name:files.length>1?f.name.replace(/\.[^.]+$/,'').slice(0,60):'',group:g,cut:kind,src:'',color:'',...(files.length===1&&recoveryLink?{link:recoveryLink}:{})};
      });
      const pending=drafts;showQueue();details();status.textContent=loading?'사진 준비 중…':'';
      for(const [i,f] of files.entries()){
        try{const prepared=await preparePhoto(await readPhoto(f,1000));
          if(rev!==ticket||!form.isConnected)return;Object.assign(pending[i],prepared);}
        catch{if(rev!==ticket||!form.isConnected)return;pending[i].error=true;}
      }
      if(rev!==ticket||!form.isConnected)return;
      loading=false;const failed=drafts.filter(d=>d.error);
      status.textContent=failed.length?'사진을 열 수 없어요. 파일을 다시 선택해 주세요. '+failed.map(d=>d.filename).join(', '):'';
      if(!failed.length&&files.length===1&&recoveryLink){recovery();$('shopLinkStatus').textContent='원본 상품 링크에 사진을 연결했어요.';}
      drafts.push(...linked.filter(old=>!drafts.some(d=>d.link===old.link)));showQueue();details();gallery();
    };
    function finish(apply){
      if(loading||!drafts.length||drafts.some(d=>!d.src||d.editingOutline)||prof().id!==owner)return;
      const mix=prof().shoppingMix,collection=[...saved(mix)];let selections=registered(mix);
      for(const d of drafts){
        const n=d.name.trim()||cuts[d.group][d.cut];
        let product=collection.find(i=>i.name===n&&i.group===d.group&&i.cut===d.cut&&photo(i)===d.src);
        if(!product){product={id:uid(),name:n,group:d.group,cut:d.cut,color:d.color,heat:1,mood:1,pattern:'plain',oc:[],photos:[d.src],...(d.link?{link:d.link}:{})};collection.push(product);}
        const origin=verifiedImportSource(d);if(origin)product.photoOrigin=origin;
        if(apply)selections=wear(selections,product);
      }
      closeModal();saveProducts(selections,collection);cloud.savedFeedback('상품 '+drafts.length+'개를 보관함에 담았어요.');
    }
    $('shopOnly').onclick=()=>finish(false);form.onsubmit=e=>{e.preventDefault();finish(true);};details();
    if(address){$('shopUrl').value=address;fromLink();}
    else if(focusFile)file.focus({preventScroll:false});

  }
  function bind(){
    $('shopChooseInput').onclick=()=>{
      if(saved(prof().shoppingMix).length){openSaved();return}
      const input=$('quickShopUrl');input.focus({preventScroll:true});input.scrollIntoView({block:'center',behavior:'instant'});
    };
    $('shopNeedPerson').onclick=openPeople;
    $('shopUndoReplace').onclick=()=>{
      const p=prof(),action=undoSelection,all=saved(p.shoppingMix);
      if(!action||action.profile!==p.id||action.token!==selectionToken(registered(p.shoppingMix)))return;
      const byId=new Map(all.map(i=>[i.id,i]));
      const previous=action.prior.map(id=>byId.get(id));
      if(previous.some(i=>!i))return;
      undoSelection=null;saveProducts(previous,all,false);
    };
    const modes=document.querySelector('.compareModes');
    modes.addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;
      document.querySelector('.shopPair').dataset.view=b.dataset.view;
      for(const other of modes.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===b));});
    const quickInput=$('quickShopUrl'),quickStatus=$('quickShopStatus');
    $('quickShopForm').onsubmit=e=>{e.preventDefault();let address;
      try{address=productLink.publicUrl(quickInput.value).href;}catch(error){quickStatus.textContent=error.message;quickInput.focus();return;}
      quickStatus.textContent='';quickInput.value='';upload(address);};
    quickInput.oninput=()=>{quickStatus.textContent='';};
    const entry=new URL(location.href),shared=entry.searchParams.get('product');
    if(shared&&entry.hash==='#shop'){
      setTimeout(()=>{
        if($('shop').hidden||$('dialog').open)return;
        try{
          const address=productLink.publicUrl(shared).href;
          entry.searchParams.delete('product');history.replaceState(history.state,'',entry.href);
          upload(address);
        }catch(error){quickStatus.textContent=error.message}
      },0);
    }
    $('shopLookbook').onclick=()=>{
      const p=prof(),looks=privateGarmentLooks.album(p);if(!looks.length)return;
      modal('내 착용 사진 모음','<div class="wholeLookGallery" id="shopLookPhotos"></div>');
      for(const look of looks){
        const card=document.createElement('figure'),img=new Image(),caption=document.createElement('figcaption');
        img.src=look.src;img.alt=look.title+' 착용 사진';
        const title=document.createElement('strong'),pieces=document.createElement('small'),compare=document.createElement('button');
        title.textContent=look.title;pieces.textContent=look.pieces;compare.type='button';compare.className='btn small';compare.textContent='원본과 비교';
        compare.onclick=()=>{if(isPersonalReference(prof()))tryOnService.compareOriginal(p.portrait,look.src,look.title)};
        caption.append(title,pieces,compare);card.append(img,caption);$('shopLookPhotos').append(card);
      }
    };
    shopFittingPhoto.bind();
    $('shopUpload').onclick=()=>upload('',true);$('shopSaved').onclick=openSaved;$('shopPerson').onclick=openPeople;
    $('shopReset').onclick=()=>saveProducts(registered(prof().shoppingMix).slice(1));
    $('shopBase').onchange=e=>storeDraft({baseId:e.target.value});
    $('shopInner').onchange=e=>storeDraft({innerId:e.target.value});
    $('shopShirtMode').onchange=e=>storeDraft({shirtMode:e.target.value,baseId:''});
    $('shopPartner').onchange=e=>storeDraft({partnerId:e.target.value});
    $('shopNext').onclick=()=>{
      const select=$('shopPartner');if(select.options.length<2)return;
      const next=(select.selectedIndex+1)%select.options.length;storeDraft({partnerId:select.options[next].value});
    };
  }
  return {refresh,bind,focusResult};
})();
