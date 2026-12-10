import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { enterDeveloperMode } from './helpers/developer-mode.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('../node_modules/playwright-core');
const { createGarden, changeGarden, readGarden } = require('../game/garden.cjs');
const act = (garden, action, params = {}) => changeGarden(garden, { action, ...params }, '玩家').garden;
let donor = act(act(createGarden(), 'open_starter'), 'plant_starter', { potId: 'pot-1' });
for (let i = 0; i < 6; i++) donor = act(donor, 'next_day');
const { nodeId } = readGarden(donor).pots[0].cuts.find(cut => cut.count === 2);
const cutting = act(donor, 'cut', { potId: 'pot-1', nodeId }).cuttings[0];
const fixture = act(createGarden(), 'open_starter');
fixture.day = donor.day;
fixture.cuttings = [{ ...cutting, id: 'first-cut' }, { ...structuredClone(cutting), id: 'second-cut' }];
fixture.pots.push({ id: 'center-pot', kind: 'painted', plant: null }, { id: 'right-pot', kind: 'porcelain', plant: null });
fixture.desk = [{ potId: 'pot-1', x: 130 }, { potId: 'center-pot', x: 193 }, { potId: 'right-pot', x: 257 }];

const port = '43897';
const origin = `http://127.0.0.1:${port}`;
const scratch = fs.mkdtempSync(path.resolve('work/transfers-'));
const save = path.join(scratch, 'garden.json');
fs.writeFileSync(save, JSON.stringify(fixture));
const env = { ...process.env, SWEET_POTATO_TRIAL_PORT: port, SWEET_POTATO_TRIAL_SAVE: save };
const server = spawn(process.execPath, ['server.cjs'], { cwd: path.resolve('game'), env, stdio: ['ignore', 'pipe', 'inherit'] });
let browser, client;
try {
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('exit', reject); });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 870 }, reducedMotion: 'reduce', hasTouch: true });
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer', 'true'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const scene = page.locator('#scene');
  const feedback = text => page.waitForFunction(value => document.querySelector('#feedback').textContent.includes(value), text);
  const byName = name => page.getByRole('button', { name, exact: true });
  const read = () => fetch(origin + '/api/garden').then(response => response.json());
  async function xy(x, y) {
    const { x: left, y: top, width, height } = await scene.boundingBox();
    return [left + x * width / 384, top + y * height / 206];
  }
  async function starterPoint() {
    const { x, y } = await page.evaluate(async garden => {
      const { stackLayout } = await import('/pixel.js');
      return stackLayout(garden).find(box => box.id === 'starter-box');
    }, await read());
    return xy(x, y - 52);
  }
  async function vinePoint(collection, index) {
    const { x, y } = await page.evaluate(async ({ garden, collection, index }) => {
      const { detachedLayout } = await import('/pixel.js');
      const inWater = collection === 'nursery';
      return detachedLayout(garden[collection][index], inWater ? 44 + index * 7 : 94 + index * 48,
        inWater ? 142 : 185 + index * 4, inWater, index, garden.day).at(-1);
    }, { garden: await read(), collection, index });
    return xy(x, y);
  }
  async function dragTo(from, to, over = true) {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 10 });
    await page.locator('.seed-ghost').waitFor();
    if (over) await page.waitForFunction(() => document.querySelector('#scene').classList.contains('drop-over'));
    await page.mouse.up();
    await page.locator('.seed-ghost').waitFor({ state: 'detached' });
  }
  async function openScene() {
    await page.goto(origin);
    await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
    await page.locator('#window-summary').click();
    await page.locator('#window-period').selectOption('day');
    await page.locator('#window-summary').click();
  }
  async function resetTrial() {
    const response = await fetch(origin + '/api/reset', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmations: 3, revision: (await read()).revision }),
    });
    assert(response.ok);
    await openScene();
    await byName('打开包裹').click();
    await feedback('获得了一颗发芽');
  }

  await openScene();
  await page.getByLabel('选择花盆').selectOption('center-pot');
  const beforeStarter = await read();
  await page.mouse.click(...await starterPoint());
  await feedback('双击');
  assert.equal((await read()).revision, beforeStarter.revision);
  await page.mouse.dblclick(...await starterPoint());
  await feedback('种进了');
  assert((await read()).pots.find(pot => pot.id === 'center-pot').plant);
  await scene.screenshot({ path: path.join(scratch, 'pot-focus.png') });
  await page.mouse.click(...await xy(209, 100));
  assert.equal(await page.getByLabel('选择花盆').inputValue(), '');

  await page.mouse.dblclick(...await vinePoint('cuttings', 1));
  await feedback('把藤段放进了水培篮');
  assert.deepEqual((await read()).cuttings.map(item => item.id), ['first-cut']);
  await dragTo(await vinePoint('cuttings', 0), await xy(51, 160));
  await page.waitForFunction(() => document.querySelector('#capacity').textContent === '2 / 3');
  const nursery = await read();
  assert.equal(nursery.cuttings.length, 0);
  await page.waitForTimeout(180);
  await page.mouse.dblclick(...await vinePoint('nursery', 0));
  await feedback('等这段藤长出白根');
  assert.equal((await read()).revision, nursery.revision, 'clicking unrooted foliage neither waters nor transplants');
  await page.mouse.click(...await xy(51, 153));
  await feedback('给水培篮添了普通水');
  for (let day = 0; day < 3 && (await read()).nursery.some(seed => seed.roots < 100); day++) {
    await byName('过一天').click();
    await page.waitForFunction(previous => !document.querySelector('#day').textContent.includes(`第 ${previous} 天`), fixture.day + day);
  }
  assert((await read()).nursery.every(seed => seed.roots >= 100));
  await page.mouse.dblclick(...await vinePoint('nursery', 0));
  await feedback('移栽到了素面陶盆');
  assert((await read()).pots.find(pot => pot.id === 'pot-1').plant);
  await dragTo(await vinePoint('nursery', 0), await xy(257, 164));
  await feedback('移栽到了白瓷盆');
  assert((await read()).pots.find(pot => pot.id === 'right-pot').plant);
  assert.equal((await read()).nursery.length, 0);

  await page.setViewportSize({ width: 380, height: 840 });
  await resetTrial();
  const starter = await starterPoint();
  await dragTo(starter, await xy(260, 99), false);
  assert.equal((await read()).starter, 'held');
  await page.mouse.move(...starter);
  await page.mouse.down();
  await page.mouse.move(...await xy(180, 164), {steps:10});
  await page.locator('.seed-ghost').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.seed-ghost').waitFor({state:'detached'});
  await page.mouse.up();
  assert.equal((await read()).starter,'held');
  await dragTo(starter, await xy(180, 164));
  await feedback('种进了');
  assert.equal((await read()).starter, 'used');
  await resetTrial();
  await byName('开发者模式').click();
  await page.waitForSelector('body[data-ui="play"]');
  await scene.scrollIntoViewIfNeeded();
  const tap = await starterPoint();
  await page.touchscreen.tap(...tap);
  await page.touchscreen.tap(...tap);
  await feedback('种进了');
  assert.equal((await read()).starter, 'used');
  assert.equal((await read()).clock.running,true);
  await page.waitForFunction(async ()=>(await fetch('/api/garden').then(response=>response.json())).clock.elapsed>0);
  assert.equal(await page.locator('#paused-status').isVisible(),false);
  await enterDeveloperMode(page);
  await byName('暂停自然时间').click();
  await feedback('自然时间已暂停');
  await byName('开发者模式').click();
  await page.waitForSelector('body[data-ui="play"]');
  assert.equal((await read()).clock.running,true);
  assert.equal(await page.locator('#paused-status').isVisible(),false);
  assert.equal(await page.locator('#live-clock').isVisible(),false);
  await page.screenshot({path:path.join(scratch,'player-mobile.png')});
  await enterDeveloperMode(page);
  await resetTrial();
  client=new Client({name:'verify-clock-parity',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('game/mcp.mjs')],env}));
  const result=await client.callTool({name:'tend_garden',arguments:{action:'plant_starter',potId:'pot-1',revision:(await read()).revision}});
  assert(!result.isError && result.structuredContent.garden.clock.running);
  assert.deepEqual(errors, []);
  console.log(`Verified all transfer gestures, default targets, immature seedlings, touch input, Escape, and the clock in player mode and MCP.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  server.kill();
}
