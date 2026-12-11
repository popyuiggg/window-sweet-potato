'use strict';

const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {isIP}=require('node:net');
const {createHash,randomUUID}=require('node:crypto');

const serviceName='window-sweet-potato';
const defaults={host:'127.0.0.1',port:43875};

function readJson(file,fallback=null) {
  try { return JSON.parse(fs.readFileSync(file,'utf8')); }
  catch (error) {
    if (error.code==='ENOENT') return fallback;
    throw error;
  }
}

function writeJson(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temporary=`${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');
    fs.renameSync(temporary,file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function portNumber(value,allowAutomatic=false) {
  const port=typeof value==='string' && /^\d+$/.test(value)?Number(value):value;
  if (!Number.isInteger(port) || port<(allowAutomatic?0:1) || port>65535) {
    throw new Error('请输入 1 到 65535 之间的端口。');
  }
  return port;
}

function serverHost(value) {
  const host=String(value??'').trim().replace(/^\[(.*)\]$/,'$1').toLowerCase();
  if (isIP(host)) return host;
  if (!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) {
    throw new Error('请输入服务器主机名或 IP 地址。');
  }
  return host;
}

function serverOrigin(host,port) {
  return `http://${isIP(host)===6?`[${host}]`:host}:${port}`;
}

function localHost(host) {
  return host==='0.0.0.0'?'127.0.0.1':host==='::'?'::1':host;
}

function dataDirectory(platform=process.platform,env=process.env,home=os.homedir()) {
  const base=platform==='win32'?(env.LOCALAPPDATA||home)
    :platform==='darwin'?path.join(home,'Library','Application Support')
    :path.isAbsolute(env.XDG_DATA_HOME||'.')?env.XDG_DATA_HOME:path.join(home,'.local','share');
  return path.join(base,'SweetPotatoTrial');
}

function servicePaths(fallbackDirectory,env=process.env,directory) {
  const saveOverride=env.SWEET_POTATO_TRIAL_SAVE;
  const override=directory||env.SWEET_POTATO_TRIAL_DATA_DIR;
  const nativeDirectory=dataDirectory(process.platform,env);
  const defaultDirectory=process.platform==='darwin'?nativeDirectory:fallbackDirectory;
  const legacyDirectory=process.platform==='darwin'?fallbackDirectory:nativeDirectory;
  const dataDir=path.resolve(override||(saveOverride?path.dirname(saveOverride):defaultDirectory));
  return {
    dataDir,configFile:path.join(dataDir,'config.json'),runtimeFile:path.join(dataDir,'.garden-runtime.json'),
    saveFile:saveOverride?path.resolve(saveOverride):path.join(dataDir,'garden-vines.json'),
    legacyDirectory:!override && !saveOverride?legacyDirectory:null,
  };
}

function profileId(dataDir) {
  const directory=fs.existsSync(dataDir)?fs.realpathSync(dataDir):path.resolve(dataDir);
  return createHash('sha256').update(process.platform==='win32'?directory.toLowerCase():directory).digest('hex').slice(0,24);
}

function readServiceConfig(paths) {
  const file=readJson(paths.configFile);
  if (file===null) return {...defaults,present:false};
  if (!file || typeof file!=='object' || Array.isArray(file)) throw new Error('config.json 的格式不正确。');
  return {
    ...file,
    host:serverHost(file.host??defaults.host),
    port:portNumber(file.port??defaults.port),
    present:true,
  };
}

function readRuntime(paths) {
  try {
    const runtime=readJson(paths.runtimeFile);
    if (runtime?.service===serviceName && runtime.profile===profileId(paths.dataDir)) {
      return {port:portNumber(runtime.port),host:serverHost(runtime.host)};
    }
  } catch { /* A process can replace its discovery file during startup. */ }
  return null;
}

function parseServiceArgs(args) {
  const options={};
  for (let i=0;i<args.length;i++) {
    const [flag,inline]=args[i].split(/=(.*)/s);
    if (flag==='--open' || flag==='--help') { options[flag.slice(2)]=true; continue; }
    if (!['--port','--host','--data-dir'].includes(flag)) throw new Error(`未知选项 ${flag}。`);
    const value=inline??args[++i];
    if (!value || value.startsWith('--')) throw new Error(`${flag} 需要一个值。`);
    options[flag.slice(2)]=value;
  }
  return options;
}

module.exports={serviceName,readJson,writeJson,portNumber,serverHost,serverOrigin,localHost,dataDirectory,servicePaths,profileId,readServiceConfig,readRuntime,parseServiceArgs};
