'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');

function launch(executable,args,env=process.env) {
  const child=spawn(executable,args,{env,detached:true,stdio:'ignore',windowsHide:true});
  return new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('spawn',()=>{ child.unref(); resolve(); });
  });
}

async function openDesktop(port,executable) {
  if (!executable) {
    try {
      const folder=path.dirname(require.resolve('electron/package.json'));
      const command=fs.readFileSync(path.join(folder,'path.txt'),'utf8').trim();
      executable=path.join(folder,'dist',command);
      if (!fs.existsSync(executable)) throw new Error();
    } catch {
      throw new Error('桌面运行组件尚未安装。请先在项目目录运行 npm ci 和 npm run desktop。');
    }
  }
  await launch(executable,[path.join(__dirname,'main.cjs')],{
    ...process.env,SWEET_POTATO_TRIAL_PORT:String(port),
  });
}

async function start() {
  const port=Number(process.env.SWEET_POTATO_TRIAL_PORT || 43875);
  const url=`http://127.0.0.1:${port}/desktop/`;
  const probe=()=>fetch(url,{signal:AbortSignal.timeout(800)}).catch(()=>null);
  let response=await probe();
  if (!response) {
    await launch(process.execPath,[path.resolve(__dirname,'../server.cjs')]);
    for (let attempt=0;attempt<28 && !response;attempt++) {
      await delay(200);
      response=await probe();
    }
  }
  if (!response?.ok) throw new Error('本地种植角未就绪。请重新启动当前版本的试玩服务。');
  await openDesktop(port,require('electron'));
}

if (require.main===module) start().catch(error=>{
  process.stderr.write(`${error.message}\n`);
  process.exitCode=1;
});

module.exports={openDesktop};
