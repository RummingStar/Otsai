function shopText(raw){
  return String(raw||'').replace(/&(?:amp|quot|apos|nbsp|lt|gt|#39|#x[0-9a-f]{1,6}|#\d{1,7});/gi,v=>{
    if(v[1]!=='#')return ({amp:'&',quot:'"',apos:"'",nbsp:' ',lt:'<',gt:'>'})[v.slice(1,-1).toLowerCase()]||'';
    const n=v[2].toLowerCase()==='x'?parseInt(v.slice(3),16):parseInt(v.slice(2),10);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
  }).replace(/\s+/g,' ').trim();
}
function pageProduct(html){
  const meta=new Map();
  for(const match of html.matchAll(/<meta\b[^>]{1,6500}>/gi)){
    const attrs={};for(const a of match[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[a[1].toLowerCase()]=a[2]??a[3]??a[4];
    const key=(attrs.property||attrs.name||'').toLowerCase();if(key&&!meta.has(key))meta.set(key,attrs.content);
  }
  const nodes=[];
  function scan(v,depth){if(!v||depth>12||nodes.length>=16)return;if(Array.isArray(v))return v.forEach(i=>scan(i,depth+1));
    if(typeof v!=='object')return;if([v['@type']].flat().some(t=>String(t).split(/[\/#]/).pop()==='Product'))nodes.push(v);
    else for(const k of ['@graph','mainEntity','itemListElement','item','hasVariant'])scan(v[k],depth+1);
  }
  for(const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)){try{scan(JSON.parse(m[1]),0)}catch{}}
  const product=nodes[0]||{},toUrl=i=>typeof i==='string'?i:i?.contentUrl||i?.url||'';
  const raw=[...[product.image||[]].flat().map(toUrl),meta.get('og:image:secure_url'),meta.get('og:image'),meta.get('twitter:image')].filter(Boolean);
  return {name:shopText(product.name||meta.get('og:title')||meta.get('twitter:title')||/<title[^>]*>([^<]*)/i.exec(html)?.[1]),images:raw.map(src=>({src}))};
}
