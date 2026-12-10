import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden,readGarden,advanceCuttings,advanceClock}=require('../game/garden.cjs');
const {cuttingLayout,shelf}=require('../game/scene-layout.cjs');
const duration=3*60*60*1000;
const start=Date.now();
let garden=createGarden();
function act(action,params={}) { garden=changeGarden(garden,{action,...params},'玩家',start).garden; }
act('open_starter');act('plant_starter',{potId:'pot-1'});
for(let step=0;step<5;step++) act('next_day');
const originalPlant=structuredClone(garden.pots[0].plant);
const cut=readGarden(garden).pots[0].cuts.find(item=>item.fits);
act('cut',{potId:'pot-1',nodeId:cut.nodeId});
const cutting=garden.cuttings[0];
assert.equal(cutting.expiresAt,start+duration);
assert.equal(cutting.expiresInGarden,garden.day*garden.clock.daySeconds+duration/1000);
assert.equal(advanceCuttings(garden,cutting.expiresAt-1),garden);
const early=changeGarden(garden,{action:'put_in_basket',cuttingId:cutting.id},'玩家',cutting.expiresAt-1).garden;
assert.equal(early.nursery.length,1);
assert.equal(early.nursery[0].expiresAt,undefined);
assert.equal(early.nursery[0].expiresInGarden,undefined);
assert.throws(()=>changeGarden(garden,{action:'put_in_basket',cuttingId:cutting.id},'玩家',cutting.expiresAt),/枯|藤段|剪下的藤/);
const expired=advanceCuttings(garden,cutting.expiresAt);
assert.equal(expired.day,garden.day);
assert.equal(expired.revision,garden.revision+1);
assert.equal(expired.cuttings.length,0);
const expected=cuttingLayout(cutting,0,garden.day).filter(point=>point.size);
assert.deepEqual(expired.fallenLeaves.map(leaf=>[leaf.x,leaf.y,leaf.angle]),expected.map(point=>[point.x,point.y,point.facing]));
assert.equal(advanceCuttings(expired,cutting.expiresAt+10_000),expired);
const fast=changeGarden(garden,{action:'next_day'},'玩家',start);
assert.equal(fast.garden.cuttings.length,0);
assert.match(fast.message,/枯成了桌上的落叶/);
assert.equal(fast.garden.fallenLeaves.length,expected.length);
const playing=changeGarden(garden,{action:'set_clock',running:true},'玩家',start).garden;
const almost=advanceClock(playing,duration/1000-1,start);
assert.equal(almost.cuttings.length,1);
assert.equal(advanceClock(almost,1,start).cuttings.length,0);
const legacy=structuredClone(garden);
delete legacy.cuttings[0].expiresInGarden;
legacy.cuttings[0].cutDay--;
assert.equal(advanceCuttings(legacy,start).cuttings.length,0);

const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/cutting-expiry-'));
const save=path.join(scratch,'garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43889',SWEET_POTATO_TRIAL_SAVE:save};
const origin='http://127.0.0.1:43889';
garden.pots[0].plant=originalPlant;
garden.pots.push({id:'second-pot',kind:'harvest',plant:structuredClone(originalPlant)});
garden.desk=[{potId:'pot-1',x:142},{potId:'second-pot',x:225}];
const liveExpiry=Date.now()+6500;
garden.cuttings[0].expiresAt=liveExpiry;
garden.cuttings.push({...cutting,id:'offline-expired',expiresAt:Date.now()-1000},{...cutting,id:'legacy-cutting'});
delete garden.cuttings[2].expiresAt;
delete garden.cuttings[2].expiresInGarden;
fs.writeFileSync(save,JSON.stringify(garden),'utf8');

