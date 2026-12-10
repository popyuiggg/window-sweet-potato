import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {_electron,chromium} from 'playwright-core';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';

const require=createRequire(import.meta.url);
const {createGarden,changeGarden,readGarden}=require('../game/garden.cjs');
const port=43908,origin=`http://127.0.0.1:${port}`;
fs.mkdirSync('work',{recursive:true});
const scratch=fs.mkdtempSync(path.resolve('work/desktop-window-'));
const save=path.join(scratch,'garden.json');
const profile=path.join(scratch,'desktop-profile');
const env={...process.env,SWEET_POTATO_TRIAL_PORT:String(port),SWEET_POTATO_TRIAL_SAVE:save,SWEET_POTATO_DESKTOP_DATA:profile};
const act=(garden,action,params={})=>changeGarden(garden,{action,...params},'玩家').garden;
let fixture=act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1',running:true});
for (let days=0;days<5;days++) fixture=act(fixture,'next_day');
fixture.pots.push({id:'pot-2',kind:'celadon',plant:structuredClone(fixture.pots[0].plant)});
fixture.desk=[{potId:'pot-1',x:122},{potId:'pot-2',x:226}];
assert.deepEqual(readGarden({...fixture,desktopPots:['pot-2','pot-1']}).desktopPots,['pot-2']);
fs.writeFileSync(save,JSON.stringify(fixture));

const server=spawn(process.execPath,['server.cjs'],{cwd:path.resolve('game'),env,stdio:['ignore','pipe','inherit']});
let electron,browser,client;
const launch=()=>_electron.launch({executablePath:require('electron'),args:[path.resolve('game/desktop/main.cjs')],env});
const get=()=>fetch(`${origin}/api/garden`).then(response=>response.json());
const settingsPath=path.join(profile,'window-settings.json');

async function captureWidgetMenu() {
  await electron.evaluate(({app,Menu})=>{
    const popup=Menu.prototype.popup;
    Menu.prototype.popup=function(options) {
      if (options?.window?.webContents.getURL().endsWith('/desktop/')) {
        app.testWidgetMenu=this;
        app.testMenuClosed=options.callback;
      } else return popup.call(this,options);
    };
  });
}

async function menuLabels(widget) {
  await electron.evaluate(({app})=>{ app.testWidgetMenu=null; });
  await widget.locator('#pot').click({button:'right'});
  return eventually(()=>electron.evaluate(({app})=>app.testWidgetMenu?.items.map(item=>item.label)),Boolean,'Right click opens the widget menu');
}

async function selectMenuItem(id,closeFirst=false) {
  await electron.evaluate(async ({app},[itemId,closeFirst])=>{
    const item=app.testWidgetMenu.getMenuItemById(itemId);
    if (closeFirst) app.testMenuClosed();
    item.click();
    if (!closeFirst) app.testMenuClosed();
    await new Promise(resolve=>setImmediate(resolve));
  },[id,closeFirst]);
}

async function eventually(read,accept,message) {
  let actual;
  for (let attempt=0;attempt<100;attempt++) {
    actual=await read();
    if (accept(actual)) return actual;
    await delay(100);
  }
  assert(accept(actual),message);
}

