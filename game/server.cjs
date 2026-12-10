'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { createGarden, resetGarden, readGarden, changeGarden, advanceClock, advanceCuttings } = require('./garden.cjs');
const artwork = require('./room-art.json');
const { dataDirectory, offlineSeconds, replayOffline } = require('./service-lifecycle.cjs');
const {serviceName,writeJson,portNumber,serverHost,serverOrigin,localHost,servicePaths,profileId,readServiceConfig,parseServiceArgs}=require('./service-config.cjs');
const {acquireServiceOwner}=require('./service-owner.cjs');
const {attachServiceTray}=require('./service-tray.cjs');

let options,paths,config,requestedPort,host;
try {
  options=parseServiceArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write('node game/server.cjs [--port 43875] [--host 127.0.0.1] [--data-dir 目录] [--open]\n');
    process.exit(0);
  }
  paths=servicePaths(__dirname,process.env,options['data-dir']);
  config=readServiceConfig(paths);
  requestedPort=portNumber(options.port??process.env.SWEET_POTATO_TRIAL_PORT??config.port,true);
  host=serverHost(options.host??config.host);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
const filename=paths.saveFile;
let profile,port=requestedPort,origin=serverOrigin(localHost(host),port);
const acceptedHosts=new Set([host,'localhost','127.0.0.1','::1']);
if (host==='0.0.0.0' || host==='::') {
  acceptedHosts.add(os.hostname().toLowerCase());
  for (const items of Object.values(os.networkInterfaces())) {
    for (const entry of items??[]) acceptedHosts.add(entry.address.toLowerCase());
  }
}
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pixel.js', ['pixel.js', 'text/javascript; charset=utf-8']],
  ['/desktop/', ['desktop/window.html', 'text/html; charset=utf-8']],
  ['/desktop/window.css', ['desktop/window.css', 'text/css; charset=utf-8']],
  ['/desktop/window.js', ['desktop/window.js', 'text/javascript; charset=utf-8']],
]);
for (const name of Object.keys(artwork)) {
  staticFiles.set(`/room-art/${name}.png`, [`room-art/${name}.png`, 'image/png']);
}