const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const read=()=>fetch(origin+'/api/garden').then(result=>result.json());
  await page.goto(origin);
  await page.waitForSelector('.cutting-expiry');
  const before=await read();
  assert(!before.cuttings.some(item=>item.id==='offline-expired'));
  assert(before.fallenLeaves.length>0);
  assert(before.cuttings.find(item=>item.id==='legacy-cutting').expiresAt>=start+duration);
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-summary').click();

  const spriteMatches=await page.evaluate(async garden=>{
    const {createView,paintTool,windowState}=await import('/pixel.js');
    const icon=document.createElement('canvas');
    icon.width=icon.height=32;
    const canvas=document.createElement('canvas');
    const view=createView(canvas);
    const pot=garden.pots[0];
    pot.plant.pestSince=garden.day;
    const options={window:windowState(garden.day,{period:'day'})};
    const actions=['water','fertilize','loosen','shovel','spray_pesticide','cut'];
    const original=CanvasRenderingContext2D.prototype.drawImage;
    let draws=[];
    CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
      draws.push([image,args.slice(0,4).join(',')]);
      return original.apply(this,[image,...args]);
    };
    try {
      const matches=Object.fromEntries(actions.map(type=>{
        draws=[];
        paintTool(icon,type);
        const [source,box]=draws[0];
        draws=[];
        const effect={type,potId:pot.id,nodeId:pot.plant.nodes[1].id,previousPots:new Map([[pot.id,pot]])};
        view.draw(garden,pot,null,effect,.52,options);
        return [type,draws.some(([image,sourceBox])=>image===source && sourceBox===box)];
      }));
      view.draw(garden,pot,null,{type:'water',potId:pot.id,previousPots:new Map([[pot.id,pot]])},.52,options);
      canvas.id='tool-animation-sample';
      document.body.append(canvas);
      return matches;
    } finally { CanvasRenderingContext2D.prototype.drawImage=original; }
  },before);
  assert(Object.values(spriteMatches).every(Boolean),JSON.stringify(spriteMatches));
  await page.locator('#tool-animation-sample').screenshot({path:path.join(scratch,'watering.png')});
  await page.locator('#tool-animation-sample').evaluate(canvas=>canvas.remove());

  const samples=()=>page.locator('#scene').evaluate(async (canvas,garden)=>{
    const {vinePose,leafSlots,leafScale}=await import('/pixel.js');
    const pot=garden.pots.find(pot=>pot.id==='second-pot');
    const pose=vinePose(pot);
    const {node,angle,length}=leafSlots(pot,pose).find(slot=>slot.node.id===1);
    const joint=pose.get(node.id);
    const distance=length+7*leafScale(node,garden.day);
    const x=joint.x+Math.cos(angle)*distance,y=joint.y+Math.sin(angle)*distance;
    const ctx=canvas.getContext('2d');
    return {leaf:Array.from(ctx.getImageData(Math.round(x*2)-3,Math.round(y*2)-3,7,7).data),
      pot:Array.from(ctx.getImageData(pot.deskX*2,304,4,4).data)};
  },before);
  const faded=await samples();
  await page.locator('#pot-picker').selectOption('second-pot');
  const focused=await samples();
  assert.notDeepEqual(focused.pot,faded.pot,'inactive pot body is translucent');
  assert.notDeepEqual(focused.leaf,faded.leaf,'inactive foliage is translucent');
  await page.getByRole('button',{name:'小铲子',exact:true}).click();
  await page.getByRole('button',{name:'预览铲子',exact:true}).click();
  const inFront=await page.evaluate(async ({garden,shelf})=>{
    const {createView,windowState}=await import('/pixel.js');
    const canvas=document.createElement('canvas');
    const view=createView(canvas);
    const ctx=canvas.getContext('2d');
    const pot=garden.pots.find(item=>item.id==='second-pot');
    const leaf={id:'on-bracket',x:pot.deskX-12,y:shelf+1,angle:0,size:1.65,nodeId:1};
    const options={section:true,window:windowState(garden.day,{period:'day'})};
    function render(fallenLeaves,selection) {
      view.draw({...garden,fallenLeaves},selection,null,undefined,1,options);
      return new Uint32Array(ctx.getImageData(pot.deskX*2-12,(shelf+1)*2,24,6).data.buffer);
    }
    const clear=render([],pot);
    const withLitter=render([leaf],pot);
    const withoutFocus=render([leaf],null);
    function colorDistance(a,b) {
      return Math.max(...[0,8,16].map(shift=>Math.abs((a>>>shift&255)-(b>>>shift&255))));
    }
    return clear.filter((pixel,index)=>colorDistance(pixel,withLitter[index])<12
      && colorDistance(pixel,withoutFocus[index])>40).length;
  },{garden:before,shelf});
  assert(inFront>23,`the new bracket draws over leaves lying along the bottom of the pot (${inFront} pixels checked)`);
  await page.locator('#scene').screenshot({path:path.join(scratch,'focus.png')});

  await page.waitForFunction(()=>document.querySelectorAll('.cutting-expiry').length===1
    && document.querySelector('#feedback').textContent.includes('枯成了桌上的落叶'));
  const after=await read();
  assert.equal(after.day,before.day);
  assert.equal(after.clock.running,false);
  assert(!after.cuttings.some(item=>item.id===cutting.id));
  assert(after.fallenLeaves.length>before.fallenLeaves.length);
  assert.equal(await page.locator('.cutting-expiry').count(),1);
  await page.getByRole('button',{name:'过一天',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.cutting-expiry'));
  const advanced=await read();
  assert.equal(advanced.cuttings.length,0);
  assert(advanced.fallenLeaves.length>after.fallenLeaves.length);
  const leaf=advanced.fallenLeaves.at(-1);
  const canvas=page.locator('#scene');
  const bounds=await canvas.boundingBox();
  await canvas.click({position:{x:(leaf.x+5*leaf.size*Math.cos(leaf.angle))*bounds.width/384,
    y:(leaf.y+5*leaf.size*Math.sin(leaf.angle))*bounds.height/206}});
  await page.waitForFunction(()=>document.querySelector('#feedback')?.textContent.includes('扫掉了桌上的'));
  assert.equal((await read()).fallenLeaves.length,advanced.fallenLeaves.length-1);
  assert.deepEqual(errors,[]);
  console.log(`Verified foreground focus above litter, whole-pot and foliage opacity, exact three-hour cutoff, paused and offline expiry, legacy migration and leaf placement.\n${scratch}`);
} finally {
  if(browser) await browser.close();
  server.kill();
}
