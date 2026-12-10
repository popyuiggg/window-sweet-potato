import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const require = createRequire(import.meta.url);
const { chromium } = require('../node_modules/playwright-core');
const { createGarden,changeGarden,readGarden } = require('../game/garden.cjs');
const root = path.resolve('game');
const scratch = fs.mkdtempSync(path.resolve('work/nursery-test-'));
const save = path.join(scratch,'garden.json');
const env = {...process.env,SWEET_POTATO_TRIAL_PORT:'43879',SWEET_POTATO_TRIAL_SAVE:save};
const url = 'http://127.0.0.1:43879';
let initial = createGarden();
function seedAction(action, params={}) { initial = changeGarden(initial,{action,...params},'玩家').garden; }
seedAction('open_starter');seedAction('plant_starter',{potId:'pot-1'});
for (let i=0;i<6;i++) seedAction('next_day');
const section=readGarden(initial).pots[0].cuts.find(cut=>cut.count===2);
initial.pots[0].plant.stress=59;
const beforeCut=readGarden(initial);
seedAction('cut',{potId:'pot-1',nodeId:section.nodeId});
seedAction('water',{potId:'basket'});
fs.writeFileSync(save,JSON.stringify(initial));
const processServer=spawn(process.execPath,['server.cjs'],{cwd:root,env,stdio:['ignore','pipe','inherit']});
let browser,client;
try {
  await new Promise((resolve,reject)=>{ processServer.stdout.once('data',resolve);processServer.once('error',reject);processServer.once('exit',reject); });
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await page.addInitScript(() => localStorage.setItem('window-sweet-potato-developer','true'));
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const read=()=>fetch(`${url}/api/garden`).then(response=>response.json());
  const shown=(selector,text)=>page.waitForFunction(([target,value])=>document.querySelector(target).textContent.includes(value),[selector,text]);
  const click=name=>page.getByRole('button',{name,exact:typeof name==='string'}).first().click();
  const sample=()=>page.locator('#scene').evaluate(canvas=>[155,159,165,170].map(y=>Array.from(canvas.getContext('2d').getImageData(116,2*y,1,1).data)));
  await page.goto(url);
  await page.waitForSelector('.canvas-frame[data-room-art="loaded"]');
  await page.locator('#window-summary').click();await page.locator('#window-period').selectOption('day');await page.locator('#window-summary').click();
  await shown('.nursery-water','100%');
  const openingPixels=await page.evaluate(async garden=>{
    const {createView,windowState}=await import('/pixel.js');
    const canvas=document.createElement('canvas');
    const view=createView(canvas);
    const draw=CanvasRenderingContext2D.prototype.drawImage;
    let foreground;
    CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
      if (this.canvas!==canvas && image instanceof HTMLCanvasElement && image.width===768 && image.height===412
        && args.join(',')==='0,0,384,206') foreground=image;
      return draw.call(this,image,...args);
    };
    try {
      view.draw({...garden,pots:[],nursery:[],cuttings:[],fallenLeaves:[],lampLit:false},null,null,undefined,1,
        {window:windowState(garden.day,{period:'day'})});
    } finally { CanvasRenderingContext2D.prototype.drawImage=draw; }
    const ctx=foreground.getContext('2d');
    return [41,51,60].map(x=>Array.from(ctx.getImageData(x*2,144*2,1,1).data));
  },await read());
  assert(openingPixels.every(([r,g,b,a])=>a===255 && r>g && g>b && r<130),
    'each opening shows the dark inner rim without any transparency to the window');
  const onTable=await read();
  await click(/捡起 .* 节藤入篮/);
  await shown('#capacity','1 / 3');
  const colorAndWidth=await page.evaluate(async ({beforeCut,onTable,inWater,nodeId})=>{
    const {createView,windowState}=await import('/pixel.js');
    const canvas=document.createElement('canvas');
    const view=createView(canvas);
    const ids=new Set(onTable.cuttings[0].shape.map(node=>node.id));
    for (const node of beforeCut.pots[0].plant.nodes) if (!ids.has(node.id)) node.leaf=0;
    const drawImage=CanvasRenderingContext2D.prototype.drawImage;
    const stroke=CanvasRenderingContext2D.prototype.stroke;
    let colors,widths;
    CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
      if (image instanceof HTMLCanvasElement && image.width===27 && image.height===22 && args.length===4) {
        colors.push(image.getContext('2d').getImageData(0,0,image.width,image.height).data.join(','));
      }
      return drawImage.apply(this,[image,...args]);
    };
    CanvasRenderingContext2D.prototype.stroke=function(...args) {
      if (this.strokeStyle==='#5e4d31') widths.push(this.lineWidth);
      return stroke.apply(this,args);
    };
    const options={window:windowState(beforeCut.day,{period:'day'})};
    function measure(state,pot=null,cut=null) {
      colors=[];
      widths=[];
      view.draw(state,pot,cut,undefined,1,options);
      return {colors:colors.sort(),widths:widths.sort((a,b)=>a-b)};
    }
    try {
      return {potted:measure(beforeCut),preview:measure(beforeCut,beforeCut.pots[0],nodeId),
        cut:measure({...onTable,pots:[]}),water:measure({...inWater,pots:[]})};
    } finally {
      CanvasRenderingContext2D.prototype.drawImage=drawImage;
      CanvasRenderingContext2D.prototype.stroke=stroke;
    }
  },{beforeCut,onTable,inWater:await read(),nodeId:section.nodeId});
  assert.equal(colorAndWidth.cut.colors.length,2);
  assert.deepEqual(colorAndWidth.cut.colors,colorAndWidth.potted.colors);
  assert.deepEqual(colorAndWidth.preview.colors,colorAndWidth.potted.colors);
  assert.deepEqual(colorAndWidth.water,colorAndWidth.cut);
  assert.equal(colorAndWidth.cut.widths.length,2);
  assert(colorAndWidth.cut.widths.every(width=>colorAndWidth.potted.widths.includes(width)));
  const full=await sample();
  const day=async()=>{const before=(await read()).day;await click(/过一天/);await shown('#day',`第 ${before+1} 天`);};
  await day();await shown('#nursery','已长出白根');
  const rooted=(await read()).nursery[0];
  await day();await shown('#nursery',`${rooted.nodes} 节`);
  assert((await read()).nursery[0].rootDays > rooted.rootDays);
  assert(Number(await page.getByRole('progressbar',{name:'水培篮水位'}).getAttribute('value'))<100);
  await page.screenshot({path:path.join(scratch,'grown.png')});

  client=new Client({name:'verify-nursery',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(root,'mcp.mjs')],env,stderr:'inherit'}));
  async function ai(action,params={}) {
    const out=await client.callTool({name:'tend_garden',arguments:{action,...params}});
    assert(!out.isError,JSON.stringify(out));return out.structuredContent;
  }
  for(let i=0;i<7 && (await read()).nursery.length;i++) await ai('next_day');
  await shown('#capacity','0 / 3');await shown('#feedback','已丢弃');
  assert.notDeepEqual(await sample(),full,'actual glass pixels change at different water levels');
  assert.equal(await page.getByRole('button',{name:'移栽'}).count(),0);
  await page.screenshot({path:path.join(scratch,'dry.png')});
  await click('给篮子补水');await shown('.nursery-water','100%');
  assert.deepEqual(errors,[]);
  console.log(`Browser and MCP verified shaded basket openings, visible water changes, continued rooting with a capped vine, automatic expiry, and refilling the shared reservoir.\n${scratch}`);
} finally {
  if(client) await client.close();
  if(browser) await browser.close();
  processServer.kill();
}
