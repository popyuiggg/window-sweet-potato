'use strict';

const {contextBridge,ipcRenderer}=require('electron');

contextBridge.exposeInMainWorld('desktopWidget',{
  connect:receive=>{
    ipcRenderer.on('widget:state',(_event,frame)=>receive(frame));
    ipcRenderer.send('widget:ready');
  },
  startDrag:(x,y)=>ipcRenderer.send('widget:drag-start',x,y),
  moveDrag:(x,y)=>ipcRenderer.send('widget:drag-move',x,y),
  endDrag:()=>ipcRenderer.send('widget:drag-end'),
});
