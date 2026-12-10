'use strict';

const path=require('node:path');
const {spawn}=require('node:child_process');

try {
  const child=spawn(require('electron'),[path.join(__dirname,'main.cjs')],{
    env:{...process.env,SWEET_POTATO_NODE_EXECUTABLE:process.execPath},
    detached:true,stdio:'ignore',windowsHide:true,
  });
  child.once('error',error=>{ process.stderr.write(`${error.message}\n`); process.exitCode=1; });
  child.once('spawn',()=>child.unref());
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode=1;
}
