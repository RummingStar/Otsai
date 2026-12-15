// Run against a local preview: FITTING_URL=... node tests/fitting-matrix.cjs
// Optional: FITTING_PERSON (full-body photo), FITTING_CHROME, FITTING_PLAYWRIGHT,
// FITTING_SHEETS (directory), FITTING_ALL_BOTTOMS=1 (exhaustive tops/outerwear/trousers).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.FITTING_PLAYWRIGHT || 'playwright');

function inspectAnkles() {
  const makeCanvas=()=>Object.assign(document.createElement('canvas'),{width:160,height:240});
  const person=makeCanvas(),legs=person.getContext('2d');
  legs.fillRect(36,90,26,138);
  legs.fillRect(100,90,24,138);
  const guide={leftShoulder:[.30,.20],rightShoulder:[.70,.20],leftHip:[.32,.40],
    rightHip:[.68,.40],leftKnee:[.31,.61],rightKnee:[.69,.61],leftAnkle:[.30,.84],rightAnkle:[.70,.84]};
  const alpha=(c,x,y)=>c.getContext('2d').getImageData(x,y,1,1).data[3];
  const shoes={item:{cut:'sneakers'},image:makeCanvas()};
  const shoe=shoes.image.getContext('2d');
  shoe.fillRect(43,197,13,28); // raised tongue
  shoe.fillRect(33,216,30,10); // lower toe
  const body=(pants,covered)=>fitCoverage.body(person,null,guide,null,pants,shoes,covered,null);
  const shoeOnly=body(null,new Set());
  const pants={item:{cut:'wide'},image:makeCanvas()};
  const cloth=pants.image.getContext('2d');
  cloth.fillRect(33,90,31,113);
  cloth.fillRect(96,90,31,100);
  const covered=fitCoverage.joinFootwear(pants,shoes,guide,false);
  const worn=body(pants,covered);
  const manual=fitCoverage.joinFootwear(pants,shoes,guide,true);
  pants.item.cut='shorts';
  return {ankleAboveToe:alpha(shoeOnly,39,207),oldSoleBehindToe:alpha(shoeOnly,39,223),
    oppositeFoot:alpha(worn,112,216),covered:[...covered],manual:[...manual],
    shorts:[...fitCoverage.joinFootwear(pants,shoes,guide,false)]};
}

