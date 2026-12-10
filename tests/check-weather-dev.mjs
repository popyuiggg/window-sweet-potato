import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { windowState } from '../game/pixel.js';
import { enterDeveloperMode } from './helpers/developer-mode.mjs';

let winters=0, frostNights=0, hearts=0, rareNight, ordinaryFrost;
const weathers=new Set();
const windowAt=date=>windowState(1,{},date);
for (let year=2026;year<2066;year++) {
  for (let month=0;month<12;month++) {
    for (let date=1;date<=new Date(year,month+1,0).getDate();date++) {
      const night=new Date(year,month,date,23);
      const state=windowAt(night);
      weathers.add(state.weather);
      if (state.season!==3) { assert(!state.ice && !state.heart); continue; }
      winters++;
      frostNights+=Number(state.ice);
      hearts+=Number(state.heart);
      if (state.heart) rareNight ??= night;
      else if (state.ice) ordinaryFrost ??= night;
    }
  }
}
assert.deepEqual(weathers,new Set(['clear','cloudy','overcast','fog','rain','snow','wind']));
assert(frostNights/winters>.22 && frostNights/winters<.44);
assert(hearts>0 && hearts/winters<.01);
function localISO(date,hour=date.getHours()) {
  const pad=value=>String(value).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(hour)}:00:00+08:00`;
}
assert.equal(windowAt(new Date(rareNight.getFullYear(),rareNight.getMonth(),rareNight.getDate(),12)).heart,false);
const nextMorning=new Date(rareNight);
nextMorning.setHours(26);
assert.equal(windowAt(nextMorning).heart,true,'one night remains stable across midnight');
assert.equal(windowState(999,{},rareNight).heart,true);

const require=createRequire(import.meta.url);
const {createGarden,changeGarden}=require('../game/garden.cjs');
const opened=changeGarden(createGarden(),{action:'open_starter'},'玩家').garden;
const fixture=changeGarden(opened,{action:'plant_starter',potId:'pot-1'},'玩家').garden;
fixture.lampLit=false;
const scratch=fs.mkdtempSync(path.resolve('work/weather-dev-'));
const save=path.join(scratch,'garden.json');
fs.writeFileSync(save,JSON.stringify(fixture));
const origin='http://127.0.0.1:43906';
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43906',SWEET_POTATO_TRIAL_SAVE:save};
const server=spawn(process.execPath,['server.cjs'],{cwd:path.resolve('game'),env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:930},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-06-15T12:00:00+08:00')});
  await page.goto(origin);
  await page.waitForSelector('#garden[aria-busy="false"]');
  const scene=page.locator('#scene');
  const toggle=page.locator('.game-footer #dev-toggle');
  const confirm=page.locator('#dev-confirm');
  await toggle.click();
  for (const step of [1,2]) {
    assert.match(await page.locator('#dev-progress').textContent(),new RegExp(`第 ${step} 次`));
    await confirm.click();
    assert.equal(await page.locator('body').getAttribute('data-ui'),'play');
  }
  await page.locator('#dev-cancel').click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  await enterDeveloperMode(page);
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-weather').selectOption('clear');
  const pixels=(x,y,w=20,h=20)=>scene.evaluate((canvas,[x,y,w,h])=>
    Array.from(canvas.getContext('2d').getImageData(x*2,y*2,w*2,h*2).data),[x,y,w,h]);
  const luma=data=>data.reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722,0][index%4],0)/(data.length/4);
  const windows=new Set();
  const roomLight={};
  for (const weather of weathers) {
    await page.locator('#window-weather').selectOption(weather);
    assert.equal(await scene.getAttribute('data-weather'),weather);
    windows.add((await pixels(57,70)).join(','));
    roomLight[weather]=luma(await pixels(209,108));
    await scene.screenshot({path:path.join(scratch,`${weather}-day.png`)});
  }
  assert.equal(windows.size,weathers.size,'every weather has a distinct composition');
  assert(roomLight.clear>roomLight.cloudy && roomLight.cloudy>roomLight.overcast);
  assert(roomLight.snow>roomLight.rain && roomLight.clear>roomLight.fog);
  await page.locator('#window-weather').selectOption('rain');
  await page.locator('#window-summary').click();
  await page.screenshot({path:path.join(scratch,'rain.png'),fullPage:true});
  await page.emulateMedia({reducedMotion:'no-preference'});
  const rain=await pixels(57,70);
  const indoors=await pixels(209,108);
  await page.clock.runFor(540);
  assert.notDeepEqual(await pixels(57,70),rain,'rain moves on a paused game clock');
  assert.deepEqual(await pixels(209,108),indoors,'animated weather stays outside the window');
  await page.locator('#window-summary').click();
  for (const condition of ['cloudy','fog','wind','snow']) {
    await page.locator('#window-weather').selectOption(condition);
    const start=await pixels(37,25,100,96);
    await page.clock.runFor(720);
    assert.notDeepEqual(await pixels(37,25,100,96),start,`${condition} animates outside the window`);
  }
  await page.emulateMedia({reducedMotion:'reduce'});

  await page.locator('#window-season').selectOption('3');
  await page.locator('#window-period').selectOption('night');
  await page.locator('#window-weather').selectOption('snow');
  await toggle.click();
  await page.waitForSelector('body[data-ui="play"]');
  const automatic=windowAt(new Date(2026,5,15,12));
  assert.equal(await scene.getAttribute('data-season'),String(automatic.season));
  assert.equal(await scene.getAttribute('data-period'),automatic.period);
  assert.equal(await scene.getAttribute('data-weather'),automatic.weather);
  for (const name of ['season','period','weather']) assert.equal(await page.locator(`#window-${name}`).inputValue(),'');
  assert.equal((await fetch(origin+'/api/garden').then(response=>response.json())).clock.running,true);

  for (const [date,expected] of [[ordinaryFrost,'ice'],[rareNight,'heart']]) {
    await page.clock.setSystemTime(new Date(localISO(date)));
    await page.reload();
    await page.waitForSelector('#garden[aria-busy="false"]');
    assert.equal(await scene.getAttribute('data-frost'),expected);
    await scene.screenshot({path:path.join(scratch,`${expected}.png`)});
  }
  assert.deepEqual(errors,[]);
  console.log(`Verified seven weather views, moving outdoor layers, indoor daylight, developer mode and ${hearts} rare hearts in ${winters} winter nights.\n${scratch}`);
} finally {
  if (browser) await browser.close();
  server.kill();
}
