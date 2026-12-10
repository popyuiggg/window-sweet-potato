'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { createGarden, resetGarden, readGarden, changeGarden, advanceClock, advanceCuttings } = require('./garden.cjs');
const artwork = require('./room-art.json');

const port = Number(process.env.SWEET_POTATO_TRIAL_PORT || 43875);
const address = `127.0.0.1:${port}`;
const origin = `http://${address}`;
const saveDirectory = path.join(process.env.LOCALAPPDATA || os.homedir(), 'SweetPotatoTrial');
const filename = process.env.SWEET_POTATO_TRIAL_SAVE || path.join(saveDirectory, 'garden-vines.json');
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pixel.js', ['pixel.js', 'text/javascript; charset=utf-8']],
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

let garden = readSave(filename);

function currentGarden() {
  if (garden) return garden;
  if (!process.env.SWEET_POTATO_TRIAL_SAVE) {
    // Keep reading the predecessor until the player's first saved action in this version.
    const predecessor = ['garden-v1.json', 'garden-vine-v2.json']
      .map(name => readSave(path.join(saveDirectory, name)))
      .filter(Boolean).sort((a, b) => b.revision - a.revision)[0];
    if (predecessor) return predecessor;
  }
  return createGarden();
}

function commit(next) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(next), 'utf8');
  fs.renameSync(temporary, filename);
  garden = next;
}

function freshGarden(now=Date.now()) {
  const current=currentGarden();
  const fresh=advanceCuttings(current,now);
  if (fresh!==current) commit(fresh);
  return fresh;
}

let lastTick = performance.now();
const clockTimer = setInterval(() => {
  const now = performance.now();
  const seconds = Math.min(1.5,(now-lastTick)/1000);
  lastTick = now;
  if (!garden) return;
  try {
    const fresh=advanceCuttings(garden);
    const next=advanceClock(fresh,seconds);
    if (next!==garden) commit(next);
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

const server = http.createServer(async (request, response) => {
  if (request.headers.host !== address) { json(response, 403, { error: '用试玩启动器提供的本机地址打开。' }); return; }
  if (request.method === 'GET' && request.url === '/api/garden') {
    try { json(response, 200, readGarden(freshGarden())); }
    catch (error) {
      process.stderr.write(`Garden: ${error.message}\n`);
      json(response, 503, {error:'暂时无法更新本地种植存档。'});
    }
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
      const now=Date.now();
      const current=freshGarden(now);
      const result=changeGarden(current,input,actor,now);
      commit(result.garden);
      if (input.action === 'set_clock' || current.clock?.running!==result.garden.clock.running) lastTick = performance.now();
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
  if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', `${origin}/`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

server.on('error', async error => {
  if (error.code === 'EADDRINUSE' && process.argv.includes('--open')) {
    try {
      const probe = await fetch(`${origin}/api/garden`, { signal: AbortSignal.timeout(800) });
      const state = await probe.json();
      if (state.version === 1 && state.catalog?.some(item => item.kind === 'harvest')) { openTrial(); return; }
    } catch { /* Report the occupied port below. */ }
  }
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Sweet Potato Trial  ${origin}/\nSave  ${filename}\n`);
  if (process.argv.includes('--open')) openTrial();
});
