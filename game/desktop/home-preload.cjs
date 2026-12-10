'use strict';

const {contextBridge,ipcRenderer}=require('electron');

contextBridge.exposeInMainWorld('gardenDesktop',{
  status:()=>ipcRenderer.invoke('home:widget-status'),
  show:()=>ipcRenderer.invoke('home:widget-show'),
  pin:value=>ipcRenderer.invoke('home:widget-pin',value),
  onStatus:receive=>{ ipcRenderer.on('home:widget-updated',(_event,status)=>receive(status)); },
  hide:()=>ipcRenderer.invoke('home:widget-hide'),
  place:value=>ipcRenderer.invoke('home:widget-place',value),
});
