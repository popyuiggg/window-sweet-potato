import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden}=require('../game/garden.cjs');
const {leafScale}=require('../game/leaf-development.cjs');
const act=(garden,action,details={})=>changeGarden(garden,{action,...details},'玩家').garden;
let fixture=act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
const original=fixture.pots[0].plant;
fixture.day=42;
fixture.pots=[['young','clay',40],['mature','painted',22],['yellow','honey',9]].map(([id,kind,bornDay])=>{
  const plant=structuredClone(original);
  plant.nodes[1].leaf=.90;
  plant.nodes[1].bornDay=bornDay;
  if (id==='yellow') plant.nodes[1].yellowSince=39;
  return {id,kind,plant};
});
fixture.desk=[{potId:'young',x:98},{potId:'mature',x:178},{potId:'yellow',x:252}];
fixture.fallenLeaves=[{id:'preview-fallen',nodeId:1,x:237,y:185,angle:.30,yellowAge:5,
  size:leafScale(fixture.pots[2].plant.nodes[1],fixture.day)}];

const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/leaf-appearance-'));
const save=path.join(scratch,'garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43896',SWEET_POTATO_TRIAL_SAVE:save};
const origin='http://127.0.0.1:43896';
fs.writeFileSync(save,JSON.stringify(fixture));
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:900},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-12-10T12:00:00+08:00')});
  await page.goto(origin);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await page.getByRole('button',{name:'打扫桌面（1 片枯叶）',exact:true}).waitFor();
  const garden=await fetch(origin+'/api/garden').then(response=>response.json());
  const measured=await page.evaluate(async garden=>{
    const {createView,windowState}=await import('/pixel.js');
    const view=createView(document.createElement('canvas'));
    const draw=CanvasRenderingContext2D.prototype.drawImage;
    const options={window:windowState(garden.day,{period:'day'})};
    let leaves=[];
    CanvasRenderingContext2D.prototype.drawImage=function(source,...args) {
      if (source instanceof HTMLCanvasElement && source.width===27 && source.height===22 && args.length===4) {
        const {data}=source.getContext('2d').getImageData(0,0,source.width,source.height);
        leaves.push({width:args[2],pixels:data.join(',')});
      }
      return draw.apply(this,[source,...args]);
    };
    try {
      function render(pot,fallenLeaves) {
        leaves=[];
        view.draw({...garden,pots:pot?[pot]:[],fallenLeaves},null,null,undefined,1,options);
        return leaves.at(-1);
      }
      const [young,mature,yellow]=garden.pots;
      const dead={...yellow,plant:{...yellow.plant,stress:65,leafStopDay:garden.day}};
      return {young:render(young,[]),mature:render(mature,[]),yellow:render(yellow,[]),dead:render(dead,[]),fallen:render(null,garden.fallenLeaves)};
    } finally { CanvasRenderingContext2D.prototype.drawImage=draw; }
  },garden);
  assert(measured.mature.width>measured.young.width*1.8);
  assert.equal(measured.mature.width,measured.yellow.width);
  assert.notEqual(measured.mature.pixels,measured.yellow.pixels);
  assert.deepEqual(measured.yellow,measured.dead);
  assert.deepEqual(measured.yellow,measured.fallen);
  await page.locator('#scene').screenshot({path:path.join(scratch,'leaf-age.png')});
  assert.deepEqual(errors,[]);
  console.log(`Verified young and mature sizes, retained width and color through yellowing and leaf fall.\n${scratch}`);
} finally {
  if(browser) await browser.close();
  server.kill();
}
