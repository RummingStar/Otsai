const wardrobeMatches=(()=>{
  const order=['top','bottom','outer','shoes','hat'];
  const productKey=items=>JSON.stringify(items.map(i=>[i.group,i.id,i.cut]).sort((a,b)=>a[0].localeCompare(b[0])));
  const sameIds=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every((id,n)=>a[n]===id);
function catalog(pools,cart){
    const [tops,bottoms,outers,shoes,hats]=pools;
    const incompatible=entry=>['overshirt','ziphood'].includes(entry.item?.cut);
    const thinLayers=outers.filter(entry=>!incompatible(entry)),shoeCount=BigInt(shoes.length),bottomCount=BigInt(bottoms.length);
    const outerFor=entry=>entry.item?.cut==='hood'?thinLayers:outers;
    const ending=[];let count=0n;
    for(const top of tops){
      count+=BigInt(outerFor(top).length)*bottomCount*shoeCount;ending.push(count);
    }
    const assemble=entries=>{
      const items=entries.flatMap(e=>e.item?[e.item]:[]),owned=items.filter(i=>!cart.has(i.group));
      return {items,owned,ids:owned.map(i=>i.id),score:entries.reduce((sum,e)=>sum+e.score,0)};
    };
    function at(index){
      if(index<0n||index>=count)return null;
      let lo=0,hi=tops.length-1;
      while(lo<hi){const mid=Math.floor((lo+hi)/2);if(ending[mid]>index)hi=mid;else lo=mid+1}
      const top=tops[lo],allowed=outerFor(top),outerCount=BigInt(allowed.length),offset=index-(lo?ending[lo-1]:0n);
      const b=Number(offset/(outerCount*shoeCount)),o=Number(offset/shoeCount%outerCount),s=Number(offset%shoeCount);
      return assemble([top,bottoms[b],allowed[o],shoes[s],hats[0]]);
    }
    function indexOf(ids){
      if(!Array.isArray(ids))return null;
      let pos=0;
      const indices=pools.map((list,n)=>{
        if(cart.has(order[n])||!list[0].item)return 0;
        const id=ids[pos++];return list.findIndex(e=>e.item.id===id);
      });
      if(pos!==ids.length||indices.includes(-1))return null;
      const [t,b,o,s]=indices,eligible=outerFor(tops[t]),offset=eligible===outers?o:eligible.indexOf(outers[o]);
      if(offset<0)return null;
      return (t?ending[t-1]:0n)+(BigInt(b)*BigInt(eligible.length)+BigInt(offset))*shoeCount+BigInt(s);
    }
    const recommended=[];
    function shortlist(n,entries){
      if(n===pools.length){
        if(entries[0].item?.cut==='hood'&&incompatible(entries[2]))return;
        recommended.push(assemble(entries));return;
      }
      const candidates=n===0?tops.filter(top=>outerFor(top).length):n===2?outerFor(entries[0]):pools[n];
      for(const entry of candidates.slice(0,2))shortlist(n+1,[...entries,entry]);
    }
    shortlist(0,[]);recommended.sort((a,b)=>b.score-a.score);
    if(count&&!recommended.length)recommended.push(at(0n));
    return {count,at,indexOf,looks:recommended};
  }

  function plan(profile,products,photo){
    const available=profile.items.filter(i=>photo(i));
    const defaultScope=available.some(i=>wardrobeOrigin(i)==='mine')?'mine':'all';
    const scope=['all','mine'].includes(profile.shoppingMix?.matchScope)?profile.shoppingMix.matchScope:defaultScope;
    const wardrobe=available.filter(i=>scope==='all'||wardrobeOrigin(i)==='mine');
    const cart=new Map(products.map(i=>[i.group,i])),ctx=outfitContext(profile);
    const pins=new Map(anchorItems(profile).map(i=>[i.group,i]));
    const legacy=profile.items.find(i=>i.id===profile.s.pin);
    if(legacy&&!pins.has(legacy.group))pins.set(legacy.group,legacy);
    const related=products.flatMap(product=>{
      const matches=available.filter(i=>wardrobeOrigin(i)==='mine'&&i.group===product.group&&i.cut===product.cut&&styleEngine.colorOf(i)===styleEngine.colorOf(product));
      return matches.length?[{product,item:matches[0]}]:[];
    });
    const result={scope,products,key:productKey(products),related,looks:[],count:0n,reason:''};
    const stop=reason=>{result.reason=reason;return result};
    if(cart.size!==products.length)return stop('같은 분류의 쇼핑 상품은 한 가지씩 선택해 주세요.');
    const excluded=products.find(i=>styleEngine.forbidden(i,ctx.brief));
    if(excluded)return stop('오늘 스타일에서 제외한 상품 ‘'+excluded.name+'’을 선택했어요. 상품이나 스타일을 바꿔 주세요.');
    for(const [group,pin] of pins){
      if(cart.has(group)&&cart.get(group).id!==pin.id)return stop('꼭 입을 옷 ‘'+pin.name+'’과 쇼핑 상품이 같은 분류예요. 둘 중 하나를 바꾸면 조합을 볼 수 있어요.');
      if(styleEngine.forbidden(pin,ctx.brief))return stop('꼭 입을 옷 ‘'+pin.name+'’이 오늘 스타일의 제외 조건에 들어 있어요.');
      if(!cart.has(group)&&!wardrobe.some(i=>i.id===pin.id))return stop('꼭 입을 옷 ‘'+pin.name+'’의 사진과 옷 범위를 확인해 주세요.');
    }
    ctx.anchors=[...products,...[...pins.values()].filter(i=>!cart.has(i.group))];
    const wants=group=>ctx.brief.pieces.some(p=>p.group===group&&!p.negative);
    const outerAvailable=Boolean(cart.has('outer')||pins.has('outer')||wardrobe.some(i=>ctx.eligibleOuter(i)));
    ctx.layered=outerAvailable;
    ctx.want.top=outerAvailable&&ctx.t>=14?0:ctx.t<10?2:ctx.t<19?1:0;
    const choices=[];
    for(const group of order){
      const fixed=cart.get(group)||pins.get(group);
      if(fixed){choices.push([{item:fixed,score:0}]);continue;}
      const optional=group==='outer'||group==='hat';
      const wantHat=ctx.wearHat&&(wants('hat')||ctx.t<9);
      if(group==='hat'&&!wantHat){choices.push([{item:null,score:0}]);continue;}
      const ranked=wardrobe.filter(i=>i.group===group&&!styleEngine.forbidden(i,ctx.brief)&&(group!=='outer'||ctx.eligibleOuter(i)))
        .map(i=>scoreGarment(i,ctx)).sort((a,b)=>b.score-a.score);
      // A duplicated wardrobe entry or a second photo of the same item is one candidate.
      const photos=new Set(),ids=new Set(),unique=[];
      for(const entry of ranked){
        const src=photo(entry.item);
        if(ids.has(entry.item.id)||photos.has(src))continue;
        ids.add(entry.item.id);photos.add(src);unique.push(entry);
        if(group==='hat')break;
      }
      if(!unique.length){
        if(!optional||group==='outer'&&(ctx.t<8||wants('outer')))return stop((scope==='mine'?'내가 등록한 옷':'현재 옷장')+'에서 조건에 맞는 '+groups[group]+' 사진이 필요해요.');
        choices.push([{item:null,score:0}]);continue;
      }
      choices.push(unique);
    }
    if(!choices.some((pool,n)=>order[n]!=='hat'&&!cart.has(order[n])&&pool.some(e=>e.item)))return stop('쇼핑 상품만으로 코디가 완성돼요. 상품 하나를 빼면 함께 입을 옷을 찾아드려요.');
    Object.assign(result,catalog(choices,cart));
    if(!result.count)result.reason='현재 선택으로 함께 입을 수 있는 조합이 없어요. 상품이나 꼭 입을 옷을 바꿔 보세요.';
    return result;
  }
function picked(result,selection){
    if(!selection||result.key!==selection.products||result.scope!==selection.scope||!result.count)return null;
    const i=result.indexOf(selection.ids);if(i===null)return null;
    return result.at(i);
  }
  const pageSize=2n;
  let shown=2,viewKey='',mode='recommend',pageStart=0n,last=[],apply,changeScope,currentResult,currentSelection,currentPhoto;
  const make=(tag,cls,content)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(content)el.textContent=content;return el};
  function paint(result,selected,photo,onUse,onScope){
    const root=$('shopMatches');
    apply=onUse;changeScope=onScope;currentResult=result;currentSelection=selected;currentPhoto=photo;
    const key=JSON.stringify([result.key,result.scope,result.looks.map(look=>look.ids),String(result.count)]);
    if(key!==viewKey){
      viewKey=key;shown=2;mode='recommend';pageStart=0n;
      if(selected&&!result.looks.some(l=>sameIds(l.ids,selected.ids))){
        mode='all';const selectedIndex=result.indexOf(selected.ids);
        if(selectedIndex!==null)pageStart=selectedIndex/pageSize*pageSize;
      }
    }
    if(!result.count||result.count<=BigInt(result.looks.length))mode='recommend';
    const all=mode==='all',rows=[];
    if(all){
      for(let i=pageStart;i<result.count&&i<pageStart+pageSize;i++)rows.push({look:result.at(i),index:i});
    }else result.looks.slice(0,shown).forEach((look,i)=>rows.push({look,index:BigInt(i)}));
    const stamp=[root,mode,String(pageStart),shown,key,result.reason,...(selected?.ids||[]),...result.related.flatMap(x=>[x.product.name,x.item.name]),
      ...rows.flatMap(({look})=>look.items.flatMap(i=>[i.id,i.name,photo(i),i.group,wardrobeOrigin(i)]))];
    if(last.length===stamp.length&&last.every((v,i)=>v===stamp[i]))return;
    last=stamp;
    const list=$('shopMatchList'),more=$('shopMatchMore'),status=$('shopMatchStatus'),notes=$('shopMatchRelated');
    const toolbar=$('shopMatchBrowse'),switchMode=$('shopMatchSwitch'),pager=$('shopMatchPager'),jump=$('shopMatchJump');
    root.dataset.scope=result.scope;
    const activeId=document.activeElement?.closest('#shopMatches button')?.id;
    for(const button of root.querySelectorAll('[data-match-scope]')){
      button.setAttribute('aria-pressed',String(result.scope===button.dataset.matchScope));
      button.onclick=()=>changeScope(button.dataset.matchScope);
    }
    const number=v=>v.toLocaleString('ko-KR');
    status.textContent=result.count?(result.scope==='mine'?'내가 등록한 옷':'체험 옷 포함')+' · 가능한 조합 '+number(result.count)+'개 · 추천 '+result.looks.length+'개':result.reason;
    notes.replaceChildren(...result.related.map(x=>make('p','','‘'+x.product.name+'’과 종류와 색이 비슷한 내 옷 · '+x.item.name)));
    const sourceById=new Set(result.products.map(i=>i.id));
    const cards=rows.map(({look,index},position)=>{
      const card=make('article','matchCard'),head=make('div','matchCardHead'),label=(all?'전체 조합 ':'추천 조합 ')+number(index+1n);
      const title=make('h3','',label),use=make('button','btn small matchApply'),isCurrent=sameIds(selected?.ids,look.ids);
      use.type='button';use.id='shopMatchUse'+position;use.textContent=isCurrent?'선택됨':'이 조합 입기';use.setAttribute('aria-label',label+' '+use.textContent);
      use.setAttribute('aria-pressed',String(isCurrent));use.onclick=()=>apply(look);head.append(title,use);card.append(head);
      const pieces=make('ul','matchPieces');
      for(const item of look.items){
        const li=make('li'),img=new Image(),body=make('span'),source=sourceById.has(item.id)?'쇼핑 상품':wardrobeOrigin(item)==='mine'?'내 옷':'체험 옷';
        img.loading='lazy';img.alt='';img.src=photo(item);body.append(make('small','',groups[item.group]+' · '+source),make('span','',item.name));li.append(img,body);pieces.append(li);
      }
      card.append(pieces);return card;
    });
    list.replaceChildren(...cards);more.hidden=all||shown>=result.looks.length;
    more.textContent='추천 조합 더 보기 ('+Math.min(shown,result.looks.length)+'/'+result.looks.length+')';
    const repaint=()=>paint(currentResult,currentSelection,currentPhoto,apply,changeScope);
    more.onclick=()=>{const next=shown;shown+=2;repaint();$('shopMatchUse'+next)?.focus()};
    toolbar.hidden=result.count<=BigInt(result.looks.length);
    switchMode.textContent=all?'추천 조합 보기':'전체 '+number(result.count)+'개 둘러보기';
    switchMode.onclick=()=>{mode=all?'recommend':'all';pageStart=0n;repaint();$('shopMatchUse0')?.focus()};
    pager.hidden=!all;
    if(all){
      const prev=$('shopMatchPrev'),next=$('shopMatchNext'),input=$('shopMatchNumber');
      prev.disabled=pageStart===0n;next.disabled=pageStart+pageSize>=result.count;
      const end=pageStart+pageSize>result.count?result.count:pageStart+pageSize;
      $('shopMatchRange').textContent=number(pageStart+1n)+'–'+number(end)+' / '+number(result.count);
      const go=(idx,position=0)=>{pageStart=idx;repaint();$('shopMatchUse'+position)?.focus()};
      prev.onclick=()=>go(pageStart-pageSize);next.onclick=()=>go(pageStart+pageSize);
      jump.hidden=result.count<=6n;
      jump.onsubmit=e=>{
        e.preventDefault();const raw=input.value.trim().replaceAll(',','');
        if(!/^\d{1,30}$/.test(raw)||BigInt(raw)<1n||BigInt(raw)>result.count){
          input.setCustomValidity('1에서 '+number(result.count)+' 사이의 번호를 입력해 주세요.');input.reportValidity();return;
        }
        const i=BigInt(raw)-1n;input.value='';go(i/pageSize*pageSize,Number(i%pageSize));
      };
      input.oninput=()=>input.setCustomValidity('');
    }
    if(activeId)$(activeId)?.focus({preventScroll:true});
  }
  return {plan,picked,paint};
})();
