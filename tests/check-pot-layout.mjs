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
const {leafSenescenceDays}=require('../game/leaf-development.cjs');
const cwd=path.resolve('game');
const scratch=fs.mkdtempSync(path.resolve('work/pot-layout-'));
const save=path.join(scratch,'garden.json');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43887',SWEET_POTATO_TRIAL_SAVE:save};
const origin='http://127.0.0.1:43887';
const apply=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家').garden;
let initial=apply(apply(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
initial.day=14;
initial.pots[0].plant.nodes[1].yellowSince=initial.day+1-leafSenescenceDays;
for (let i=2;i<6;i++) initial.pots.push({id:`test-${i}`,kind:i%2?'clay':'painted',plant:null});
initial.deliveries.push({id:'big-delivery',kind:'harvest',eta:14,opened:false});
const allSmall=['test-2','test-3','test-4'].reduce((garden,potId)=>apply(garden,'place_pot',{potId}),initial);
assert.equal(readGarden(allSmall).deskCapacity,4);
assert.throws(()=>apply(allSmall,'place_pot',{potId:'test-5'}),/桌面已满/);
assert.throws(()=>apply(allSmall,'store_pot',{potId:'pot-1'}),/空盆/);
assert.throws(()=>apply(allSmall,'move_pot',{potId:'pot-1',x:'outside'}),/落点/);
const legacy=structuredClone(allSmall);
delete legacy.desk;
legacy.pots.push({id:'old-big',kind:'harvest',plant:structuredClone(legacy.pots[0].plant)});
const migrated=readGarden(legacy);
assert.equal(migrated.desk.length,3);
assert(migrated.desk.some(item=>item.potId==='old-big'));
assert(migrated.pots.find(item=>item.id==='old-big').plant);
assert.equal(migrated.pots.length,6);

// A layer of old leaves lying in front of the basket and the foam box.
initial.fallenLeaves.push({id:'basket-leaf',x:45,y:155,angle:0,size:1.2},
  {id:'box-bottom',x:330,y:173,angle:0,size:1.15},{id:'box-top',x:331,y:173,angle:0,size:1.15});
fs.writeFileSync(save,JSON.stringify(initial),'utf8');
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser,client;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const read=()=>fetch(origin+'/api/garden').then(result=>result.json());
  const button=name=>page.getByRole('button',{name,exact:true});
  const shown=(selector,text)=>page.waitForFunction(([sel,value])=>document.querySelector(sel)?.textContent.includes(value),[selector,text]);
  const select=id=>page.locator('#pot-picker').selectOption(id);
  const point=async (x,y)=>{
    const scene=await page.locator('#scene').boundingBox();
    return {x:scene.x+x*scene.width/384,y:scene.y+y*scene.height/206};
  };
  const click=async (x,y)=>{
    const p=await point(x,y);
    await page.mouse.click(p.x,p.y);
  };
  const potX=async id=>(await read()).pots.find(pot=>pot.id===id).deskX;
  await page.goto(origin);
  await shown('#pot-layout','1 / 4');
  await click(339,173);
  await shown('#feedback','扫掉了桌上的 1 片枯叶');
  assert.deepEqual((await read()).fallenLeaves.map(leaf=>leaf.id),['basket-leaf','box-bottom']);
  assert.equal(await page.locator('#produce').isVisible(),false);
  await click(339,173);
  await page.waitForFunction(()=>document.querySelector('#desk-actions').textContent.includes('1 片枯叶'));
  await click(54,155);
  await page.waitForFunction(()=>!document.querySelector('#desk-actions').textContent.includes('片枯叶'));
  assert.equal((await read()).fallenLeaves.length,0);

  for (const id of ['test-2','test-3','test-4']) {
    await select(id);
    await button('摆上桌').click();
    await shown('#pot-layout',`${Number(id.slice(-1))} / 4`);
  }
  await shown('#pot-layout','4 / 4');
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-summary').click();
  await page.locator('#scene').screenshot({path:path.join(scratch,'four-pots.png')});

  const moving='test-2';
  const targetId='test-4';
  await click(await potX(moving),154);
  assert.equal(await page.locator('#pot-picker').inputValue(),moving);
  const before=(await read()).desk.map(item=>item.potId);
  const from=await point(await potX(moving),154);
  const to=await point(await potX(targetId),154);
  await page.mouse.move(from.x,from.y);
  await page.mouse.down();
  await page.mouse.move(to.x,to.y,{steps:9});
  await page.waitForSelector('.pot-ghost');
  await page.mouse.up();
  await shown('#feedback','调整了');
  const after=(await read()).desk.map(item=>item.potId);
  assert.notDeepEqual(after,before);
  assert.equal(after.indexOf(moving),before.indexOf(targetId));
  await button('收起空盆').click();
  await shown('#pot-layout','3 / 4');
  assert.equal(await potX(moving),null);
  await button('摆上桌').click();
  await shown('#pot-layout','4 / 4');

  await click(337,134);
  await button('取出花盆').click();
  await shown('#feedback','拆开包裹');
  const received=(await read()).pots.find(pot=>pot.kind==='harvest');
  assert(received);
  assert.equal(received.deskX,null);
  await select(received.id);
  assert.equal(await page.getByLabel('换下第 2 只盆').count(),1);
  const replace=(await read()).desk.filter(item=>item.potId!=='pot-1');
  await page.getByLabel('换下第 1 只盆').selectOption(replace[0].potId);
  await page.getByLabel('换下第 2 只盆').selectOption(replace[1].potId);
  await button('换上桌').click();
  await shown('#pot-layout','3 / 3');
  const largeDesk=await read();
  assert(largeDesk.pots.find(pot=>pot.id===received.id).deskX);
  assert(largeDesk.pots[0].plant);
  assert.equal(largeDesk.pots.length,6);
  await page.locator('#scene').screenshot({path:path.join(scratch,'three-pots.png')});
  await page.reload();
  await shown('#pot-layout','3 / 3');
  assert.deepEqual((await read()).desk,largeDesk.desk);

  client=new Client({name:'layout-test',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(cwd,'mcp.mjs')],env,stderr:'inherit'}));
  const run=async (action,params={})=>{
    const result=await client.callTool({name:'tend_garden',arguments:{action,...params}});
    assert(!result.isError,JSON.stringify(result));
    return result.structuredContent.garden;
  };
  const originalX=await potX('pot-1');
  await run('store_pot',{potId:received.id});
  const moved=await run('move_pot',{potId:'pot-1',x:118});
  assert.notEqual(moved.pots[0].deskX,originalX);
  assert.equal(moved.deskCapacity,4);
  await shown('#pot-layout','2 / 4');
  await page.getByRole('button',{name:/过一天/}).click();
  await shown('#feedback','枯叶落在桌上');
  const leaves=(await read()).fallenLeaves;
  const fallen=leaves.find(leaf=>leaf.potId==='pot-1');
  assert(fallen);
  assert(Math.abs(fallen.fromX-moved.pots[0].deskX)<28);
  assert(fallen.y>=fallen.fromY);
  assert(Math.abs(fallen.x-fallen.fromX)<=150);
  assert(!Object.hasOwn(fallen,'rank'));
  assert.deepEqual(errors,[]);
  console.log(`Verified focused pots, four and three pot limits, second-press drag sorting, storage and replacement, MCP parity, persisted positions, natural leaf origins and leaf overlap.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  server.kill();
}