try {
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',reject);});
  electron=await launch();
  const home=await electron.firstWindow();
  await home.waitForURL(`${origin}/`,{waitUntil:'commit'}).catch(async error=>{
    const status=await home.locator('#welcome-detail').textContent({timeout:1000}).catch(()=>null);
    if (status) error.message+=`\nConnection status: ${status}`;
    throw error;
  });
  await home.locator('#garden[aria-busy="false"]').waitFor();
  assert.equal(home.url(),`${origin}/`);
  assert.equal(electron.windows().length,1);
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const web=await browser.newPage({reducedMotion:'reduce'});
  await web.goto(origin);
  await web.locator('#garden[aria-busy="false"]').waitFor();
  assert.equal(await web.locator('#desktop-pots').isHidden(),true);
  assert.equal(await web.locator('#day').textContent(),await home.locator('#day').textContent());
  assert.equal((await fetch(`${origin}/api/desktop/open`,{method:'POST',headers:{Origin:origin}})).status,404);

  await home.getByRole('button',{name:'桌面摆件',exact:true}).click();
  const choice=id=>home.locator(`#desktop-pot-list [data-pot-id="${id}"]`);
  await choice('pot-1').click();
  await home.waitForSelector('#desktop-pot-list [data-pot-id="pot-1"][aria-pressed="true"]');
  await home.getByRole('button',{name:'打开桌面摆件',exact:true}).click();
  await home.waitForFunction(()=>document.querySelector('#desktop-feedback').textContent==='这一盆已显示在电脑桌面。');
  const widget=electron.windows().find(window=>window.url().endsWith('/desktop/'));
  assert(widget);
  await widget.locator('#pot[data-pot-id="pot-1"]').waitFor();
  await choice('pot-2').click();
  await widget.locator('#pot[data-pot-id="pot-2"]').waitFor();
  assert.deepEqual((await get()).desktopPots,['pot-2']);
  assert.equal(await home.locator('#desktop-preview canvas').count(),1);
  assert.equal(electron.windows().length,2);
  assert.equal(await widget.getByRole('button').count(),0);
  const native=await electron.browserWindow(widget);
  assert.equal(await native.evaluate(win=>win.isFocusable()),false);
  assert.deepEqual(await widget.locator('#pot').evaluate(node=>{
    const ctx=node.getContext('2d');
    const pixels=ctx.getImageData(0,0,node.width,node.height).data;
    return [pixels[3],pixels.some((value,index)=>index%4===3 && value>100)];
  }),[0,true]);

  await home.locator('#desktop-position').selectOption('top-left');
  await eventually(()=>JSON.parse(fs.readFileSync(settingsPath,'utf8')).placement,value=>value==='top-left','Placement saves');
  await home.getByRole('button',{name:'完成',exact:true}).click();
  const [startX,startY]=await native.evaluate(win=>win.getPosition());
  await widget.mouse.move(95,152);
  await widget.mouse.down();
  await widget.mouse.move(149,181);
  await widget.mouse.up();
  const moved=await eventually(()=>JSON.parse(fs.readFileSync(settingsPath,'utf8')),
    settings=>settings.placement==='custom','Dragging saves a custom position');
  const position=[moved.position.x,moved.position.y];
  assert.deepEqual(position,[startX+54,startY+29]);
  assert.deepEqual(await native.evaluate(win=>win.getPosition()),position);
  await home.getByRole('button',{name:'桌面摆件',exact:true}).click();
  assert.equal(await home.locator('#desktop-position').inputValue(),'custom');
  await home.getByRole('button',{name:'打开桌面摆件',exact:true}).click();
  await home.waitForFunction(()=>document.querySelector('#desktop-feedback').textContent==='这一盆已显示在电脑桌面。');
  assert.deepEqual(await native.evaluate(win=>win.getPosition()),position);
  await home.getByRole('button',{name:'完成',exact:true}).click();
  const request=(page,action,potId)=>page.evaluate(async ({action,potId})=>{
    const result=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,potId})});
    return result.ok;
  },{action,potId});
  assert.equal(await request(home,'water','pot-2'),true);
  await widget.locator('#pot[data-action="water"][data-last-actor="玩家"]').waitFor();
  const watered=await get();
  await widget.locator(`#pot[data-revision="${watered.revision}"]`).waitFor();
  const bubble=widget.locator('#care-bubble');
  assert(await bubble.isHidden());

  const connectAi=async name=>{
    const mcpEnv={...env};
    if (name) mcpEnv.SWEET_POTATO_AI_NAME=name;
    else delete mcpEnv.SWEET_POTATO_AI_NAME;
    client=new Client({name:'verify-desktop-care',title:'薯园助手',version:'1.0.0'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('game/mcp.mjs')],env:mcpEnv,stderr:'inherit'}));
  };
  await connectAi();
  const mcp=async action=>{
    const response=await client.callTool({name:'tend_garden',arguments:{action,potId:'pot-2'}});
    assert(!response.isError,JSON.stringify(response));
  };
  await mcp('fertilize');
  await widget.locator('#pot[data-action="fertilize"][data-last-actor="AI"]').waitFor();
  assert(await bubble.isHidden());
  await bubble.filter({hasText:'薯园助手 给你施肥了'}).waitFor({state:'visible'});
  await client.close();
  await connectAi('小薯园丁');
  await mcp('loosen');
  await widget.locator('#pot[data-action="loosen"][data-last-actor="AI"]').waitFor();
  await bubble.filter({hasText:'小薯园丁 给你松土了'}).waitFor({state:'visible'});
  assert.equal(await request(web,'water','pot-1'),true);
  assert.equal(await widget.locator('#pot').getAttribute('data-last-action'),'loosen');

  await home.getByRole('button',{name:'桌面摆件',exact:true}).click();
  const pin=home.getByRole('checkbox',{name:'保持置顶'});
  await captureWidgetMenu();
  assert.deepEqual(await menuLabels(widget),['关闭摆件','保持置顶','关闭置顶']);
  await selectMenuItem('pin-widget',true);
  await home.waitForSelector('#desktop-always-on-top:checked');
  assert.equal(await native.evaluate(win=>win.isAlwaysOnTop()),true);
  await menuLabels(widget);
  await selectMenuItem('unpin-widget');
  await home.waitForSelector('#desktop-always-on-top:not(:checked)');
  assert.equal(await native.evaluate(win=>win.isAlwaysOnTop()),false);
  await pin.check();
  await home.waitForFunction(()=>document.querySelector('#desktop-feedback').textContent==='桌面摆件已保持置顶。');
  assert.equal(await native.evaluate(win=>win.isAlwaysOnTop()),true);
  await web.close();
  await home.close();
  const elapsed=Number(await widget.locator('#pot').getAttribute('data-elapsed'));
  await eventually(async ()=>Number(await widget.locator('#pot').getAttribute('data-elapsed')),
    value=>value>elapsed,'Natural time keeps advancing with both garden windows closed');
  assert.equal(await native.evaluate(win=>win.isAlwaysOnTop()),true);
  assert.equal(JSON.parse(fs.readFileSync(settingsPath,'utf8')).alwaysOnTop,true);
  await electron.close();
  assert((await get()).clock.running);
  electron=await launch();
  const restored=await eventually(async ()=>{
    const target=electron.windows().find(window=>window.url().endsWith('/desktop/'));
    return target && await target.locator('#pot[data-pot-id="pot-2"]').count()?target:null;
  },Boolean,'Desktop restores the selected pot');
  const restoredWindow=await electron.browserWindow(restored);
  assert.deepEqual(await restoredWindow.evaluate(win=>win.getPosition()),position);
  assert.equal(await restoredWindow.evaluate(win=>win.isAlwaysOnTop()),true);
  await restored.screenshot({path:path.join(scratch,'desktop-pot.png'),omitBackground:true});
  await captureWidgetMenu();
  await menuLabels(restored);
  await selectMenuItem('close-widget');
  await eventually(()=>restored.isClosed(),Boolean,'Closing the widget destroys its window');
  assert.equal(JSON.parse(fs.readFileSync(settingsPath,'utf8')).visible,false);
  assert.deepEqual((await get()).desktopPots,['pot-2']);
  assert((await get()).clock.running);
  console.log(`Verified care effects and named MCP bubbles, drag placement, menu pinning after dismissal, re-pinning from the main window and restored pinning.\n${scratch}`);
} finally {
  if (client) await client.close();
  if (browser) await browser.close();
  if (electron) await electron.close();
  server.kill();
}
