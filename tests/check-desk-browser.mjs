import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden}=require('../game/garden.cjs');
const {leafSenescenceDays}=require('../game/leaf-development.cjs');
const scratch=fs.mkdtempSync(path.resolve('work/desk-test-'));
const folder=path.resolve('game');
const save=path.join(scratch,'garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43881',SWEET_POTATO_TRIAL_SAVE:save};
const url='http://127.0.0.1:43881';
let garden=changeGarden(createGarden(),{action:'open_starter'},'玩家').garden;
garden=changeGarden(garden,{action:'plant_starter',potId:'pot-1'},'玩家').garden;
garden.day=12;
garden.pots[0].plant.nodes[1].yellowSince=garden.day+1-leafSenescenceDays;
garden.harvest.push({id:'old-sweet-potato',grams:101,storedDay:5,sproutDay:8,spoilDay:13});
garden.harvest.push({id:'fresh-sweet-potato',grams:140,storedDay:12,sproutDay:15,spoilDay:20});
garden.harvest.push({id:'ready-to-plant',grams:175,storedDay:8,sproutDay:11,spoilDay:16});
garden.pots.push({id:'empty-pot',kind:'painted',plant:null});
garden.desk.push({potId:'empty-pot',x:248});
fs.writeFileSync(save,JSON.stringify(garden));
const processServer=spawn(process.execPath,['server.cjs'],{cwd:folder,env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{processServer.stdout.once('data',resolve);processServer.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const state=()=>fetch(`${url}/api/garden`).then(response=>response.json());
  const click=name=>page.getByRole('button',{name,exact:typeof name==='string'}).click();
  const shown=(selector,text)=>page.waitForFunction(([target,value])=>document.querySelector(target).textContent.includes(value),[selector,text]);
  await page.goto(url);await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  assert.equal(await page.locator('#produce').isVisible(),false);
  await click('打开泡沫箱');
  await shown('#produce','发芽红薯');
  const tuberPoint=await page.evaluate(async garden=>{
    const {createView,windowState}=await import('/pixel.js');
    const canvas=document.createElement('canvas');
    canvas.getBoundingClientRect=()=>({left:0,top:0,width:384,height:206});
    const view=createView(canvas);
    view.draw(garden,null,null,undefined,1,{boxOpen:true,window:windowState(garden.day,{period:'day'})});
    const hit=(x,y)=>view.harvestAt({clientX:x,clientY:y})==='ready-to-plant';
    for (let y=151;y<=161;y++) for (let x=339;x<=358;x++) {
      if (hit(x,y) && hit(x-1,y) && hit(x+1,y) && hit(x,y-1) && hit(x,y+1)) return {x,y};
    }
  },await state());
  assert(tuberPoint,'the visible sprouted root can be clicked inside the crate');
  const scene=page.locator('#scene');
  await scene.scrollIntoViewIfNeeded();
  const sceneBox=await scene.boundingBox();
  await scene.click({position:{x:tuberPoint.x*sceneBox.width/384,y:tuberPoint.y*sceneBox.height/206}});
  await shown('#feedback','自己收获的发芽红薯');
  assert((await state()).pots.find(pot=>pot.id==='empty-pot').plant);
  await click(/过一天/);await shown('#day','第 13 天');
  await shown('#produce','坏薯');
  assert.equal((await state()).harvest.filter(crop=>crop.spoiled).length,2);
  await shown('#desk-actions','1 片枯叶');
  const dropped=(await state()).fallenLeaves[0];
  await click(/过一天/);await shown('#day','第 14 天');
  assert.equal((await state()).fallenLeaves[0].id,dropped.id);
  await page.screenshot({path:path.join(scratch,'desk-open.png')});
  const box=await page.locator('#scene').boundingBox();
  await page.mouse.click(box.x+(dropped.x+Math.cos(dropped.angle)*8*dropped.size)*box.width/384,box.y+(dropped.y+Math.sin(dropped.angle)*8*dropped.size)*box.height/206);
  await shown('#feedback','扫掉了桌上的 1 片枯叶');
  assert.equal((await state()).fallenLeaves.length,0);
  await page.getByRole('button',{name:'取走',exact:true}).first().click();
  await shown('#feedback','取走了一颗坏薯');
  assert.equal((await state()).harvest.length,1);
  assert.deepEqual(errors,[]);
  console.log(`Browser verified direct planting from the open box, whole-box spoilage, persistent clickable litter, and taking out a spoiled root.\n${scratch}`);
} finally {
  if(browser) await browser.close();
  processServer.kill();
}