function readSave(file) {
  try {
    const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (existing.version !== 1 || !Array.isArray(existing.pots) || !Array.isArray(existing.nursery)) throw new Error('存档版本不匹配。');
    return existing;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function existingGarden() {
  const saved=readSave(filename);
  if (saved) return saved;
  if (!process.env.SWEET_POTATO_TRIAL_SAVE) {
    const candidates=['garden-v1.json','garden-vine-v2.json'].map(name=>path.join(paths.dataDir,name));
    if (paths.portableDefault) {
      const legacy=dataDirectory();
      candidates.push(...['garden-vines.json','garden-v1.json','garden-vine-v2.json'].map(name=>path.join(legacy,name)));
    }
    const predecessor=candidates.map(readSave)
      .filter(Boolean).sort((a, b) => b.revision - a.revision)[0];
    if (predecessor) return predecessor;
  }
  return null;
}

let garden=null;
const startedAt=Date.now();
let startup={phase:'starting',id:String(startedAt),offlineSeconds:0};
const subscribers=new Set();
let lastCheckpoint=0;

function currentGarden() { return garden??createGarden(); }

function commit(next,now=Date.now()) {
  next.savedAt=Math.max(now,Number.isFinite(next.savedAt)?next.savedAt:0);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(next), 'utf8');
  fs.renameSync(temporary, filename);
  garden = next;
  lastCheckpoint=Date.now();
}

function snapshot() {
  const state=readGarden(freshGarden());
  if (startup.offlineSeconds>=1 && Date.now()-startedAt<30000) state.startup=startup;
  return state;
}

function sendEvent(response,name,data) {
  if (response.writableLength>512*1024) { response.destroy(); return; }
  response.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(name,data) {
  for (const response of subscribers) sendEvent(response,name,data);
}

function publish(effect) {
  if (subscribers.size) broadcast('snapshot',{garden:snapshot(),effect});
}

function freshGarden(now=Date.now()) {
  const current=currentGarden();
  const fresh=advanceCuttings(current,now);
  if (fresh!==current) commit(fresh);
  return fresh;
}

let lastTick = performance.now();
async function prepareGarden() {
  try {
    if (garden) {
      const next=await replayOffline(garden,startedAt);
      if (next!==garden || !fs.existsSync(filename) || (garden.clock?.running && !Number.isFinite(garden.savedAt))) commit(next,startedAt);
    }
    lastTick=performance.now();
    startup={...startup,phase:'ready'};
  } catch (error) {
    startup={...startup,phase:'failed'};
    process.stderr.write(`Startup: ${error.message}\n`);
  }
}

const clockTimer = setInterval(() => {
  const now = performance.now();
  const seconds = Math.min(1.5,(now-lastTick)/1000);
  lastTick = now;
  if (!garden || startup.phase!=='ready') return;
  try {
    const previousRevision=garden.revision;
    const fresh=advanceCuttings(garden);
    const next=advanceClock(fresh,seconds);
    if (next!==garden) {
      const changed=next.revision!==previousRevision;
      if (changed || Date.now()-lastCheckpoint>=15000) commit(next);
      else garden=next;
      if (changed) publish();
      else broadcast('clock',{revision:next.revision,clock:next.clock});
    } else broadcast('heartbeat',{});
  }
  catch (error) { process.stderr.write(`Clock: ${error.message}\n`); }
},1000);
clockTimer.unref();

function json(response, code, data) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function requestData(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) throw new Error('动作请求太长。');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function requestOrigin(hostHeader) {
  if (!hostHeader || /[\s/@?#\\]/.test(hostHeader)) return null;
  try {
    const url=new URL(`http://${hostHeader}`);
    const name=serverHost(url.hostname);
    if (Number(url.port||80)===port && acceptedHosts.has(name)) return url.origin;
  } catch { /* Reject malformed authorities. */ }
  return null;
}

const server = http.createServer(async (request, response) => {
  const origin=requestOrigin(request.headers.host);
  if (!origin) { json(response, 403, { error: '请使用种植服务正在监听的地址。' }); return; }
  if (request.method==='GET' && request.url==='/api/status') {
    json(response,200,{service:serviceName,profile,port,phase:startup.phase});
    return;
  }
  if (startup.phase!=='ready' && request.url?.startsWith('/api/')) {
    const message=startup.phase==='catching-up'?'正在时光飞逝……'
      :startup.phase==='starting'?'正在启动本地种植服务……':'暂时无法恢复本地存档。';
    json(response,503,{error:message,startup});
    return;
  }
  if (request.method === 'GET' && request.url === '/api/garden') {
    try { json(response, 200, snapshot()); }
    catch (error) {
      process.stderr.write(`Garden: ${error.message}\n`);
      json(response, 503, {error:'暂时无法更新本地种植存档。'});
    }
    return;
  }
  if (request.method==='GET' && request.url==='/api/events') {
    const initial=snapshot();
    response.writeHead(200,{
      'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache','Connection':'keep-alive',
    });
    subscribers.add(response);
    response.on('close',()=>subscribers.delete(response));
    sendEvent(response,'snapshot',{garden:initial});
    return;
  }
  if (request.method==='POST' && request.url==='/api/reset') {
    if (request.headers.origin!==origin || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
      json(response,403,{error:'请在本地种植角的开发者模式里清空存档。'});
      return;
    }
    try {
      const input=await requestData(request);
      if (input?.confirmations!==3 || !Number.isInteger(input.revision)) {
        json(response,400,{error:'需要完成三次清空确认。'});
        return;
      }
      const current=freshGarden();
      if (input.revision!==current.revision) {
        json(response,409,{error:'种植角刚有新变化，请重新确认。',garden:readGarden(current)});
        return;
      }
      commit(resetGarden(current));
      lastTick=performance.now();
      publish();
      json(response,200,{garden:readGarden(garden),message:'已清空存档，桌上收到一个新包裹。'});
    } catch (error) {
      process.stderr.write(`Reset: ${error.message}\n`);
      json(response,409,{error:'无法清空本地存档。'});
    }
    return;
  }
  if (request.method === 'POST' && request.url === '/api/action') {
    if ((request.headers.origin && request.headers.origin !== origin) || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
      json(response, 403, { error: '请从本机种植角执行这个动作。' });
      return;
    }
    try {
      const input = await requestData(request);
      const actor = request.headers['x-garden-actor'] === 'ai' ? 'AI' : '玩家';
      const actorName=actor==='AI'
        ? [...(typeof input.actorName==='string'?input.actorName.trim().replace(/\s+/g,' '):'')].slice(0,32).join('') || 'AI'
        : undefined;
      const now=Date.now();
      const current=freshGarden(now);
      const result=changeGarden(current,input,actor,now);
      commit(result.garden);
      if (input.action === 'set_clock' || current.clock?.running!==result.garden.clock.running) lastTick = performance.now();
      publish({id:garden.revision,action:input.action,potId:input.potId,nodeId:input.nodeId,actor,actorName});
      json(response, 200, { garden: readGarden(garden), message: result.message });
    } catch (error) {
      const message = error.code ? '存档写入失败。稍后再试。' : error.message;
      if (error.code) process.stderr.write(`${error.message}\n`);
      json(response, 409, { error: message, garden: readGarden(currentGarden()) });
    }
    return;
  }
  const file = request.method === 'GET' && staticFiles.get(request.url);
  if (file) {
    try {
      const contents = fs.readFileSync(path.join(__dirname, file[0]));
      response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      response.end(contents);
    } catch { json(response, 404, { error: '找不到素材文件。' }); }
    return;
  }
  json(response, 404, { error: '找不到这个位置。' });
});

function openTrial() {
  const url=`${origin}/`;
  const [command,...args]=process.platform==='win32'?['rundll32.exe','url.dll,FileProtocolHandler',url]
    :[process.platform==='darwin'?'open':'xdg-open',url];
  const opener=spawn(command,args,{detached:true,stdio:'ignore',windowsHide:true});
  opener.on('error',()=>{}).unref();
}

function stopService() {
  try {
    if (garden && startup.phase==='ready') commit(garden);
  } catch (error) {
    process.stderr.write(`Save before shutdown: ${error.message}\n`);
    process.exit(1);
  }
  process.exit(0);
}

server.on('error', async error => {
  if (error.code === 'EADDRINUSE' && options.open) {
    try {
      const probe = await fetch(`${origin}/api/garden`, { signal: AbortSignal.timeout(800) });
      const state = await probe.json();
      if (state.startup?.phase==='catching-up' || (state.version === 1 && state.catalog?.some(item => item.kind === 'harvest'))) { openTrial(); return; }
    } catch { /* Report the occupied port below. */ }
  }
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});

server.listen(requestedPort,host,()=>{
  let release;
  try {
    port=server.address().port;
    origin=serverOrigin(localHost(host),port);
    release=acquireServiceOwner(paths.dataDir);
    process.once('exit',release);
    profile=profileId(paths.dataDir);
    garden=existingGarden();
    const missedSeconds=offlineSeconds(garden,startedAt);
    startup={...startup,phase:missedSeconds>0?'catching-up':'ready',offlineSeconds:missedSeconds};
    if (!config.present) writeJson(paths.configFile,{host,port});
    writeJson(paths.runtimeFile,{service:serviceName,profile,host,port,pid:process.pid});
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    server.close();
    process.exitCode=1;
    return;
  }
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,stopService);
  process.stdout.write(`Sweet Potato Trial  ${origin}/\nSave  ${filename}\n`);
  attachServiceTray({port,openTrial,stopService});
  if (options.open) openTrial();
  void prepareGarden();
});
