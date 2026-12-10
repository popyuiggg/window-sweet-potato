import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {enterDeveloperMode} from './helpers/developer-mode.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require('../node_modules/playwright-core');
const {createGarden,changeGarden,readGarden}=require('../game/garden.cjs');
const act=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家').garden;
let initial=act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
for (let i=0;i<6;i++) initial=act(initial,'next_day');
initial.pots.push({id:'blue-pot',kind:'indigo',plant:structuredClone(initial.pots[0].plant)},
  {id:'yellow-pot',kind:'honey',plant:null},{id:'large-pot',kind:'harvest',plant:null});
initial.desk=[{potId:'pot-1',x:120},{potId:'blue-pot',x:181},{potId:'yellow-pot',x:236}];
initial.deliveries.push({id:'arrival-one',kind:'sand',eta:initial.day,opened:false});
initial.nursery.push({
  id:'seed-1',roots:100,since:initial.day,cutDay:initial.day,stress:0,
  shape:[{id:0,parent:null,x:0,y:0},{id:1,parent:0,x:0,y:-9,leaf:.8,direction:-2.8,bornDay:2},{id:2,parent:1,x:4,y:-19,leaf:.7,direction:-.4,bornDay:3}],
});
const catalog=readGarden(initial).catalog;
assert.equal(catalog.filter(item=>item.small).length,10);
assert.deepEqual(catalog.filter(item=>!item.small).map(item=>item.kind),['harvest']);
assert.throws(()=>act(initial,'order_pot',{seedlingId:'seed-1',kind:'unknown'}),/图鉴/);

const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/catalog-mode-'));
const save=path.join(scratch,'garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43892',SWEET_POTATO_TRIAL_SAVE:save};
const origin='http://127.0.0.1:43892';
fs.writeFileSync(save,JSON.stringify(initial),'utf8');
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser,client;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:880},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const read=()=>fetch(origin+'/api/garden').then(response=>response.json());
  const toggle=page.getByRole('button',{name:'开发者模式',exact:true});
  const tab=name=>page.getByRole('tab',{name,exact:true});
  const visible=sel=>page.locator(sel).isVisible();
  const lamp=()=>page.locator('#scene').evaluate(canvas=>Array.from(canvas.getContext('2d').getImageData(722,42,24,42).data));

  await page.goto(origin);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await page.waitForSelector('#pot-picker option[value="pot-1"]',{state:'attached'});
  const revision=(await read()).revision;
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert(await visible('#play-dock #garden-controls'));
  assert(!await visible('#live-clock'));
  assert(!await visible('#pot-picker'));
  assert(!await visible('#next-day'));
  assert(!await visible('#window-summary'));
  assert(!await visible('#panel-nursery'));
  await page.screenshot({path:path.join(scratch,'player.png')});

  await tab('花盆图鉴').click();
  assert.equal(await page.locator('.catalog-grid:not(.catalog-large) .catalog-pot').count(),10);
  assert.equal(await page.locator('.catalog-large .catalog-pot').count(),1);
  const potImages=await page.locator('.catalog-grid:not(.catalog-large) canvas').evaluateAll(canvases=>canvases.map(canvas=>canvas.toDataURL()));
  assert.equal(new Set(potImages).size,10,'all ten small pots have distinct sprite renderings');
  await page.screenshot({path:path.join(scratch,'catalog.png'),fullPage:true});
  await tab('留言').click();
  await page.locator('#note-input').fill('窗口边的便条');
  await enterDeveloperMode(page);
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  assert(await visible('#workbench #garden-controls'));
  assert(await visible('#next-day'));
  assert(await visible('#live-clock'));
  assert(await visible('#pot-picker'));
  assert(await visible('#window-summary'));
  assert(await visible('#panel-nursery'));
  assert.equal(await page.locator('#note-input').inputValue(),'窗口边的便条');
  assert.equal((await read()).revision,revision,'switching modes is local to the interface');
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  const daylight=await lamp();
  await page.locator('#window-period').selectOption('night');
  assert.notDeepEqual(await lamp(),daylight);
  await page.locator('#window-summary').click();
  await page.screenshot({path:path.join(scratch,'developer-night.png'),fullPage:true});

  await page.reload();
  await page.waitForSelector('#window-summary');
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  await toggle.click();
  await page.waitForSelector('body[data-ui="play"]');
  await tab('水培').click();
  await page.getByLabel('要订购的花盆').selectOption('celadon');
  await page.getByRole('button',{name:'订盆',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#feedback').textContent.includes('订了青釉盆'));
  assert((await read()).deliveries.some(item=>item.kind==='celadon' && item.eta===initial.day+1));
  await enterDeveloperMode(page);
  await page.getByRole('button',{name:/过一天/}).click();
  await page.waitForFunction(()=>document.querySelector('#day').textContent.includes('第 8 天'));
  const parcel=(await read()).deliveries.find(item=>item.kind==='celadon');
  await page.locator(`[data-parcel-id="${parcel.id}"]`).click();
  await page.waitForFunction(()=>document.querySelector('#feedback').textContent.includes('青釉盆'));
  assert((await read()).pots.some(item=>item.kind==='celadon'));

  client=new Client({name:'catalog-test',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(cwd,'mcp.mjs')],env,stderr:'inherit'}));
  const inspect=await client.callTool({name:'inspect_garden',arguments:{}});
  assert(!inspect.isError);
  assert.equal(inspect.structuredContent.catalog.filter(item=>item.small).length,10);
  const direct=await client.callTool({name:'tend_garden',arguments:{action:'order_pot',seedlingId:'seed-1',kind:'charcoal'}});
  assert(direct.isError && direct.structuredContent.error.includes('每支存活的生根苗'),'MCP accepts the new kind and applies the shared seed ordering rule');

  await toggle.click();
  await page.waitForSelector('body[data-ui="play"]');
  await page.setViewportSize({width:360,height:800});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert(await visible('#dev-toggle'));
  await page.screenshot({path:path.join(scratch,'mobile.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  console.log(`Verified ten distinct small pots, delivery and MCP compatibility, player/developer layout and persistence, lantern states and mobile layout.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  server.kill();
}
