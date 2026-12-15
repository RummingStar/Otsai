let weatherSeq=0,weatherBusy=false,weatherRequest=null,localReport=null;
const weatherCities=new Map(Object.entries({
  서울:[37.57,126.98],인천:[37.46,126.71],수원:[37.26,127.03],춘천:[37.88,127.73],강릉:[37.75,128.88],
  천안:[36.82,127.15],아산:[36.79,127.00],청주:[36.64,127.49],대전:[36.35,127.38],세종:[36.48,127.29],
  구미:[36.12,128.34],대구:[35.87,128.60],포항:[36.02,129.34],전주:[35.82,127.15],광주:[35.16,126.85],
  울산:[35.54,129.31],부산:[35.18,129.08],창원:[35.23,128.68],제주:[33.50,126.53],서귀포:[33.25,126.56]
}));
function invalidateWeather(){
  weatherSeq++;weatherBusy=false;weatherRequest?.abort();weatherRequest=null;
  $('locate').disabled=false;$('weatherStatus').textContent='';$('weatherCityFallback').hidden=true;
}
function weatherPresentation(s,profileId){
  const current=localReport?.profile===profileId&&localReport.epoch===s.weatherEpoch&&Date.now()-s.weatherEpoch<60*60000;
  const city=s.source==='city'&&weatherCities.has(s.weatherCity);
  const source=city?s.weatherCity+(Date.now()-s.weatherEpoch>60*60000?' 최근 조회':''):s.source==='auto'?(current?'내 위치':'최근 조회'):s.source==='manual'?'직접 설정':'예시 날씨';
  const observed=(s.source==='auto'||city)&&s.asof?String(s.asof).replace('T',' ').slice(5,16)+(s.weatherUTC?' UTC':' 현지 시각'):'';
  return {source,observed};
}
function weatherRender(){
  const s=settings(),{source,observed}=weatherPresentation(s,prof().id);
  $('weatherCompact').textContent=source+' · '+s.temp+'° · '+s.sky;
  $('tempDisplay').textContent=s.temp+'°';$('skyDisplay').textContent=s.sky+' · '+s.season;
  $('humDisplay').textContent='습도 '+s.humid+'%';
  $('weatherSource').textContent=[source,observed].filter(Boolean).join(' · ');
  const result=$('lookWeather');
  if(result)result.textContent=[source,s.temp+'°C',s.sky,observed].filter(Boolean).join(' · ');
}
function seasonAt(date,lat){
  const m=Number(date.slice(5,7));
  const ix=m>=3&&m<=5?0:m>=6&&m<=8?1:m>=9&&m<=11?2:3;
  return seasons[(ix+(lat<0?2:0))%4];
}
function weatherReading(data,lat){
  const c=data?.current,offset=data?.utc_offset_seconds;
  if(!c||![c.time,c.temperature_2m,c.relative_humidity_2m,c.weather_code,offset].every(Number.isFinite)||
     c.relative_humidity_2m<0||c.relative_humidity_2m>100||Math.abs(offset)>14*3600)throw Error('weather');
  const epoch=c.time*1000,age=Date.now()-epoch;
  if(age< -10*60000||age>60*60000)throw Error('stale');
  const code=c.weather_code;
  const sky=[0,1].includes(code)?'맑음':[2,3,45,48].includes(code)?'흐림':
    [71,73,75,77,85,86].includes(code)?'눈':[51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99].includes(code)?'비':'';
  if(!sky)throw Error('weather');
  const asof=new Date(epoch+offset*1000).toISOString().slice(0,16);
  return {temp:Math.round(c.temperature_2m*10)/10,humid:Math.round(c.relative_humidity_2m),sky,season:seasonAt(asof,lat),asof,weatherEpoch:epoch,weatherUTC:data.provider==='met.no'};
}
function applyWeather(reading,city){
  const s=settings();
  if(['temp','humid','sky','season'].some(k=>reading[k]!==s[k]))s.variant=0;
  const mode=city?'city':'auto';
  Object.assign(s,reading,{mode,source:mode,weatherCity:city||''});
  localReport=city?null:{profile:prof().id,epoch:reading.weatherEpoch};
  $('weatherCityFallback').hidden=true;render();persist();
}
function cityWeatherDialog(){
  invalidateWeather();const profileId=prof().id,seq=weatherSeq;
  modal('지역으로 날씨 조회','<form id="cityForecast"><label for="weatherCityName">날씨를 확인할 지역</label><select id="weatherCityName" required></select><div class="actions"><button class="btn" type="submit">날씨 조회</button></div><p id="cityReading" class="status" role="status"></p><button id="useCityReading" class="btn dark" type="button" hidden>이 날씨로 추천받기</button></form>');
  const select=$('weatherCityName'),apply=$('useCityReading'),message=$('cityReading');
  select.replaceChildren(new Option('지역 선택',''),...[...weatherCities.keys()].map(city=>new Option(city,city)));
  select.value=weatherCities.has(settings().weatherCity)?settings().weatherCity:'';
  let version=0,controller,reading;
  const reset=()=>{version++;controller?.abort();reading=null;apply.hidden=true;message.textContent='';};
  select.onchange=reset;dialog.addEventListener('close',reset,{once:true});
  $('cityForecast').onsubmit=async e=>{
    e.preventDefault();reset();const city=select.value,coords=weatherCities.get(city);if(!coords)return;
    const v=version;controller=new AbortController();message.textContent=city+' 날씨를 조회하고 있어요…';
    try{
      const data=await fetchPositionWeather(...coords,controller.signal);
      if(v!==version||seq!==weatherSeq||prof().id!==profileId)return;
      reading=data;message.textContent=city+' · '+data.temp+'° · '+data.sky+' · 습도 '+data.humid+'% · '+data.asof.slice(11)+(data.weatherUTC?' UTC':' 현지 시각');
      apply.hidden=false;
    }catch{if(v===version)message.textContent='최신 날씨를 받지 못했어요. 잠시 후 다시 조회해 주세요.';}
  };
  apply.onclick=()=>{if(reading&&seq===weatherSeq&&prof().id===profileId){applyWeather(reading,select.value);closeModal();$('weatherStatus').textContent=select.value+' 날씨를 추천에 반영했어요.';}};
}
async function fetchPositionWeather(latitude,longitude,signal){
  const query=new URLSearchParams({latitude:latitude.toFixed(2),longitude:longitude.toFixed(2)});
  const service=new URL('https://api.open-meteo.com/v1/forecast');
  service.search=new URLSearchParams([...query,['current','temperature_2m,relative_humidity_2m,weather_code'],['timezone','auto'],['timeformat','unixtime']]);
  for(const url of [service,'/api/weather?'+query]){
    if(signal.aborted)throw Error('cancelled');
    const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,8000);
    signal.addEventListener('abort',abort,{once:true});
    try{
      const res=await fetch(url,{signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'});
      if(res.ok)return weatherReading(await res.json(),latitude);
    }catch(error){if(signal.aborted)throw error}
    finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
  }
  throw Error('weather');
}
function readPosition(manual){
  return new Promise((ok,no)=>{
    const timer=setTimeout(()=>no({code:3}),13000);
    const finish=fn=>value=>{clearTimeout(timer);fn(value)};
    navigator.geolocation.getCurrentPosition(finish(ok),finish(no),{enableHighAccuracy:false,timeout:11000,maximumAge:manual?0:120000});
  });
}
async function autoWeather(manual=false){
  if(weatherBusy&&!manual)return;
  if(weatherBusy)invalidateWeather();
  const seq=++weatherSeq,profileId=prof().id;weatherBusy=true;
  weatherRequest=new AbortController();const signal=weatherRequest.signal;
  $('locate').disabled=true;$('weatherStatus').textContent='기기의 현재 위치를 확인하고 있어요…';
  try{
    if(!navigator.geolocation||!window.isSecureContext)throw Error('location');
    const {coords}=await readPosition(manual);
    if(seq!==weatherSeq)return;
    if(!Number.isFinite(coords.latitude)||!Number.isFinite(coords.longitude))throw Error('location');
    $('weatherStatus').textContent='이 위치의 기온과 습도를 조회하고 있어요…';
    const reading=await fetchPositionWeather(coords.latitude,coords.longitude,signal);
    if(seq!==weatherSeq||prof().id!==profileId)return;
    applyWeather(reading);$('weatherStatus').textContent=manual?'현재 위치의 날씨를 코디에 반영했어요.':'';
  }catch(e){
    if(seq!==weatherSeq)return;
    localReport=null;weatherRender();$('weatherCityFallback').hidden=false;
    $('weatherStatus').textContent=e.code===1?'사이트의 위치 권한을 허용하거나 아래에서 지역을 골라 주세요.':
      e.code===2||e.code===3||e.message==='location'?'기기에서 위치를 찾지 못했어요. 위치 서비스를 켜고 다시 누르거나 날씨를 직접 설정해 주세요.':
      '현재 위치의 최신 날씨를 받지 못했어요. 표시된 날씨를 유지해요. 잠시 후 다시 눌러 주세요.';
  }finally{if(seq===weatherSeq){weatherBusy=false;weatherRequest=null;$('locate').disabled=false}}
}
async function refreshGrantedWeather(){
  if(!state||document.hidden||dialog.open||weatherBusy)return;
  const seq=weatherSeq,id=prof().id;
  if(settings().mode==='city'){
    const city=settings().weatherCity,coords=weatherCities.get(city);
    if(!coords||Date.now()-settings().weatherEpoch<15*60000)return;
    weatherBusy=true;weatherRequest=new AbortController();
    try{
      const reading=await fetchPositionWeather(...coords,weatherRequest.signal);
      if(seq===weatherSeq&&prof().id===id&&settings().weatherCity===city)applyWeather(reading,city);
    }catch{if(seq===weatherSeq)weatherRender();}
    finally{if(seq===weatherSeq){weatherBusy=false;weatherRequest=null;}}
    return;
  }
  if(settings().mode!=='auto')return;
  try{
    const permission=await navigator.permissions?.query({name:'geolocation'});
    if(permission?.state==='granted'&&seq===weatherSeq&&prof().id===id&&!weatherBusy&&settings().mode==='auto')await autoWeather();
  }catch{}
}