async function inspectTop({ top, allBottoms }) {
  const profile = prof();
  const items = profile.items;
  const bySlot = n => items.find(item => catalogIndex(item) === n);
  const sheet = document.createElement('canvas');
  sheet.width = 6 * 120;
  const rows = allBottoms ? 6 : 1;
  sheet.height = rows * 150;
  const g = sheet.getContext('2d');
  g.fillStyle = '#eeeae4';
  g.fillRect(0, 0, sheet.width, sheet.height);
  const results = [];
  for (let column = 0; column < 6; column++) {
    for (let row = 0; row < rows; row++) {
      const bottom = allBottoms ? row : (top + column) % 6;
      const slots = [top, 6 + bottom, 17 + (top + column + bottom) % 4];
      if (column) slots.push(11 + column);
      const hat = (2 * top + column + row) % 4;
      if (hat < 3) slots.push(21 + hat);
      const clothes = slots.map(bySlot);
      const [picture] = await fitPhoto.compareShopping(profile, clothes, clothes);
      const { width, height } = picture;
      const rgba = picture.getContext('2d').getImageData(0, 0, width, height).data;
      let left = width, right = -1, first = height, last = -1, count = 0, checksum = 2166136261;
      const widths = new Uint16Array(height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x);
          if (rgba[i + 3] < 85) continue;
          widths[y]++;
          count++;
          left = Math.min(left, x); right = Math.max(right, x);
          first = Math.min(first, y); last = Math.max(last, y);
          checksum = Math.imul(checksum ^ (rgba[i] + rgba[i + 1] * 256 + x), 16777619);
        }
      }
      const blankUpperRows = Array.from(widths.slice(first + Math.ceil((last-first)*.10), first + Math.ceil((last-first)*.48))).filter(n => n === 0).length;
      results.push({slots, count, margins:[left, first, width - right - 1, height - last - 1], blankUpperRows, checksum});
      g.drawImage(picture, column * 120, row * 150, 120, 150);
    }
  }
  return { results, sheet: sheet.toDataURL('image/jpeg', .88) };
}
async function run() {
  const url = new URL(process.env.FITTING_URL);
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw Error('Use a local preview for this test.');
  const browser = await chromium.launch({executablePath:process.env.FITTING_CHROME, args:['--disable-webgl']});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}});
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:/, r => new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort());
    await page.goto(url.href);
    await page.locator('#outfitItems button').first().waitFor();
    assert.deepEqual(await page.evaluate(inspectAnkles),{ankleAboveToe:255,oldSoleBehindToe:0,
      oppositeFoot:255,covered:['left'],manual:['left'],shorts:[]});
    if (process.env.FITTING_PERSON) {
      await page.locator('#peopleOpen').click();
      await page.locator('#addPerson').click();
      await page.locator('#personName').fill('전신 사진 테스트');
      await page.locator('#personFile').setInputFiles(process.env.FITTING_PERSON);
      await page.locator('#savePerson').click();
      await page.waitForFunction(() => activePerson()?.name === '전신 사진 테스트');
    }
    const common = await page.evaluate(async () => {
      const p=prof(), slot=n=>p.items.find(i=>catalogIndex(i)===n);
      const shorts=[slot(0),slot(9),slot(17)];
      const first=(await fitPhoto.compareShopping(p,shorts,shorts))[0].toDataURL();
      await new Promise(ok => requestAnimationFrame(()=>requestAnimationFrame(ok)));
      const again=(await fitPhoto.compareShopping(p,shorts,shorts))[0].toDataURL();
      const look=studioFittings[0], exact=look.indices.map(slot);
      const swapped=exact.map((i,n)=>n?i:{...i,cut:'shirt'});
      const originalMatch=resolvedTryOnPhoto(p,exact);
      const badCut=resolvedTryOnPhoto(p,swapped);
      const edited={...p,fitLayers:{...p.fitLayers,[exact[0].id]:{crop:[0,.2,1,.9]}}};
      const badCrop=resolvedTryOnPhoto(edited,exact);
      let consistent=true;
      if(originalMatch){
        const pair=await fitPhoto.compareShopping(p,exact,shorts);
        const fixed=await fitPhoto.compareShopping(p,exact,exact);
        consistent=pair[0].toDataURL()===fixed[1].toDataURL()&&pair[1].toDataURL()===again;
      }
      const c=document.createElement('canvas');c.width=c.height=72;
      const g=c.getContext('2d');g.fillStyle='#213954';g.fillRect(0,0,72,72);
      let emptyRejected=false;try{await fitPhoto.shoppingTone(c.toDataURL())}catch{emptyRejected=true}
      g.fillStyle='#cd784b';g.fillRect(20,12,32,49);
      const tone=await fitPhoto.shoppingTone(c.toDataURL());
      // Exercise the optional layers with no upper garment, and with no items.
      for(const ids of [[],[0],[6],[12],[17],[21],[17,21]]){
        const clothes=ids.map(slot),[image]=await fitPhoto.compareShopping(p,clothes,clothes);
        const bytes=image.getContext('2d').getImageData(0,0,image.width,image.height).data;
        let count=0;
        for(let i=3;i<bytes.length;i+=4)if(bytes[i]>85)count++;
        if(count<5000)throw Error('Empty or partial silhouette for slots '+ids.join(','));
      }
      return {coldMatches:first===again, exact:!!originalMatch, badCut:!!badCut, badCrop:!!badCrop, consistent, emptyRejected, tone};
    });
    assert.deepEqual(common,{coldMatches:true,exact:!process.env.FITTING_PERSON,badCut:false,badCrop:false,consistent:true,emptyRejected:true,tone:'#cd784b'});
    const checksums = new Set();
    let tested = 0;
    for (let top = 0; top < 6; top++) {
      const { results, sheet } = await page.evaluate(inspectTop, {top, allBottoms:process.env.FITTING_ALL_BOTTOMS === '1'});
      if (process.env.FITTING_SHEETS) {
        fs.mkdirSync(process.env.FITTING_SHEETS,{recursive:true});
        fs.writeFileSync(path.join(process.env.FITTING_SHEETS, 'top-' + top + '.jpg'), Buffer.from(sheet.split(',')[1], 'base64'));
      }
      for (const r of results) {
        const label = JSON.stringify(r);
        assert.ok(r.count > 5000,label);
        assert.ok(r.margins.every(px => px >= 6),label);
        assert.equal(r.blankUpperRows,0,label);
        assert.ok(!checksums.has(r.checksum),label);
        checksums.add(r.checksum); tested++;
      }
      console.log('Checked', tested, 'outfits');
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
run().catch(e => {console.error(e);process.exitCode=1;});

