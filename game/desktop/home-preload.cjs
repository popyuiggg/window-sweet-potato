'use strict';

const {contextBridge,ipcRenderer}=require('electron');

if (location.protocol==='file:') {
  contextBridge.exposeInMainWorld('gardenConnection',{
    state:()=>ipcRenderer.invoke('connection:state'),
    open:()=>ipcRenderer.invoke('connection:open'),
    close:()=>ipcRenderer.invoke('connection:close'),
    save:settings=>ipcRenderer.invoke('connection:save',settings),
    onUpdate:receive=>{ ipcRenderer.on('connection:update',(_event,status)=>receive(status)); },
  });
} else {
  contextBridge.exposeInMainWorld('gardenDesktop',{
    status:()=>ipcRenderer.invoke('home:widget-status'),
    show:()=>ipcRenderer.invoke('home:widget-show'),
    pin:value=>ipcRenderer.invoke('home:widget-pin',value),
    onStatus:receive=>{ ipcRenderer.on('home:widget-updated',(_event,status)=>receive(status)); },
    hide:()=>ipcRenderer.invoke('home:widget-hide'),
    place:value=>ipcRenderer.invoke('home:widget-place',value),
    openConnection:()=>ipcRenderer.invoke('home:connection'),
  });
}
