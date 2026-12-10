import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden,readGarden}=require('../game/garden.cjs');
const act=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家').garden;
const planted=act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
const mature={...planted.pots[0].plant,crop:100};
const reap=garden=>act(garden,'shovel',{potId:'pot-1'});
const prepare=()=>{
  const garden=structuredClone(planted);
  garden.day=30;
  garden.pots[0].kind='harvest';
  garden.pots[0].plant=structuredClone(mature);
  return garden;
};

const count=reap(prepare()).harvest.length;
for (const [day,previous,expected] of [[1,11-count,1],[0,11-count,0],[1,10-count,0]]) {
  const garden=prepare();
  garden.goldHarvests=[{day,count:previous}];
  const result=reap(garden);
  assert.equal(result.goldSweetPotatoes,expected);
  assert.equal(result.harvest.length,count);
  if(expected) assert.deepEqual(result.goldHarvests,[]);
}
const partial=prepare();
partial.goldHarvests=[{day:29,count:10}];
assert.deepEqual(reap(partial).goldHarvests,[{day:30,count:count-1}]);
const lucky=prepare();
lucky.eventRng=1;
assert.equal(reap(lucky).goldSweetPotatoes,1);
const old=prepare();
delete old.goldSweetPotatoes;
delete old.goldHarvests;
delete old.eventRng;
assert.equal(readGarden(old).goldSweetPotatoes,0);

const pests=structuredClone(planted);
pests.eventRng=1;
const infested=act(pests,'next_day');
assert.equal(infested.pots[0].plant.pestSince,2);
assert(readGarden(infested).pots[0].health.causes.includes('藤叶有虫害'));
const damaged=infested.pots[0].plant.nodes.find(node=>node.pestDamage===1);
assert(damaged);
const leaf=garden=>garden.pots[0].plant.nodes.find(node=>node.id===damaged.id);
const worse=act(infested,'next_day');
assert.equal(leaf(worse).pestDamage,2);
const yellow=act(worse,'next_day');
assert.equal(leaf(yellow).pestDamage,3);
assert(act(yellow,'next_day').fallenLeaves.some(item=>item.nodeId===damaged.id && item.pestDamage===3));

const sprayed=act(worse,'spray_pesticide',{potId:'pot-1'});
assert.equal(sprayed.pots[0].plant.pestSince,2);
assert.equal(sprayed.pots[0].plant.pesticideDay,sprayed.day+1);
assert.throws(()=>act(sprayed,'spray_pesticide',{potId:'pot-1'}),/已经喷过药/);
const cleared=act(sprayed,'next_day');
assert.equal(cleared.pots[0].plant.pestSince,undefined);
assert.equal(leaf(cleared).pestDamage,2);
assert(leaf(cleared).leaf);
const after=act(cleared,'next_day');
assert.equal(leaf(after).leaf,0);
assert(after.fallenLeaves.some(item=>item.nodeId===damaged.id && item.pestDamage===2));
assert.equal(leaf(act(act(planted,'next_day'),'next_day')).pestDamage,undefined);
assert.equal(act(planted,'next_day').pots[0].plant.pestSince,undefined);

let fixture=prepare();
fixture.day=6;
for (let harvest=0;harvest<4;harvest++) {
  fixture.day=harvest<2?6:7;
  fixture.pots[0].plant=structuredClone(mature);
  fixture=reap(fixture);
}
assert(fixture.harvest.length>=8);
fixture.day=8;
fixture.pots.push({id:'test-pests',kind:'clay',plant:structuredClone(infested.pots[0].plant)},
  {id:'test-pests-mcp',kind:'painted',plant:structuredClone(infested.pots[0].plant)});
