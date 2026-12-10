import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { windowState } from '../game/pixel.js';
import { readWeatherCondition } from '../game/graphics/window-weather.js';

const fixed=new Date(2026,11,10,12);
assert.equal(windowState(1,{},fixed,'rain').weather,'rain');
assert.equal(windowState(1,{weather:'clear'},fixed,'rain').weather,'clear');
assert.equal(windowState(1,{},fixed,'rain',true).weatherLabel,'下雨 · 大风');
for (const [text,weather] of [['晴','clear'],['阴','overcast'],['多云','cloudy'],['浓雾','fog'],['小雨','rain'],['雨夹雪','snow'],['大风','wind']]) {
  assert.equal(readWeatherCondition(text,'<3').weather,weather);
}
assert.deepEqual(readWeatherCondition('晴','小于5级'),{weather:'clear',windy:false});

const scratch=fs.mkdtempSync(path.resolve('work/daily-weather-'));
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43907',SWEET_POTATO_TRIAL_SAVE:path.join(scratch,'garden.json')};
const server=spawn(process.execPath,['server.cjs'],{cwd:path.resolve('game'),env,stdio:['ignore','pipe','inherit']});
let browser;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const context=await browser.newContext({timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const pages=await Promise.all([context.newPage(),context.newPage()]);
  const requests=[];
  let status=200;
  await context.route('https://uapis.cn/api/v1/misc/weather?*',async route=>{
    const request=route.request();
    requests.push({city:new URL(request.url()).searchParams.get('city'),auth:request.headers().authorization});
    await delay(120);
    await route.fulfill({status,headers:{'access-control-allow-origin':'*'},
      json:status===200?{city:'杭州市',weather:'小雨',wind_power:'5-6级'}:{message:'测试限流'}});
  });
  const url='http://127.0.0.1:43907/';
  const start=new Date('2026-12-10T12:00:00+08:00');
  async function statusText(page,text) {
    // A background tab's animation-frame timer can pause under the browser's test clock.
    const status=page.locator('#daily-weather-status');
    let actual='';
    for (let attempt=0;attempt<120;attempt++) {
      actual=await status.textContent();
      if (actual.includes(text)) return;
      await delay(50);
    }
    assert(actual.includes(text),`Expected ${text}, got ${actual}`);
  }
  const open=async page=>{
    await page.goto(url);
    await page.waitForSelector('#garden[aria-busy="false"]');
  };
  const choose=async (page,city)=>{
    const form=page.locator('#daily-weather');
    if (await form.getAttribute('open')===null) await form.locator('summary').click();
    await form.getByLabel('城市').fill(city);
    await form.getByRole('button',{name:'保存城市',exact:true}).click();
  };

  await Promise.all(pages.map(async page=>{
    await page.clock.install({time:start});
    await open(page);
  }));
  assert.equal(requests.length,0,'offline is the default');
  const [page]=pages;
  await page.bringToFront();
  await choose(page,'杭州市');
  await Promise.all(pages.map(page=>statusText(page,'杭州市 · 小雨')));
  assert.deepEqual(requests,[{city:'杭州市',auth:undefined}],'two tabs share one anonymous request for this city and date');
  const scene=page.locator('#scene');
  assert.equal(await scene.getAttribute('data-weather'),'rain');
  assert.equal(await scene.getAttribute('data-windy'),'true');
  await choose(page,'杭州市');
  await open(page);
  await statusText(page,'杭州市 · 小雨');
  const garden=await page.evaluate(async ()=>{
    const response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'next_day'})});
    return (await response.json()).garden;
  });
  assert.equal(garden.day,2);
  await page.waitForFunction(()=>document.querySelector('#day').textContent.includes('第 2 天'));
  assert.equal(requests.length,1,'reload, repeat saves and fast forward reuse weather');

  status=429;
  await page.clock.setSystemTime(new Date('2026-12-11T00:01:00+08:00'));
  await page.clock.runFor(2000);
  await statusText(page,'今日暂未同步');
  assert.equal(requests.length,2);
  await open(page);
  await statusText(page,'今日暂未同步');
  assert.equal(requests.length,2,'a failed lookup is also limited to one attempt that day');
  const form=page.locator('#daily-weather');
  await form.locator('summary').click();
  await form.getByRole('button',{name:'使用离线天气',exact:true}).click();
  await Promise.all(pages.map(tab=>statusText(tab,'使用离线天气。保存城市后每天查询一次。')));
  await page.clock.setSystemTime(new Date('2026-12-12T00:01:00+08:00'));
  await page.clock.runFor(2000);
  assert.equal(requests.length,2,'opting out stops the next daily request');
  console.log(`Verified one anonymous request per city and local day across tabs, reloads and fast forward, including rate limiting and opt-out.\n${scratch}`);
} finally {
  if (browser) await browser.close();
  server.kill();
}
