'use strict';

const path=require('node:path');
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {serviceName,portNumber,serverHost,serverOrigin,localHost,servicePaths,profileId,readServiceConfig,readRuntime,writeJson}=require('../service-config.cjs');

const serviceDirectory=path.resolve(__dirname,'..');
const paths=servicePaths(serviceDirectory);

function localPreferences() {
  return readServiceConfig(paths);
}

function saveLocalPort(value) {
  const port=portNumber(value);
  const {present,...config}=localPreferences();
  if (!present || port!==config.port) writeJson(paths.configFile,{...config,port});
  return port;
}

async function probe(origin) {
  try {
    const response=await fetch(`${origin}/api/status`,{signal:AbortSignal.timeout(850),redirect:'error'});
    const state=response.ok?await response.json().catch(()=>null):null;
    return {occupied:true,state:state?.service===serviceName && state.phase!=='failed'?state:null};
  } catch { return {occupied:false,state:null}; }
}

function startLocal(port) {
  const node=process.env.SWEET_POTATO_NODE_EXECUTABLE||'node';
  const child=spawn(node,[path.join(serviceDirectory,'server.cjs'),'--data-dir',paths.dataDir,'--port',String(port)],{
    detached:true,stdio:'ignore',windowsHide:true,
    env:process.env,
  });
  return new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('spawn',()=>{ child.unref(); resolve(); });
  });
}

async function connectLocal(onStarting) {
  const config=localPreferences();
  const configuredPort=portNumber(process.env.SWEET_POTATO_TRIAL_PORT??config.port,true);
  const discover=async ()=>{
    const running=readRuntime(paths);
    const target=running??{host:config.host,port:configuredPort};
    const origin=serverOrigin(localHost(target.host),target.port);
    const result=await probe(origin);
    return {...result,origin,ours:Boolean(result.state && result.state.profile===profileId(paths.dataDir))};
  };
  const initial=await discover();
  if (initial.ours) return initial.origin;
  const requested=serverOrigin(localHost(config.host),configuredPort);
  const occupied=initial.origin===requested?initial.occupied:(await probe(requested)).occupied;
  const automatic=!config.present && !process.env.SWEET_POTATO_TRIAL_PORT;
  if (occupied && !automatic) throw new Error(`端口 ${configuredPort} 已被占用。`);
  onStarting();
  await startLocal(occupied?0:configuredPort);
  for (let attempt=0;attempt<20;attempt++) {
    await delay(200);
    const state=await discover();
    if (state.ours) return state.origin;
  }
  throw new Error('本地种植服务未能启动。请检查服务目录和端口。');
}

async function connectRemote(address,port) {
  const origin=serverOrigin(serverHost(address),portNumber(port));
  if (!(await probe(origin)).state) throw new Error('没有找到可用的种植服务，请检查地址和端口。');
  return origin;
}

module.exports={localPreferences,saveLocalPort,connectLocal,connectRemote};
