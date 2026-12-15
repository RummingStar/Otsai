import { readFile, mkdir, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
const root=new URL("../",import.meta.url);
const file=p=>new URL(p,root);
const read=p=>readFile(file(p),"utf8");
const [room,cloud,server,digest,preset]=await Promise.all([read("app/room.html"),read("app/cloud.js"),read("worker/api.mjs"),"disabled",Buffer.alloc(0)]);
if(!room.includes("/* WARDROBE_SYNC */"))throw Error("Invalid room inputs");
const [shopPage,shopStyle,shopLogic,shopExample,weather]=await Promise.all([
  read("app/shopping.html"),read("app/shopping.css"),read("app/shopping.js"),readFile(file("app/shop-jacket.webp")),read("app/weather.js")
]);
const wardrobeMatchScript=await read('app/shop-wardrobe-matches.js');
const shopScript=wardrobeMatchScript+'\n'+(await read("app/fit-request-board.js"))+'\n'+(await read("app/shop-fitting-photo.js"))+'\n'+(await read("app/product-outline.js"))+'\n'+shopLogic.replace("__SHOP_EXAMPLE__",()=>"data:image/webp;base64,"+shopExample.toString("base64"));
const metadata=await read("shared/product-meta.js"),linkImport=await read("app/product-link.js");
const displayFont=await readFile(file("app/otsai-display.woff"));
const fontLicense=await read("app/font-license.txt");
const editorialCss="/* "+fontLicense+" */\n"+(await read("app/studio.css")).replace("__DISPLAY_FONT__",()=>displayFont.toString("base64"));
const hero=await readFile(file("app/denim-campus.webp"));
const deviceStylist=await read("app/style-ai.js");
const publicHtml=room.replace("/* DEVICE_STYLIST */",()=>deviceStylist).replace("/* WARDROBE_SYNC */",()=>cloud)
  .replace("/* LIVE_WEATHER */",()=>weather)
  .replace("<!-- SHOP_ROOM -->",()=>shopPage)
  .replace("/* SHOP_STYLE */",()=>shopStyle)
  .replace("/* STUDIO_DESIGN */",()=>editorialCss)
  .replace("/* SHOP_LOGIC */",()=>metadata+'\n'+linkImport+'\n'+shopScript);
const compressed=gzipSync(publicHtml,{level:9});
const looks=Buffer.alloc(0);
const worker='const OWNER_LOOKS="'+looks.toString("base64")+'";\nconst HERO_WEBP="'+hero.toString("base64")+'";\nconst ROOM_HTML="'+compressed.toString("base64")+'";\nconst OWNER_PRESET="'+preset.toString("base64")+'";\nconst OWNER_DIGEST="'+digest.trim()+'";\n'+metadata+'\n'+await read("worker/shop-import.mjs")+'\n'+await read("worker/outfit-photo.mjs")+'\n'+server;
await mkdir(file("dist/server/"),{recursive:true});
await writeFile(file("dist/server/index.js"),worker);
console.log("Worker ready; compressed bundle",gzipSync(worker).length,"bytes");