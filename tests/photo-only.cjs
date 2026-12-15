// Run against a local checkout using the same browser settings as fitting-matrix.cjs.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.FITTING_PLAYWRIGHT||'playwright');
const url=new URL(process.env.FITTING_URL);
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw Error('Use a local preview.');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.FITTING_CHROME});
 try{
  const page=await browser.newPage({reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(/^https?:/,route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
  await page.goto(url.href);
  await page.locator('#outfitItems button').first().waitFor();
  for(const width of [1280,390]){
   await page.setViewportSize({width,height:880});
   for(const id of ['navCloset','navShop','navStudio'])await page.locator('#'+id).click();
   assert.equal(await page.locator('#modelView,#fit3dMode,#rotHome,#orbitPhotosOpen').count(),0);
   assert.equal(await page.evaluate(()=>typeof THREE),'undefined');
   await page.locator('#fitPhotoCanvas').waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await page.locator('#peopleOpen').click();
   await page.locator('#addPerson').waitFor();
   await page.locator('#dialog').press('Escape');
  }
  await page.locator('#profileOpen').click();await page.locator('button.editP').first().click();
  assert.equal(await page.locator('#pSkin,#pHair,#pBuild').count(),0);
  await page.locator('#pName').fill('발표 옷장');await page.locator('#pf button[type=submit],#pf button.btn.dark').click();
  await page.waitForFunction(()=>prof().name==='발표 옷장');
  await page.locator('#profileOpen').click();await page.locator('#newProfile').click();
  await page.locator('#pName').fill('두 번째 옷장');await page.locator('#pf button.btn.dark').click();
  await page.waitForFunction(()=>prof().name==='두 번째 옷장');
  assert.deepEqual(errors,[]);
  console.log('Photo-only studio, navigation, people, existing/new wardrobes and mobile layout passed.');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
