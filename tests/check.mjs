import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { vinePose } from '../game/pixel.js';

const require = createRequire(import.meta.url);
const { chromium } = require('../node_modules/playwright-core');
const { createGarden, changeGarden, readGarden } = require('../game/garden.cjs');
const root = path.resolve('game');
const scratch = fs.mkdtempSync(path.resolve('work/trial-test-'));
const env = { ...process.env, SWEET_POTATO_TRIAL_PORT: '43872', SWEET_POTATO_TRIAL_SAVE: path.join(scratch, 'tested-garden.json') };
const url = 'http://127.0.0.1:43872';
const processServer = spawn(process.execPath, ['server.cjs'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
const sleep = delay => new Promise(resolve => setTimeout(resolve, delay));
let browser, client;

const read = () => fetch(`${url}/api/garden`).then(response => response.json());

function rules() {
  let game = createGarden();
  function step(action, args = {}) { const result = changeGarden(game, { ...args, action }, '玩家'); game = result.garden; return result.message; }
  step('open_starter');
  step('plant_starter', { potId: 'pot-1' });
  function viableCut() {
    for (let i = 0; i < 8; i++) {
      const candidate = readGarden(game).pots[0].cuts.find(item => item.count === 2);
      if (candidate) return candidate.nodeId;
      if (game.pots[0].plant.water < 36) step('water', { potId: 'pot-1' });
      step('next_day');
    }
    assert.fail('the vine should regrow a viable branch');
  }
  for (let i = 0; i < 3; i++) {
    step('cut', { potId: 'pot-1', nodeId: viableCut() });
    assert.equal(game.cuttings.length,1,'a usable cutting is retained with a free nursery slot');
    step('put_in_basket',{cuttingId:game.cuttings[0].id});
    assert.equal(game.nursery.length,i+1);
  }
  assert.equal(game.nursery.length, 3);
  assert.match(step('cut', { potId: 'pot-1', nodeId: viableCut() }), /已丢弃/);
  assert.equal(game.cuttings.length, 0);
  assert.throws(() => changeGarden(game, { action: 'next_day', revision: 0 }, 'AI'), /刚有新变化/);
}

try {
  rules();
  await new Promise((resolve, reject) => { processServer.stdout.once('data', resolve); processServer.once('error', reject); processServer.once('exit', reject); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 880 } });
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const click = name => page.getByRole('button', { name, exact: typeof name === 'string' }).first().click();
  const waitText = (selector, text) => page.waitForFunction(([needle, expected]) => document.querySelector(needle).textContent.includes(expected), [selector, text]);
  const clickScene = async (x, y) => {
    const box = await page.locator('#scene').boundingBox();
    await page.mouse.click(box.x + x * box.width / 384, box.y + y * box.height / 206);
  };
  const clickSelectedPot = async () => {
    const id=await page.locator('#pot-picker').inputValue();
    const pot=(await read()).pots.find(item=>item.id===id);
    assert(Number.isFinite(pot.deskX));
    await clickScene(pot.deskX,168);
  };
  const chooseTool = async name => {
    const tool = page.getByRole('button', { name, exact: true });
    if (await tool.getAttribute('aria-pressed') !== 'true') await tool.click();
  };
  const day = async () => { const previous = (await read()).day; await click(/过一天/); await waitText('#day', `第 ${previous + 1} 天`); };
  await page.goto(url);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await page.locator('#window-summary').click();
  await page.locator('#window-period').selectOption('day');
  await page.locator('#window-summary').click();
  await page.evaluate(() => {
    const prototype = CanvasRenderingContext2D.prototype;
    const drawImage = prototype.drawImage;
    window.starterDraw = { tuberWidths: [], leafWidths: [] };
    prototype.drawImage = function(image, ...args) {
      if (image instanceof HTMLImageElement && image.src.endsWith('/room-art/starter-sprout.png') && args.length === 8) {
        window.starterDraw.tuberWidths.push(args[6]);
      }
      if (image instanceof HTMLCanvasElement && image.width === 27 && image.height === 22 && args.length === 4) {
        window.starterDraw.leafWidths.push(args[2]);
      }
      return drawImage.call(this, image, ...args);
    };
    window.restoreStarterDraw = () => { prototype.drawImage = drawImage; };
  });
  await click('打开包裹');
  await waitText('#feedback', '获得了一颗发芽');
  await sleep(800);
  const reveal = await page.evaluate(() => window.starterDraw);
  assert(reveal.tuberWidths.length > 0 && reveal.tuberWidths.every(width => width === 24), 'the unpacked starter uses the small generated tuber');
  assert.deepEqual([...new Set(reveal.leafWidths)].sort(), [17 * .35, 17 * .47]);
  await page.locator('#scene').screenshot({ path: path.join(scratch, 'opening-scene.png') });
  await page.screenshot({ path: path.join(scratch, 'opening.png') });
  await click('种进这个盆');
  await waitText('#feedback', '种进了');
  await page.waitForFunction(() => window.starterDraw.tuberWidths.some(width => width < 24));
  await page.evaluate(() => window.restoreStarterDraw());
  await day(); await day(); await day(); await day();
  const beforeWater = (await read()).pots[0].plant.water;
  await clickSelectedPot();
  await waitText('#feedback', '浇了普通水');
  assert((await read()).pots[0].plant.water > beforeWater, 'clicking the pot waters directly');
  await sleep(670);
  await chooseTool('筷子');
  const beforeSoil = (await read()).pots[0].plant.compaction;
  const still = await page.locator('#scene').evaluate(canvas => canvas.toDataURL());
  await clickSelectedPot();
  await waitText('#feedback', '松开了表土');
  await page.waitForFunction(previous => document.querySelector('#scene').toDataURL() !== previous, still);
  assert((await read()).pots[0].plant.compaction < beforeSoil, 'clicking with chopsticks loosens the soil and animates');
  await click('剪刀');
  const pot = (await read()).pots[0];
  const viable = pot.cuts.find(item => item.count === 2);
  assert(viable, 'there is a viable unbranched two-node cutting');
  const joint = vinePose(pot).get(viable.nodeId);
  const beforeCut = (await read()).revision;
  await clickScene(joint.x, joint.y);
  await waitText('#scene-actions', '再点同一处');
  assert.equal((await read()).revision, beforeCut, 'the first scissors click previews without cutting');
  await clickScene(joint.x, joint.y);
  await click(/捡起 .* 节藤/);
  await waitText('#capacity', '1 / 3');

  client = new Client({ name: 'trial-verification', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'mcp.mjs')], env, stderr: 'inherit' }));
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), ['inspect_garden', 'read_garden_notes', 'tend_garden']);
  const seen = await client.callTool({ name: 'inspect_garden', arguments: {} });
  assert.equal(seen.structuredContent.nursery.length, 1);
  const ai = async (action, args = {}) => {
    const response = await client.callTool({ name: 'tend_garden', arguments: { action, ...args } });
    assert(!response.isError, JSON.stringify(response));
    return response.structuredContent;
  };
  await ai('next_day', { revision: seen.structuredContent.revision });
  await waitText('#nursery', '已长出白根');
  await ai('post_note', { text: '藤苗已生出白根，可以给它订大陶盆。' });
  await waitText('#note-count', '1');
  assert.equal((await client.callTool({ name: 'read_garden_notes', arguments: {} })).structuredContent.notes[0].actor, 'AI');
  await sleep(500);
  await page.screenshot({ path: path.join(scratch, 'first-pot.png') });
  await click('订盆');
  const arrival = (await read()).day + 1;
  await waitText('#arrivals', `第 ${arrival} 天到货`);
  await day();
  await click('拆开花盆包裹');
  await click('移栽');
  await waitText('#scene-subtitle', '大陶盆');
  await waitText('#capacity', '0 / 3');
  await page.reload();
  const planter = (await read()).pots.find(item => item.kind === 'harvest');
  await page.locator('#pot-picker').selectOption(planter.id);
  await click('看盆内');
  assert.equal(await page.locator('#soil-view').getAttribute('aria-pressed'), 'true');
  assert(await page.locator('#growth-time progress').isVisible());
  for (let i = 0; i < 20; i++) {
    const live = (await read()).pots.find(item => item.id === planter.id).plant;
    if (live.crop >= 100) break;
    if (live.water < 40) {
      await chooseTool(live.nutrients < 43 ? '肥料水' : '普通水');
      await clickSelectedPot();
      await waitText('#feedback', '浇了');
    }
    if (live.compaction > 38) {
      await chooseTool('筷子');
      await clickSelectedPot();
      await waitText('#feedback', '松开');
    }
    await day();
  }
  assert.equal((await read()).pots.find(item => item.id === planter.id).plant.crop, 100);
  await page.screenshot({ path: path.join(scratch, 'harvest-ready.png') });
  await click('小铲子');
  const beforeHarvest = (await read()).revision;
  await clickSelectedPot();
  await waitText('#scene-actions', '再点盆一次，挖出红薯');
  assert.equal((await read()).revision, beforeHarvest, 'the first shovel click previews without clearing');
  await clickSelectedPot();
  await waitText('#feedback', '泡沫箱');
  assert.equal(await page.locator('#produce').isVisible(),false,'the harvest stays hidden in the closed box');
  const potatoes = (await read()).harvest.length;
  assert(potatoes >= 2);
  await clickScene(338, 169);
  await waitText('#produce','红薯');
  for(let i=0;i<3;i++) await day();
  await click(/^发芽红薯 · \d+ 克$/);
  await waitText('#feedback', '自己收获');
  assert.equal((await read()).harvest.length, potatoes - 1);
  await page.setViewportSize({ width: 360, height: 780 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits narrow screens');
  await page.screenshot({ path: path.join(scratch, 'mobile.png') });
  assert.deepEqual(errors, []);
  assert(fs.existsSync(env.SWEET_POTATO_TRIAL_SAVE), 'local save persisted');
  console.log(`Verified full browser + MCP loop, nursery capacity and excess discard, reload persistence, and mobile sizing.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  processServer.kill();
}