fixture.desk=[{potId:'pot-1',x:104},{potId:'test-pests',x:173},{potId:'test-pests-mcp',x:246}];
fixture.goldSweetPotatoes=4;
const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/box-pests-gold-'));
const save=path.join(scratch,'isolated-garden.json');
const port=43895;
const origin=`http://127.0.0.1:${port}`;
const env={...process.env,SWEET_POTATO_TRIAL_PORT:String(port),SWEET_POTATO_TRIAL_SAVE:save};
fs.writeFileSync(save,JSON.stringify(fixture));
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser,client;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:900},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-12-10T12:00:00+08:00')});
  await page.addInitScript(()=>localStorage.setItem('window-sweet-potato-developer','true'));
  const read=()=>fetch(origin+'/api/garden').then(response=>response.json());
  const shown=(selector,value)=>page.waitForFunction(([node,text])=>document.querySelector(node)?.textContent.includes(text),[selector,value]);
  const stage=(name,total)=>page.waitForFunction(([label,amount])=>document.querySelectorAll(`#produce [data-crop-stage=${label}]`).length===amount,[name,total]);
  const pixels=()=>page.locator('#scene').evaluate(canvas=>Array.from(canvas.getContext('2d').getImageData(624,284,108,46).data));
  const button=name=>page.getByRole('button',{name,exact:true});
  const screenshot=name=>page.locator('#scene').screenshot({path:path.join(scratch,name+'.png')});
  const total=fixture.harvest.length;
  await page.goto(origin);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  const scene=page.locator('#scene');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const leafArt=await page.evaluate(async garden=>{
    const {createView,windowState}=await import('/pixel.js');
    const preview=document.createElement('canvas');
    preview.id='pest-preview';
    preview.style='position:absolute;top:0;left:0;width:960px;z-index:5;pointer-events:none';
    document.body.append(preview);
    const view=createView(preview);
    preview.getBoundingClientRect=()=>({left:0,top:0,width:384,height:206});
    garden.day=22;
    garden.pots.forEach((pot,index)=>{
      const plant=pot.plant=structuredClone(garden.pots[1].plant);
      const id=index===2?2:5;
      const leaf={...plant.nodes[1],id,leaf:1,bornDay:4,pestDamage:index?3:undefined,yellowSince:index?undefined:17};
      plant.nodes=[plant.nodes[0],leaf];
      plant.tips=[{...plant.tips[0],node:id}];
      plant.pestSince=index?18:undefined;
      plant.stress=0;
    });
    garden.fallenLeaves=[5,2].map((nodeId,index)=>({
      id:`yellow-${index}`,nodeId,pestDamage:3,x:153+index*65,y:190,angle:.05,size:1.75,
    }));
    const original=CanvasRenderingContext2D.prototype.drawImage;
    const sprites=[];
    CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
      if (image instanceof HTMLCanvasElement && image.width===27 && image.height===22 && args.length===4) {
        sprites.push(Array.from(image.getContext('2d').getImageData(0,0,27,22).data));
      }
      return original.call(this,image,...args);
    };
    try { view.draw(garden,null,null,undefined,1,{window:windowState(garden.day,{period:'day'})}); }
    finally { CanvasRenderingContext2D.prototype.drawImage=original; }
    globalThis.previewPestHits=()=>{
      const hits=[];
      for (let y=105;y<=173;y++) for (let x=140;x<=207;x++) {
        if (view.pestAt({clientX:x,clientY:y})==='test-pests') hits.push([x,y]);
      }
      return hits;
    };
    function stats(sprite) {
      let opaque=0,brightYellow=0;
      for (let pixel=0;pixel<sprite.length;pixel+=4) {
        const [r,g,b,a]=sprite.slice(pixel,pixel+4);
        if (a<165) continue;
        opaque++;
        if (r>222 && g>176 && b<92 && r>g+14) brightYellow++;
      }
      return {opaque,brightYellow};
    }
    return {stats:sprites.map(stats),fallMatches:sprites[1].join()===sprites[3].join() && sprites[2].join()===sprites[4].join()};
  },await read());
  const [naturallyYellow,banana,scarred]=leafArt.stats;
  assert(leafArt.fallMatches,'falling preserves the yellow palette and damage marks');
  assert(banana.brightYellow>banana.opaque*.4 && banana.brightYellow>naturallyYellow.brightYellow);
  assert.equal(banana.opaque-scarred.opaque,3,'some severely damaged leaves have a transparent hole');
  const preview=page.locator('#pest-preview');
  await preview.screenshot({path:path.join(scratch,'banana-leaves.png')});
  const bugHits=()=>page.evaluate(()=>globalThis.previewPestHits());
  const initialHits=await bugHits();
  assert(initialHits.length>0);
  await page.clock.runFor(1800);
  const movedHits=await bugHits();
  assert.notDeepEqual(movedHits,initialHits,'the hit area follows the crawling bug');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.runFor(500);
  const stoppedHits=await bugHits();
  await page.clock.runFor(1800);
  assert.deepEqual(await bugHits(),stoppedHits,'reduced motion stops crawling');
  await preview.evaluate(canvas=>canvas.remove());
  await page.evaluate(()=>delete globalThis.previewPestHits);
  await page.reload();
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await scene.scrollIntoViewIfNeeded();
  const openBounds=await scene.boundingBox();
  await scene.click({position:{x:338*openBounds.width/384,y:173*openBounds.height/206}});
  await shown('#produce',`箱内 ${total} 颗`);
  await stage('fresh',total);
  const fresh=await pixels();
  await screenshot('fresh');
  await button('过一天').click();
  await stage('sprouted',fixture.harvest.filter(crop=>crop.storedDay===6).length);
  assert.notDeepEqual(await pixels(),fresh);
  await screenshot('sprouted');
  const sprouted=await pixels();
  for(let day=10;day<=14;day++) {
    await button('过一天').click();
    await shown('#day',`第 ${day} 天`);
  }
  await stage('spoiled',total);
  assert.notDeepEqual(await pixels(),sprouted);
  await screenshot('spoiled');
  await page.locator('#produce').getByRole('button',{name:'取走',exact:true}).first().click();
  await shown('#produce',`箱内 ${total-1} 颗`);
  assert.equal((await read()).driedSweetPotatoes,0);

  const rendering=await page.evaluate(async garden=>{
    const {createView,windowState}=await import('/pixel.js');
    const canvas=document.createElement('canvas');
    canvas.getBoundingClientRect=()=>({left:0,top:0,width:384,height:206});
    const view=createView(canvas);
    const ctx=canvas.getContext('2d');
    const window=windowState(garden.day,{},new Date(2026,11,10,12));
    const wall=count=>{
      view.draw({...garden,goldSweetPotatoes:count},null,null,undefined,1,{window});
      return Array.from(ctx.getImageData(410,188,202,78).data).join(',');
    };
    const none=wall(0), twelve=wall(12), thirteen=wall(13);
    const bugAt=(x,y)=>{
      const event={clientX:x,clientY:y};
      return view.pestAt(event)==='test-pests' && !view.target(event,garden,false);
    };
    for (let y=98;y<183;y++) for (let x=144;x<204;x++) {
      if (bugAt(x,y) && bugAt(x-2,y) && bugAt(x+2,y) && bugAt(x,y-2) && bugAt(x,y+2))
        return {wallChanged:none!==twelve,capped:twelve===thirteen,bug:[x,y]};
    }
  },await read());
  assert(rendering?.wallChanged && rendering.capped);
  await button('合上泡沫箱').click();
  await scene.scrollIntoViewIfNeeded();
  const bounds=await scene.boundingBox();
  const [x,y]=rendering.bug;
  await scene.click({position:{x:x*bounds.width/384,y:y*bounds.height/206}});
  assert(await button('喷杀虫剂').isVisible());
  const tools=page.locator('#tools');
  await tools.getByRole('button',{name:'杀虫剂',exact:true}).click();
  await scene.click({position:{x:x*bounds.width/384,y:y*bounds.height/206}});
  await shown('#feedback','已喷杀虫剂');
  assert.equal((await read()).pots.find(pot=>pot.id==='test-pests').plant.pesticideDay,15);
  await shown('#scene-subtitle','次日生效');

  client=new Client({name:'box-pests-gold-test',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(cwd,'mcp.mjs')],env}));
  const result=await client.callTool({name:'tend_garden',arguments:{action:'spray_pesticide',potId:'test-pests-mcp'}});
  assert(!result.isError);
  assert.equal((await read()).pots.find(pot=>pot.id==='test-pests-mcp').plant.pesticideDay,15);
  await page.reload();
  await shown('#day','第 14 天');
  await button('过一天').click();
  await shown('#day','第 15 天');
  assert((await read()).pots.filter(pot=>pot.id.startsWith('test-pests')).every(pot=>pot.plant.pestSince===undefined));
  assert.equal((await read()).goldSweetPotatoes,4);
  assert.deepEqual(errors,[]);
  console.log(`Verified storage, crawling and moving hit areas, banana-yellow leaves and holes after falling, delayed treatment from the UI and MCP, gold awards and the wall limit.\n${scratch}`);
} finally {
  if(client) await client.close();
  if(browser) await browser.close();
  server.kill();
}
