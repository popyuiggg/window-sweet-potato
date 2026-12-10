import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {_electron} from 'playwright-core';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';

const require=createRequire(import.meta.url);
const {readJson,writeJson}=require('../game/service-config.cjs');
fs.mkdirSync('work',{recursive:true});
const scratch=fs.mkdtempSync(path.resolve('work/desktop-connection-'));
const dataDir=path.join(scratch,'local');
const remoteDir=path.join(scratch,'remote');
const clientDir=path.join(scratch,'client');
const configFile=path.join(dataDir,'config.json');
const runtimeFile=path.join(dataDir,'.garden-runtime.json');
const prefs=path.join(clientDir,'window-settings.json');
const cwd=path.resolve('game');
const env={...process.env,SWEET_POTATO_TRIAL_DATA_DIR:dataDir,SWEET_POTATO_DESKTOP_DATA:clientDir,SWEET_POTATO_NODE_EXECUTABLE:process.execPath};
delete env.SWEET_POTATO_TRIAL_PORT;
delete env.SWEET_POTATO_TRIAL_SAVE;

async function availablePort() {
  const socket=net.createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const {port}=socket.address();
  await new Promise(resolve=>socket.close(resolve));
  return port;
}

function service(directory) {
  return spawn(process.execPath,['server.cjs','--data-dir',directory,'--port','0'],{cwd,env,stdio:['ignore','pipe','pipe']});
}

const localhost=port=>`http://127.0.0.1:${port}`;
const offlinePort=await availablePort();
const localPort=await availablePort();
writeJson(configFile,{host:'127.0.0.1',port:localPort});
writeJson(prefs,{mode:'remote',remoteAddress:'127.0.0.1',remotePort:offlinePort});
let electron,remote,client;

try {
  electron=await _electron.launch({executablePath:require('electron'),args:[path.join(cwd,'desktop','main.cjs')],env});
  const page=await electron.firstWindow();
  await page.getByRole('heading',{name:'请先连接服务器',exact:true}).waitFor();
  await page.locator('#welcome-detail').filter({hasText:'没有找到可用的种植服务，请检查地址和端口。'}).waitFor();
  await page.getByRole('button',{name:'连接设置',exact:true}).click();
  const local=page.getByRole('radio',{name:'本地运行'});
  const remoteMode=page.getByRole('radio',{name:'连接服务器',exact:true});
  await local.check();
  const address=page.getByLabel('服务器地址');
  const port=page.getByLabel('端口',{exact:true});
  assert.equal(await address.inputValue(),'127.0.0.1');
  assert.equal(await port.inputValue(),String(localPort));
  const firstPort=await availablePort();
  await port.fill(String(firstPort));
  await page.getByRole('button',{name:'保存并连接'}).click();
  await page.waitForURL(`${localhost(firstPort)}/`);
  await page.waitForSelector('#garden[aria-busy="false"]');
  assert.equal(readJson(configFile).port,firstPort);
  const initialRuntime=readJson(runtimeFile);
  assert.equal(initialRuntime.port,firstPort);
  assert.equal(readJson(prefs).localPort,undefined);
  const posted=await fetch(`${localhost(firstPort)}/api/action`,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'post_note',text:'本地连接测试'}),
  });
  assert(posted.ok);
  await posted.json();
  const save=path.join(dataDir,'garden-vines.json');
  assert.equal(readJson(save).notes[0].text,'本地连接测试');

  client=new Client({name:'desktop-connection-check',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(cwd,'mcp.mjs')],env}));
  const notes=await client.callTool({name:'read_garden_notes'});
  assert(!notes.isError);
  assert.equal(notes.structuredContent.notes[0].text,'本地连接测试');
  const second=service(dataDir);
  let error='';
  second.stderr.setEncoding('utf8').on('data',chunk=>{ error+=chunk; });
  const [code]=await once(second,'close');
  assert.equal(code,1);
  assert.match(error,/存档目录已由一个种植服务使用/);

  await page.getByRole('button',{name:'连接设置',exact:true}).click();
  await page.getByRole('heading',{name:'连接设置',exact:true}).waitFor();
  const nextPort=await availablePort();
  await port.fill(String(nextPort));
  await page.getByRole('button',{name:'保存并连接'}).click();
  await page.waitForURL(`${localhost(firstPort)}/`);
  assert.equal(readJson(configFile).port,nextPort);
  assert.equal(readJson(runtimeFile).pid,initialRuntime.pid);

  remote=service(remoteDir);
  await Promise.race([
    once(remote.stdout,'data'),
    once(remote,'exit').then(()=>{ throw new Error('Remote fixture could not start'); }),
  ]);
  const remoteRuntime=readJson(path.join(remoteDir,'.garden-runtime.json'));
  await page.getByRole('button',{name:'连接设置',exact:true}).click();
  await remoteMode.check();
  await address.fill('127.0.0.1');
  await port.fill(String(remoteRuntime.port));
  await page.getByRole('button',{name:'保存并连接'}).click();
  await page.waitForURL(`${localhost(remoteRuntime.port)}/`);
  await page.waitForSelector('#garden[aria-busy="false"]');
  assert.equal(await page.locator('#note-count').textContent(),'0');
  assert.equal(readJson(prefs).remotePort,remoteRuntime.port);
  assert.equal(readJson(configFile).port,nextPort);

  const stopped=once(remote,'exit');
  remote.kill();
  await stopped;
  remote=undefined;
  await page.getByRole('heading',{name:'请先连接服务器',exact:true}).waitFor();
  await page.getByRole('button',{name:'打开连接设置',exact:true}).click();
  await local.check();
  await page.getByRole('button',{name:'保存并连接'}).click();
  await page.waitForURL(`${localhost(firstPort)}/`);
  await page.waitForSelector('#garden[aria-busy="false"]');
  assert.equal(await page.locator('#note-count').textContent(),'1');
  assert.equal(readJson(runtimeFile).pid,initialRuntime.pid);
  console.log(`Verified disconnected screen, shared configuration, local wake and reuse, MCP discovery, single writer and remote switching.\n${scratch}`);
} finally {
  remote?.kill();
  const pid=readJson(runtimeFile)?.pid;
  if (pid) {
    try { process.kill(pid); }
    catch (error) { if (error.code!=='ESRCH') throw error; }
  }
  if (client) await client.close();
  if (electron) await electron.close();
}
