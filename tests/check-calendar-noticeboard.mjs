import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { windowState, noteBoardBounds } from '../game/pixel.js';
import { enterDeveloperMode } from './helpers/developer-mode.mjs';

for (const [month,expected] of [[0,3],[1,3],[2,0],[4,0],[5,1],[7,1],[8,2],[10,2],[11,3]]) {
  const date=new Date(2026,month,1,12);
  assert.equal(windowState(1,{},date).season,expected);
  assert.equal(windowState(801,{},date).season,expected);
}

const scratch=fs.mkdtempSync(path.resolve('work/calendar-board-'));
const cwd=path.resolve('game');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:'43904',SWEET_POTATO_TRIAL_SAVE:path.join(scratch,'garden.json')};
const server=spawn(process.execPath,['server.cjs'],{cwd,env,stdio:['ignore','pipe','inherit']});
let browser,client;
try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:920},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-08-31T23:59:55+08:00')});
  await page.goto('http://127.0.0.1:43904/');
  await page.waitForSelector('#garden[aria-busy="false"]');
  const scene=page.locator('#scene');
  assert.equal(await scene.getAttribute('data-season'),'1');
  await page.clock.runFor(16000);
  assert.equal(await scene.getAttribute('data-season'),'2');
  assert.equal(await page.locator('#day').textContent(),'第 1 天');

  await page.clock.setSystemTime(new Date('2026-09-01T12:00:00+08:00'));
  const toggle=page.getByRole('button',{name:'开发者模式'});
  await enterDeveloperMode(page);
  assert.match(await page.locator('#window-calendar').textContent(),/2026 年 9 月 1 日/);
  await page.locator('#window-summary').click();
  await page.locator('#window-season').selectOption('0');
  assert.equal(await scene.getAttribute('data-season'),'0');
  await toggle.click();
  await page.waitForSelector('body[data-ui="play"]');
  assert.equal(await scene.getAttribute('data-season'),'2');

  const board=page.getByRole('button',{name:'打开墙上留言板'});
  const boardPixels=()=>scene.evaluate((canvas,[x,y,w,h])=>
    Array.from(canvas.getContext('2d').getImageData(x*2,y*2,w*2,h*2).data),noteBoardBounds);
  const empty=await boardPixels();
  await board.click();
  assert.equal(await board.getAttribute('aria-expanded'),'true');
  assert.equal(await page.getByRole('tab',{name:'留言'}).getAttribute('aria-selected'),'true');
  await page.getByText('还没有便条。',{exact:true}).waitFor();
  await page.locator('#note-input').fill('我今天给水培篮补了水。');
  await page.getByRole('button',{name:'留下便条'}).click();
  await page.locator('.note-card').getByText('我今天给水培篮补了水。',{exact:true}).waitFor();
  assert.notDeepEqual(await boardPixels(),empty,'posting draws a paper note');
  const oneNote=await boardPixels();

  client=new Client({name:'calendar-board-test',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(cwd,'mcp.mjs')],env}));
  const testimony='白根长出来了，明天可以准备空盆。';
  const posted=await client.callTool({name:'tend_garden',arguments:{action:'post_note',text:testimony}});
  assert(!posted.isError);
  await page.locator('.note-card.note-ai').getByText(testimony,{exact:true}).waitFor();
  assert.notDeepEqual(await boardPixels(),oneNote,'MCP notes also appear on the wall');
  assert.equal(await page.locator('#note-count').textContent(),'2');
  await page.clock.setSystemTime(new Date('2026-12-10T12:00:00+08:00'));
  await page.clock.runFor(16000);
  assert.equal(await scene.getAttribute('data-season'),'3');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:path.join(scratch,'noticeboard.png'),fullPage:true});
  await page.setViewportSize({width:375,height:820});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await enterDeveloperMode(page);
  await board.click();
  await page.locator('.note-card.note-ai').getByText(testimony,{exact:true}).waitFor();
  assert.equal(await board.getAttribute('aria-expanded'),'true');
  const twoPapers=await boardPixels();
  const aiCard=page.locator('.note-card.note-ai').filter({hasText:testimony});
  await aiCard.getByRole('button',{name:'删除便条'}).click();
  await aiCard.waitFor({state:'detached'});
  assert.equal(await page.locator('#note-count').textContent(),'1');
  assert.notDeepEqual(await boardPixels(),twoPapers,'a deleted note disappears from the wall');
  const onePaper=await boardPixels();

  const remaining=await client.callTool({name:'read_garden_notes'});
  assert(!remaining.isError);
  assert.deepEqual(remaining.structuredContent.notes.map(note=>note.text),['我今天给水培篮补了水。']);
  const [playerNote]=remaining.structuredContent.notes;
  const deleted=await client.callTool({name:'tend_garden',arguments:{action:'delete_note',noteId:playerNote.id}});
  assert(!deleted.isError,JSON.stringify(deleted.structuredContent));
  await page.clock.runFor(2000);
  await page.getByText('还没有便条。',{exact:true}).waitFor();
  assert.equal(await page.locator('#note-count').textContent(),'0');
  assert.notDeepEqual(await boardPixels(),onePaper,'an MCP deletion also refreshes the wall');
  const duplicate=await client.callTool({name:'tend_garden',arguments:{action:'delete_note',noteId:playerNote.id}});
  assert(duplicate.isError);
  assert.deepEqual(JSON.parse(fs.readFileSync(env.SWEET_POTATO_TRIAL_SAVE,'utf8')).notes,[]);
  await page.reload();
  await page.waitForSelector('#garden[aria-busy="false"]');
  await board.click();
  await page.getByText('还没有便条。',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log(`Verified calendar changes and shared notes, including deletion by the player and MCP, wall updates and save persistence.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  server.kill();
}
