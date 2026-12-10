'use strict';

const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');

function attachServiceTray({port,openTrial,stopService}) {
  if (process.platform!=='win32') return;

  const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const tray=spawn(powershell,[
    '-NoLogo','-NoProfile','-NonInteractive','-Sta','-WindowStyle','Hidden','-ExecutionPolicy','Bypass',
    '-File',path.join(__dirname,'service-tray.ps1'),'-ServicePid',String(process.pid),'-ServicePort',String(port),
  ],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const commands=createInterface({input:tray.stdout});
  commands.on('line',command=>{
    if (command==='open') openTrial();
    if (command==='stop') stopService();
  });
  tray.stderr.on('data',message=>process.stderr.write(message));
  tray.on('error',error=>process.stderr.write(`Windows service tray: ${error.message}\n`));
}

module.exports={attachServiceTray};
