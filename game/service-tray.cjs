'use strict';

const {spawn}=require('node:child_process');
const {existsSync}=require('node:fs');
const {createInterface}=require('node:readline');
const path=require('node:path');

function attachServiceTray({port,openTrial,stopService}) {
  let command,args;
  if (process.platform==='win32') {
    command=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    args=[
      '-NoLogo','-NoProfile','-NonInteractive','-Sta','-WindowStyle','Hidden','-ExecutionPolicy','Bypass',
      '-File',path.join(__dirname,'service-tray.ps1'),'-ServicePid',String(process.pid),'-ServicePort',String(port),
    ];
  } else if (process.platform==='darwin') {
    command=path.join(__dirname,'sweet-potato-service-tray');
    if (!existsSync(command)) return;
    args=[String(process.pid),String(port)];
  } else return;

  const tray=spawn(command,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const commands=createInterface({input:tray.stdout});
  commands.on('line',command=>{
    if (command==='open') openTrial();
    if (command==='stop') stopService();
  });
  tray.stderr.on('data',message=>process.stderr.write(message));
  tray.on('error',error=>process.stderr.write(`Service tray: ${error.message}\n`));
}

module.exports={attachServiceTray};
