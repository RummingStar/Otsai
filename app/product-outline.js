// Keep the downloaded photo in the form so a complex background can be
// corrected without sending a new request or asking for a different photo.
function productOutlineEditor(root,applyPhoto){
  const canvas=root.querySelector('canvas'),undo=root.querySelector('[data-undo]'),apply=root.querySelector('[data-apply]'),message=root.querySelector('[role=status]');
  let image=null,item=null,points=[],pending=false,cursor=null;
  function path(){
    const p=new Path2D();
    points.forEach(([x,y],i)=>i?p.lineTo(x,y):p.moveTo(x,y));
    p.closePath();return p;
  }
  function draw(){
    if(!image)return;
    const g=canvas.getContext('2d'),k=canvas.width/(canvas.getBoundingClientRect().width||canvas.width);
    g.clearRect(0,0,canvas.width,canvas.height);g.drawImage(image,0,0);
    g.lineWidth=2*k;
    if(points.length>1){
      const outline=path();
      if(points.length>=3){g.save();g.fillStyle='rgba(0,0,0,.45)';const outside=new Path2D();outside.rect(0,0,canvas.width,canvas.height);outside.addPath(outline);g.fill(outside,'evenodd');g.restore()}
      g.strokeStyle='#fff';g.stroke(outline);
    }
    for(const [x,y] of points){g.beginPath();g.arc(x,y,4*k,0,Math.PI*2);g.fillStyle='#fff';g.fill();g.lineWidth=k;g.strokeStyle='#302535';g.stroke()}
    if(cursor){g.beginPath();g.arc(cursor[0],cursor[1],7*k,0,Math.PI*2);g.lineWidth=2*k;g.strokeStyle='#7dffcd';g.stroke()}
    undo.disabled=pending||!points.length;apply.disabled=pending||points.length<3;
  }
  function add(x,y){if(!image||pending)return;points.push([x,y]);message.textContent=points.length+'개 지점 선택';draw()}
  canvas.onpointerup=e=>{
    const box=canvas.getBoundingClientRect();cursor=null;
    add((e.clientX-box.left)*canvas.width/box.width,(e.clientY-box.top)*canvas.height/box.height);
  };
  canvas.onkeydown=e=>{
    if(!image||pending)return;
    if(e.key==='Enter'||e.key===' '){e.preventDefault();cursor||=[canvas.width/2,canvas.height/2];add(...cursor);return}
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;
    e.preventDefault();cursor||=[canvas.width/2,canvas.height/2];
    const step=(e.shiftKey?.04:.007)*Math.max(canvas.width,canvas.height);
    cursor=[Math.max(0,Math.min(canvas.width,cursor[0]+step*d[0])),Math.max(0,Math.min(canvas.height,cursor[1]+step*d[1]))];draw();
  };
  undo.onclick=()=>{points.pop();message.textContent=points.length+'개 지점 선택';draw()};
  apply.onclick=async()=>{
    if(!item||!image||points.length<3||pending)return;
    const chosen=item;pending=true;draw();
    try{
      const src=productLink.maskedPhoto(image,path(),canvas.width,canvas.height,.035),color=await fitPhoto.shoppingTone(src);
      if(item===chosen)applyPhoto(chosen,src,color);
    }catch{if(item===chosen)message.textContent='옷 한 벌의 둘레를 따라 지점을 선택해 주세요.';}
    finally{if(item===chosen){pending=false;draw()}}
  };
  function hide(){item=null;image=null;pending=false;points=[];cursor=null;root.hidden=true}
  async function show(d){
    if(item===d)return;
    hide();item=d;root.hidden=false;apply.disabled=undo.disabled=true;
    canvas.width=canvas.height=1;message.textContent='사진 불러오는 중…';
    const im=new Image();im.src=d.rawSrc;
    try{await im.decode()}catch{if(item===d)message.textContent='사진을 열 수 없어요.';return}
    if(item!==d)return;
    image=im;canvas.width=im.naturalWidth;canvas.height=im.naturalHeight;message.textContent='';draw();
  }
  return {hide,show};
}

