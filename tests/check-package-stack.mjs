import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden,readGarden}=require('../game/garden.cjs');
const {sizes,deskFits}=require('../game/scene-layout.cjs');
const toModel=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家').garden;
const initial=toModel(toModel(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
initial.day=7;
initial.pots.push({id:'large-pot',kind:'harvest',plant:null});
initial.desk=[{potId:'pot-1',x:129},{potId:'large-pot',x:217}];
initial.deliveries.push(
  {id:'box-bottom',kind:'clay',eta:7,opened:false},
  {id:'box-middle',kind:'painted',eta:7,opened:false},
  {id:'box-top',kind:'clay',eta:7,opened:false},
);
initial.nursery.push({ id:'seed-1',since:7,cutDay:7,roots:100,nodes:3,stress:0,
  shape:[{id:0,parent:null,x:0,y:0},{id:1,parent:0,x:7,y:1,leaf:.8,direction:-1.9,bornDay:4},
    {id:2,parent:1,x:15,y:2,leaf:.7,direction:-.6,bornDay:5},
    {id:3,parent:2,x:23,y:2,leaf:.8,direction:-1.4,bornDay:6}],
});
assert(sizes.harvest[0]>=sizes.clay[0]*2);
assert(sizes.harvest[1]>sizes.clay[1]*1.8);
const oldDesk=structuredClone(initial);
oldDesk.desk=[{potId:'pot-1',x:147},{potId:'large-pot',x:198}];
const repaired=readGarden(oldDesk);
assert(deskFits(repaired.desk.map(item=>repaired.pots.find(pot=>pot.id===item.potId))));
assert.deepEqual(repaired.desk.map(item=>item.potId),oldDesk.desk.map(item=>item.potId));

const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/package-stack-'));
const save=path.join(scratch,'garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43891',SWEET_POTATO_TRIAL_SAVE:save};
const origin='http://127.0.0.1:43891';
fs.writeFileSync(save,JSON.stringify(initial),'utf8');
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:865}});
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const read=()=>fetch(origin+'/api/garden').then(response=>response.json());
  const scene=page.locator('#scene');
  const button=name=>page.getByRole('button',{name,exact:true});
  const select=page.locator('#pot-picker');
  const position=async (x,y)=>{
    const bounds=await scene.boundingBox();
    return {x:bounds.x+x*bounds.width/384,y:bounds.y+y*bounds.height/206};
  };
  const click=async (x,y)=>{
    const point=await position(x,y);
    await page.mouse.click(point.x,point.y);
  };
  const stack=async (boxOpen=false)=>page.evaluate(async ({garden,boxOpen})=>{
    const {stackLayout}=await import('/pixel.js');
    return stackLayout(garden,boxOpen);
  },{garden:await read(),boxOpen});
  const foam=()=>scene.evaluate(canvas=>Array.from(canvas.getContext('2d').getImageData(674,348,9,8).data));
  await page.goto(origin);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-summary').click();
  await select.selectOption('');
  const before=await stack();
  assert.equal(before.length,3);
  assert.equal(new Set(before.map(box=>box.x)).size,1);
  assert(before[0].y>before[1].y && before[1].y>before[2].y);
  await scene.screenshot({path:path.join(scratch,'stack.png')});
  const normalFoam=await foam();

  await click(before[0].x,before[0].y-13);
  await page.locator('[data-parcel-id="box-bottom"]').getByText('取出花盆').waitFor();
  assert.notDeepEqual(await foam(),normalFoam);
  assert.equal((await read()).deliveries.find(box=>box.id==='box-bottom').opened,false);
  await scene.screenshot({path:path.join(scratch,'parcel-focus.png')});
  await button('取出花盆').click();
  await page.waitForFunction(()=>!document.querySelector('[data-parcel-id="box-bottom"]'));
  await wait(780);
  const after=await stack();
  assert.deepEqual(after.map(box=>box.id),['box-middle','box-top']);
  assert(after[0].y>before[1].y && after[1].y>before[2].y);
  assert.equal(after[0].y,before[0].y);
  await click(after[0].x,after[0].y-13);
  assert.equal(await button('取出花盆').getAttribute('data-parcel-id'),'box-middle');
  await click(338,174);
  assert(await page.locator('#produce').isVisible());
  assert.equal(await button('取出花盆').count(),0);
  assert.equal(new Set((await stack(true)).map(box=>box.x)).size,1);
  await scene.screenshot({path:path.join(scratch,'foam-focus.png')});
  await button('合上泡沫箱').click();

  const seedPoint=await page.evaluate(async ({seed,day})=>{
    const {detachedLayout}=await import('/pixel.js');
    return detachedLayout(seed,44,142,true,0,day).at(-1);
  },{seed:initial.nursery[0],day:initial.day});
  const from=await position(seedPoint.x,seedPoint.y);
  const large=(await read()).pots.find(pot=>pot.id==='large-pot');
  const to=await position(large.deskX,157);
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(to.x,to.y,{steps:12});
  await page.waitForSelector('.seed-ghost');
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#capacity').textContent.includes('0 / 3'));
  const planted=(await read()).pots.find(pot=>pot.id==='large-pot').plant;
  const tip=planted.nodes.find(node=>node.id===planted.tips.find(tip=>tip.main).node);
  assert(Math.abs(tip.x)<1e-6 && tip.y<0);
  assert.equal(await select.inputValue(),'large-pot');
  assert.deepEqual(errors,[]);
  console.log(`Verified larger pot footprint, legacy layout fit, centered transplant by drag, separate stack focus and lower-box collapse.\n${scratch}`);
} finally {
  if (browser) await browser.close();
  server.kill();
}
