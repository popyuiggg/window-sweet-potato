import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';

const require = createRequire(import.meta.url);
const {chromium} = require('../node_modules/playwright-core');
const {createGarden,changeGarden,readGarden} = require('../game/garden.cjs');
const scratch = fs.mkdtempSync(path.resolve('work/live-interactions-'));
const cwd = path.resolve('game');
const save = path.join(scratch,'garden.json');
const env = {...process.env,SWEET_POTATO_TRIAL_PORT:'43884',SWEET_POTATO_TRIAL_SAVE:save};
const origin = 'http://127.0.0.1:43884';
let garden = createGarden();
function act(action, items = {}) {
  garden = changeGarden(garden,{action,...items},'玩家').garden;
}
act('open_starter');act('plant_starter',{potId:'pot-1'});
for (let day=0;day<6;day++) act('next_day');
const cut = readGarden(garden).pots[0].cuts.find(item => item.count===3);
act('cut',{potId:'pot-1',nodeId:cut.nodeId});
act('water',{potId:'basket'});act('water',{potId:'pot-1'});
garden.clock.elapsed = garden.clock.daySeconds-6;
garden.cuttings[0].expiresInGarden=garden.day*garden.clock.daySeconds+garden.clock.elapsed+3*60*60;
garden.pots.push({id:'painted-empty',kind:'painted',plant:null},{id:'large-empty',kind:'harvest',plant:null});
garden.fallenLeaves.push({id:'fallen-fixture',x:124,y:191,angle:0,size:1});
garden.deliveries.push({id:'parcel-fixture',eta:garden.day,kind:'clay',opened:false});
fs.writeFileSync(save,JSON.stringify(garden));
const server = spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser,client;
try {
  await new Promise((resolve,reject) => { server.stdout.once('data',resolve);server.once('exit',reject); });
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page = await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  const read = () => fetch(origin+'/api/garden').then(response => response.json());
  const click = (name) => page.getByRole('button',{name,exact:typeof name==='string'}).first().click();
  const shown = (selector,text) => page.waitForFunction(([target,value]) => document.querySelector(target)?.textContent.includes(value),[selector,text]);
  const xy = async (x,y) => {
    const bounds = await page.locator('#scene').boundingBox();
    return {x:bounds.x+x*bounds.width/384,y:bounds.y+y*bounds.height/206};
  };
  function clickAt(position) { return page.mouse.click(position.x,position.y); }
  async function location(seed, inWater) {
    const point = await page.evaluate(async ({seed,inWater,day}) => {
      const {detachedLayout} = await import('/pixel.js');
      return detachedLayout(seed,inWater?44:94,inWater?142:185,inWater,0,day).at(-1);
    },{seed,inWater,day:(await read()).day});
    return xy(point.x,point.y);
  }
  await page.goto(origin);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-weather').selectOption('clear');
  await page.locator('#window-summary').click();

  await page.emulateMedia({reducedMotion:'no-preference'});
  const scenePixels = async (wallDx=0,landDx=0,branchDx=0) => page.locator('#scene').evaluate((canvas,[wallDx,landDx,branchDx]) => {
    const ctx=canvas.getContext('2d');
    function part(x,y) { return Array.from(ctx.getImageData(x,y,24,24).data); }
    return {land:part(112+landDx,186),branch:part(110+branchDx,56),
      wall:part(513+wallDx,120),pot:part(345,317),desk:part(564,369)};
  },[wallDx,landDx,branchDx]);
  const center = await xy(192,103);
  await page.mouse.move(center.x,center.y);
  await wait(330);
  const still = await scenePixels();
  const edge = await xy(380,103);
  await page.mouse.move(edge.x,edge.y);
  await wait(330);
  const moved = await scenePixels();
  const aligned = await scenePixels(-3,-6,-8);
  const difference = (a,b) => a.reduce((sum,value,index)=>sum+Math.abs(value-b[index]),0)/a.length;
  assert.notDeepEqual(moved.land,still.land);
  assert.notDeepEqual(moved.wall,still.wall);
  assert.deepEqual(aligned.land,still.land);
  assert(difference(aligned.branch,still.branch)<difference(moved.branch,still.branch)*.35);
  assert.deepEqual(aligned.wall,still.wall);
  assert.deepEqual(moved.desk,still.desk);
  assert(difference(moved.pot,still.pot)<.6);
  await page.mouse.move(center.x,center.y);
  await wait(330);
  await page.locator('#scene').screenshot({path:path.join(scratch,'layered-day.png')});
  await clickAt(await xy(338,169));
  assert.equal(await page.locator('#produce').isVisible(),true);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.mouse.move(center.x,center.y);
  await wait(330);
  await page.screenshot({path:path.join(scratch,'open.png')});
  await page.locator('#scene').screenshot({path:path.join(scratch,'open-scene.png')});
  await clickAt(await xy(338,169));
  assert.equal(await page.locator('#produce').isVisible(),false);
  await page.screenshot({path:path.join(scratch,'closed.png')});
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('night');
  await page.locator('#window-summary').click();
  await page.locator('#scene').screenshot({path:path.join(scratch,'layered-night.png')});
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-summary').click();
  await clickAt(await xy(337,135));
  await click('取出花盆');
  await shown('#feedback','拆开包裹');
  assert((await read()).deliveries[0].opened);
  await clickAt(await xy(51,162));
  await shown('#feedback','水培篮');
  await click('肥料水');
  await clickAt(await xy(132,191));
  await shown('#feedback','扫掉了桌上的 1 片枯叶');
  assert.equal((await read()).fallenLeaves.length,0);
  assert.equal(await page.getByRole('button',{name:'肥料水',exact:true}).getAttribute('aria-pressed'),'true');

  const beforeCutting = await read();
  const cutPoint = await location(beforeCutting.cuttings[0],false);
  await clickAt(cutPoint);
  await shown('#feedback','已选中剪下的藤段');
  assert.equal((await read()).revision,beforeCutting.revision);
  await page.mouse.dblclick(cutPoint.x,cutPoint.y);
  await shown('#capacity','1 / 3');
  assert.equal((await read()).cuttings.length,0);

  await click('开启自然时间');
  await shown('#clock-phase','23:59:54 / 24:00:00');
  const a = await read();
  await wait(2200);
  const b = await read();
  assert.equal(a.day,b.day);
  assert.equal(a.revision,b.revision);
  assert(b.clock.elapsed > a.clock.elapsed+1 && b.clock.elapsed < a.clock.elapsed+4);
  assert(b.nurseryWater < a.nurseryWater && b.nursery[0].roots > a.nursery[0].roots);
  assert(b.pots[0].plant.water < a.pots[0].plant.water);
  await shown('.root-progress','%');
  console.log(JSON.stringify({day:a.day,from:a.clock.elapsed,to:b.clock.elapsed,water:[a.nurseryWater,b.nurseryWater],roots:[a.nursery[0].roots,b.nursery[0].roots]}));

  await shown('#day',`第 ${a.day+1} 天`);
  const rollover = await read();
  assert.equal(rollover.revision,a.revision+1);
  await click('暂停自然时间');
  const paused = await read();
  await wait(1200);
  assert.deepEqual((await read()).clock,paused.clock);
  for (let i=0;i<2 && (await read()).nursery[0].roots<100;i++) {
    const day = (await read()).day;
    await click(/过一天/);
    await shown('#day',`第 ${day+1} 天`);
  }
  await shown('#nursery','已长出白根');
  assert.equal(await page.locator('#pot-picker').inputValue(),'');
  const seed = (await read()).nursery[0];
  const from = await location(seed,true);
  await page.mouse.move(from.x,from.y);await page.mouse.down();
  await page.mouse.move(from.x-30,from.y+8,{steps:4});
  await page.waitForSelector('.seed-ghost');
  assert.equal(await page.locator('[data-drop-pot]').count(),3);
  const misses = await xy(30,112);
  await page.mouse.move(misses.x,misses.y,{steps:4});await page.mouse.up();
  await page.waitForSelector('.seed-ghost',{state:'detached'});
  assert.equal((await read()).nursery[0].id,seed.id);

  await page.mouse.move(from.x,from.y);await page.mouse.down();
  await page.mouse.move(from.x-30,from.y+8,{steps:4});
  await page.waitForSelector('.seed-ghost');
  const selected = page.locator('[data-drop-pot="large-empty"]');
  const drop = await selected.boundingBox();
  await page.mouse.move(drop.x+drop.width/2,drop.y+drop.height/2,{steps:7});
  await page.screenshot({path:path.join(scratch,'drag.png')});
  await page.mouse.up();
  await shown('#capacity','0 / 3');
  const planted = await read();
  assert.equal(planted.nursery.length,0);
  assert(planted.pots.find(pot => pot.id==='large-empty').plant);
  assert.equal(planted.pots.find(pot => pot.id==='painted-empty').plant,null);
  assert.equal(await page.locator('#pot-picker').inputValue(),'large-empty');

  client = new Client({name:'verify-live-clock',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(cwd,'mcp.mjs')],env,stderr:'inherit'}));
  const result = await client.callTool({name:'tend_garden',arguments:{action:'set_clock',running:true,revision:planted.revision}});
  assert(!result.isError,JSON.stringify(result));
  assert.equal(result.structuredContent.garden.clock.running,true);
  await shown('#live-clock','暂停自然时间');
  assert.deepEqual(errors,[]);
  console.log(`Verified tool-independent leaf pickup, double-clicking cuttings, ghost drag cancel and drop, continuous growth, midnight, pause, manual advance and MCP parity.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  server.kill();
}
