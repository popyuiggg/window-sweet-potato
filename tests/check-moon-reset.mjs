import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {enterDeveloperMode} from './helpers/developer-mode.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden}=require('../game/garden.cjs');
const act=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家').garden;
let fixture=act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
for (let i=0;i<7;i++) fixture=act(fixture,'next_day');
fixture=act(fixture,'post_note',{text:'用于校验重置的便条'});
fixture.driedSweetPotatoes=5;
fixture.pots.push({id:'painted-fixture',kind:'painted',plant:structuredClone(fixture.pots[0].plant)});
fixture.desk=[{potId:'pot-1',x:138},{potId:'painted-fixture',x:205}];
fixture.lampLit=false;

const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/moon-reset-'));
const save=path.join(scratch,'isolated-garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43894',SWEET_POTATO_TRIAL_SAVE:save};
const origin='http://127.0.0.1:43894';
const raw=JSON.stringify(fixture);
fs.writeFileSync(save,raw,'utf8');
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  const read=()=>fetch(origin+'/api/garden').then(result=>result.json());
  const post=(payload,requestOrigin=origin)=>fetch(origin+'/api/reset',{
    method:'POST',headers:{'Content-Type':'application/json',Origin:requestOrigin},body:JSON.stringify(payload),
  });
  assert.equal((await post({confirmations:3,revision:fixture.revision},'http://127.0.0.1:43895')).status,403);
  assert.equal((await post({confirmations:2,revision:fixture.revision})).status,400);
  assert.equal((await post({confirmations:3,revision:fixture.revision-1})).status,409);
  assert.equal(fs.readFileSync(save,'utf8'),raw);

  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:880},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-12-10T22:00:00+08:00')});
  await page.goto(origin);
  const button=name=>page.getByRole('button',{name,exact:true});
  const visible=selector=>page.locator(selector).isVisible();
  const shown=(selector,text)=>page.waitForFunction(([node,value])=>document.querySelector(node)?.textContent.includes(value),[selector,text]);
  await shown('#day','第 8 天');
  assert(!await visible('#reset-save'));
  const rendering=await page.evaluate(async garden=>{
    const {createView,windowState}=await import('/pixel.js');
    const canvas=document.createElement('canvas');
    const view=createView(canvas);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const pixels=(x,y,w,h)=>ctx.getImageData(x*2,y*2,w*2,h*2).data;
    const profile=(box)=>{
      const rgba=pixels(...box);
      let luma=0,chroma=0;
      for (let i=0;i<rgba.length;i+=4) {
        const [r,g,b]=[rgba[i],rgba[i+1],rgba[i+2]];
        luma+=.2126*r+.7152*g+.0722*b;
        chroma+=Math.max(r,g,b)-Math.min(r,g,b);
      }
      return {luma:luma/(rgba.length/4),chroma:chroma/(rgba.length/4)};
    };
    const paint=(time,month,lit=false)=>{
      const clock=new Date(2026,month,10,Math.floor(time),Math.round(time%1*60));
      const window=windowState(garden.day,{},clock);
      view.draw({...garden,lampLit:lit},null,null,undefined,1,{window});
      return window;
    };
    const artworks=new Set();
    for (let month=0;month<12;month++) {
      paint(12,month);
      artworks.add(Array.from(pixels(232,51,47,34)).join(','));
    }
    paint(20,11);
    const early=profile([298,82,31,34]);
    const night=paint(21,11);
    const late=profile([298,82,31,34]);
    const sky=profile([43,37,24,21]);
    paint(21,11,true);
    const on=profile([298,82,31,34]);
    return {artworks:artworks.size,moonlight:night.moonlight,early,late,sky,on};
  },await read());
  console.log(JSON.stringify(rendering));
  assert.equal(rendering.artworks,12);
  assert.equal(rendering.moonlight,1);
  assert(rendering.late.luma < rendering.early.luma*.65);
  assert(rendering.late.chroma < rendering.early.chroma);
  assert(rendering.sky.luma > rendering.late.luma*1.35);
  assert(rendering.on.luma > rendering.late.luma*2);
  await page.locator('#scene').screenshot({path:path.join(scratch,'moonlight.png')});
  const lamp=page.locator('#lamp-switch');
  await lamp.click();
  await shown('#feedback','打开了吊灯');
  await page.locator('#scene').screenshot({path:path.join(scratch,'lamp-lit.png')});
  const before=await read();

  await enterDeveloperMode(page);
  await button('清空存档').click();
  await shown('#reset-progress','第 1 次');
  await button('继续确认').click();
  await shown('#reset-progress','第 2 次');
  assert.equal((await read()).revision,before.revision);
  await button('取消').click();
  assert.equal((await read()).revision,before.revision);
  await button('清空存档').click();
  await button('继续确认').click();
  await button('确认重新开始').click();
  await shown('#reset-progress','第 3 次');
  assert.equal((await read()).revision,before.revision);
  await button('清空并重新开始').click();
  await shown('#feedback','已清空存档');
  const final=await read();
  assert.equal(final.day,1);
  assert.equal(final.pots.length,1);
  assert.equal(final.pots[0].plant,null);
  assert.equal(final.starter,'parcel');
  assert.equal(final.driedSweetPotatoes,0);
  assert.equal(final.notes.length,0);
  assert.equal(final.log.length,0);
  assert.equal(final.lampLit,null);
  assert.equal(final.clock.running,false);
  assert.equal(final.revision,before.revision+1);
  assert.equal(final.resetGeneration,before.resetGeneration+1);
  await page.reload();
  await shown('#day','第 1 天');
  assert.deepEqual(errors,[]);
  console.log(`Verified guarded triple-confirm reset, cancellation, save replacement, twelve monthly paintings and late-night sky-only lighting.\n${scratch}`);
} finally {
  if (browser) await browser.close();
  server.kill();
}
