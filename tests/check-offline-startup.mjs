import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {chromium} from 'playwright-core';

const require=createRequire(import.meta.url);
const {createGarden,changeGarden}=require('../game/garden.cjs');
const {dataDirectory,servicePaths}=require('../game/service-config.cjs');
const {offlineSeconds,replayOffline}=require('../game/service-lifecycle.cjs');
const hour=3600;
const now=Date.now();
const act=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家',now).garden;
const initial=act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1',running:true});
const fixture={...initial,savedAt:now-(48+5)*hour*1000,
  clock:{...initial.clock,elapsed:22*hour},
  deliveries:[{id:'parcel-offline',eta:initial.day+1,kind:'clay',opened:false}],
};
const expected=await replayOffline(fixture,now);
assert.equal(expected.day,4);
assert.equal(expected.clock.elapsed,3*hour);
assert.equal(expected.log.filter(entry=>entry.message.includes('到了 1 个包裹')).length,1);
const paused={...fixture,clock:{...fixture.clock,running:false}};
assert.equal(await replayOffline(paused,now),paused);
assert.equal(offlineSeconds({...fixture,savedAt:now+1000},now),0);
assert.equal(offlineSeconds(initial,now),0);
const home=path.resolve('work/platform-profile');
assert.equal(dataDirectory('linux',{},home),path.join(home,'.local','share','SweetPotatoTrial'));
assert.equal(dataDirectory('darwin',{},home),path.join(home,'Library','Application Support','SweetPotatoTrial'));
assert.equal(dataDirectory('win32',{LOCALAPPDATA:home}),path.join(home,'SweetPotatoTrial'));
if (process.platform==='darwin') {
  const source=path.resolve('game');
  assert.equal(servicePaths(source,{}).dataDir,dataDirectory());
  assert.equal(servicePaths(source,{}).legacyDirectory,source);
  const custom=path.join(home,'custom');
  assert.equal(servicePaths(source,{SWEET_POTATO_TRIAL_DATA_DIR:custom}).dataDir,custom);
  assert.equal(servicePaths(source,{},custom).legacyDirectory,null);
}

const scratch=fs.mkdtempSync(path.resolve('work/offline-startup-'));
const save=path.join(scratch,'garden.json');
const origin='http://127.0.0.1:43911';
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43911',SWEET_POTATO_TRIAL_SAVE:save};
fs.writeFileSync(save,JSON.stringify(fixture));
const get=()=>fetch(`${origin}/api/garden`).then(response=>response.json());
const start=async ()=>{
  const service=spawn(process.execPath,['server.cjs'],{cwd:path.resolve('game'),env,stdio:['ignore','pipe','inherit']});
  await new Promise((resolve,reject)=>{service.stdout.once('data',resolve);service.once('exit',reject);});
  return service;
};
let service=await start();
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({reducedMotion:'reduce'});
  await page.goto(origin);
  await page.getByText('正在时光飞逝……',{exact:true}).waitFor({state:'visible'});
  await page.locator('#time-flight').waitFor({state:'hidden'});
  assert.equal(await page.locator('#day').textContent(),'第 4 天');
  const first=await get();
  assert.equal(first.day,4);
  assert(first.clock.elapsed>=3*hour && first.clock.elapsed<3*hour+45);
  assert.equal(first.startup.phase,'ready');
  assert.equal(first.deliveries[0].opened,false);
  const previousRevision=first.revision;
  const exited=once(service,'exit');
  service.kill();
  await exited;
  service=await start();
  const second=await get();
  assert.equal(second.day,4);
  assert.equal(second.revision,previousRevision);
  assert(second.clock.elapsed>=first.clock.elapsed && second.clock.elapsed<first.clock.elapsed+5);
  console.log(`Verified cross-platform data paths, offline replay, the time-flight screen and a restart without duplicate days.\n${scratch}`);
} finally {
  if (browser) await browser.close();
  service.kill();
}
