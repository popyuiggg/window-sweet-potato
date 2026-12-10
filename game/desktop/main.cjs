'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {Readable}=require('node:stream');
const {createInterface}=require('node:readline');
const {setTimeout:delay}=require('node:timers/promises');
const {pathToFileURL,fileURLToPath}=require('node:url');
const {app,BrowserWindow,Menu,Tray,ipcMain,nativeImage,screen}=require('electron');
const {serverHost,portNumber,localHost}=require('../service-config.cjs');
const {localPreferences,saveLocalPort,connectLocal,connectRemote}=require('./connection.cjs');

const connectionPage=path.join(__dirname,'connection.html');
const connectionUrl=pathToFileURL(connectionPage).href;
const settingsDir=process.env.SWEET_POTATO_DESKTOP_DATA||
  path.join(app.getPath('appData'),'SweetPotatoDesktop',process.env.SWEET_POTATO_TRIAL_PORT||'43875');
const settingsFile=path.join(settingsDir,'window-settings.json');
const placements=['bottom-right','bottom-left','top-right','top-left'];
const widgetSize={width:200,height:194};

app.setName('窗边番薯');
fs.mkdirSync(settingsDir,{recursive:true});
app.setPath('userData',settingsDir);

let saved={};
try { saved=JSON.parse(fs.readFileSync(settingsFile,'utf8'))||{}; } catch { /* First run. */ }
let position=Number.isFinite(saved.position?.x) && Number.isFinite(saved.position?.y)
  ? {x:Math.round(saved.position.x),y:Math.round(saved.position.y)} : undefined;
let placement=saved.placement==='custom' && position?'custom'
  :placements.includes(saved.placement)?saved.placement:placements[0];
let widgetDrag;
let wantWidget=saved.visible===true;
let widgetAlwaysOnTop=saved.alwaysOnTop===true;
let mode=saved.mode==='remote'?'remote':'local';
let remoteAddress=typeof saved.remoteAddress==='string'?saved.remoteAddress:'';
let remotePort=Number.isInteger(saved.remotePort)?saved.remotePort:43875;
let home,widget,tray,garden,opening,resolveWidget,revealTimer,connection,quitting=false;
let connectionStatus='';
let origin,requestedHome,attempt=0,editingConnection=false,phase='disconnected',detail='';

function homeUrl() { return origin?`${origin}/`:null; }
function widgetUrl() { return origin?`${origin}/desktop/`:null; }

function savePreferences() {
  try {
    fs.writeFileSync(settingsFile,JSON.stringify({placement,position,visible:wantWidget,alwaysOnTop:widgetAlwaysOnTop,mode,remoteAddress,remotePort}));
  }
  catch { /* The current session can keep using its preferences. */ }
}

function restrictNavigation(win,allows) {
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(event,destination)=>{ if (!allows(destination)) event.preventDefault(); });
  win.webContents.on('will-redirect',(event,destination)=>{ if (!allows(destination)) event.preventDefault(); });
}

function isConnectionPage(url) {
  try { return url?.startsWith('file:') && fileURLToPath(url)===connectionPage; }
  catch { return false; }
}

function connectionView() {
  let local;
  try { local=localPreferences(); }
  catch { local={host:'127.0.0.1',port:43875}; }
  return {mode,remoteAddress,remotePort,localHost:localHost(local.host),localPort:local.port,phase,detail,editing:editingConnection};
}

function loadHome() {
  if (!home || home.isDestroyed()) return;
  const win=home;
  const target=(phase==='connected' && !editingConnection?homeUrl():null)??connectionUrl;
  if (win.webContents.getURL()===target && target===connectionUrl) {
    win.webContents.send('connection:update',connectionView());
  }
  if (requestedHome===target) return;
  requestedHome=target;
  void win.loadURL(target).catch(()=>{
    if (home!==win || win.isDestroyed() || requestedHome!==target) return;
    requestedHome=undefined;
    if (target===connectionUrl) return;
    phase='disconnected';
    detail='无法打开种植角。';
    loadHome();
  });
}

function showHome() {
  if (!home || home.isDestroyed()) {
    home=new BrowserWindow({
      width:1200,height:900,minWidth:445,minHeight:600,show:false,title:'窗边番薯',
      webPreferences:{preload:path.join(__dirname,'home-preload.cjs'),sandbox:true,contextIsolation:true,navigateOnDragDrop:false},
    });
    const win=home;
    restrictNavigation(win,url=>url===homeUrl() || isConnectionPage(url));
    win.once('ready-to-show',()=>{ if (!win.isDestroyed()) win.show(); });
    win.on('closed',()=>{
      if (home!==win) return;
      home=undefined;
      requestedHome=undefined;
    });
    loadHome();
  } else { home.show(); home.focus(); }
  return home;
}

function widgetBounds() {
  if (placement==='custom' && position) {
    const {width,height}=widgetSize;
    const area=screen.getDisplayMatching({...position,width,height}).workArea;
    return {
      ...widgetSize,
      x:Math.max(area.x,Math.min(position.x,area.x+area.width-width)),
      y:Math.max(area.y,Math.min(position.y,area.y+area.height-height)),
    };
  }
  const display=home?.isVisible()?screen.getDisplayMatching(home.getBounds()):screen.getPrimaryDisplay();
  const area=display.workArea;
  const {width,height}=widgetSize;
  return {
    ...widgetSize,
    x:placement.endsWith('right')?Math.max(area.x,area.x+area.width-width-12):area.x+12,
    y:placement.startsWith('bottom')?Math.max(area.y,area.y+area.height-height-12):area.y+12,
  };
}

function selectedPot() { return garden?.pots.find(pot=>pot.id===garden.desktopPots[0]); }

function closeWidget() {
  wantWidget=false;
  widgetDrag=undefined;
  clearTimeout(revealTimer);
  widget?.destroy();
  savePreferences();
  notifyHome();
}

function widgetStatus() {
  return {placement,visible:Boolean(widget?.isVisible()),alwaysOnTop:widgetAlwaysOnTop};
}

function notifyHome() {
  if (home && !home.isDestroyed()) home.webContents.send('home:widget-updated',widgetStatus());
}

function raisePinnedWindow(win) {
  // Apply the topmost band after showing the window or dismissing its native menu.
  if (win.isAlwaysOnTop()) win.setAlwaysOnTop(false);
  win.setAlwaysOnTop(true);
}

function setWidgetAlwaysOnTop(value) {
  clearTimeout(revealTimer);
  widgetAlwaysOnTop=value;
  if (widget && !widget.isDestroyed()) {
    if (value && widget.isVisible()) {
      widget.showInactive();
      raisePinnedWindow(widget);
    } else {
      widget.setAlwaysOnTop(value);
      if (widget.isVisible()) widget.moveTop();
    }
  }
  savePreferences();
  notifyHome();
}

function publish(effect) {
  if (!widget || widget.isDestroyed() || !widget.ready) return;
  const pot=selectedPot();
  if (!pot) { widget.hide(); return; }
  widget.webContents.send('widget:state',{
    pot,day:garden.day,revision:garden.revision,clock:garden.clock,connectionStatus,
    effect:widget.isVisible() && effect?.potId===pot.id ? effect : undefined,
  });
}

function ensureWidget() {
  if (opening) return opening;
  if (widget && !widget.isDestroyed() && widget.ready) return Promise.resolve(widget);
  const win=new BrowserWindow({
    ...widgetBounds(),title:'窗边番薯桌面摆件',show:false,frame:false,transparent:true,
    focusable:false,resizable:false,fullscreenable:false,skipTaskbar:true,hasShadow:false,alwaysOnTop:widgetAlwaysOnTop,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,navigateOnDragDrop:false},
  });
  widget=win;
  const url=widgetUrl();
  restrictNavigation(win,destination=>destination===url);
  win.webContents.on('context-menu',()=>{
    let closed=false, selected;
    function runSelected() {
      if (!closed || !selected) return;
      const action=selected;
      selected=undefined;
      setImmediate(()=>{ if (widget===win && !win.isDestroyed()) action(); });
    }
    const choose=action=>()=>{
      selected=action;
      runSelected();
    };
    const menu=Menu.buildFromTemplate([
      {id:'close-widget',label:'关闭摆件',click:choose(closeWidget)},
      {id:'pin-widget',label:'保持置顶',click:choose(()=>setWidgetAlwaysOnTop(true))},
      {id:'unpin-widget',label:'关闭置顶',click:choose(()=>setWidgetAlwaysOnTop(false))},
    ]);
    menu.popup({window:win,callback:()=>{
      closed=true;
      runSelected();
    }});
  });
  win.once('closed',()=>{ if (widget===win) widget=undefined; });
  opening=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>{ if (!win.isDestroyed()) win.destroy(); },6000);
    resolveWidget=()=>{
      clearTimeout(timeout);
      win.ready=true;
      publish();
      resolve(win);
    };
    win.once('closed',()=>{
      clearTimeout(timeout);
      reject(new Error('桌面摆件未能启动。'));
    });
    void win.loadURL(url).catch(()=>{ if (!win.isDestroyed()) win.destroy(); });
  }).finally(()=>{
    opening=undefined;
    resolveWidget=undefined;
  });
  return opening;
}

function reveal(win) {
  clearTimeout(revealTimer);
  win.showInactive();
  raisePinnedWindow(win);
  if (!widgetAlwaysOnTop) {
    revealTimer=setTimeout(()=>{ if (!win.isDestroyed()) win.setAlwaysOnTop(false); },12000);
  }
}

async function showWidget(explicit=false) {
  if (!origin || phase!=='connected') return {message:'请先连接服务器'};
  if (!selectedPot() && explicit) {
    const response=await fetch(`${origin}/api/garden`,{signal:AbortSignal.timeout(2000)});
    if (response.ok) garden=await response.json();
  }
  if (!selectedPot()) return {message:'请先选择一盆。'};
  wantWidget=true;
  const win=await ensureWidget();
  if (!wantWidget || !selectedPot()) return {message:'桌面摆件已隐藏。'};
  if (explicit) {
    win.setBounds(widgetBounds());
    reveal(win);
  } else {
    win.showInactive();
    if (widgetAlwaysOnTop) raisePinnedWindow(win);
  }
  publish();
  savePreferences();
  notifyHome();
  return {message:'这一盆已显示在电脑桌面。'};
}

function applyStream(name,data) {
  if (name==='snapshot') {
    garden=data.garden;
    connectionStatus='';
    publish(data.effect);
    if (wantWidget && selectedPot() && !widget?.isVisible()) void showWidget().catch(()=>{});
  } else if (name==='clock' && data.revision===garden?.revision) {
    garden.clock=data.clock;
    publish();
  }
}

async function connectGarden(target,generation) {
  while (!quitting && attempt===generation) {
    const stream=new AbortController();
    connection=stream;
    const timeout=setTimeout(()=>stream.abort(),2500);
    try {
      const response=await fetch(`${target}/api/events`,{signal:stream.signal,redirect:'error'});
      clearTimeout(timeout);
      if (!response.ok) {
        const {error}=await response.json();
        throw new Error(error);
      }
      if (attempt!==generation || quitting) return;
      if (phase!=='connected') { phase='connected'; detail=''; loadHome(); }
      const input=Readable.fromWeb(response.body);
      const lines=createInterface({input,crlfDelay:Infinity});
      let name='';
      for await (const line of lines) {
        if (attempt!==generation || quitting) break;
        if (line.startsWith('event: ')) name=line.slice(7);
        if (line.startsWith('data: ')) applyStream(name,JSON.parse(line.slice(6)));
      }
      if (attempt===generation && !quitting) throw new Error('与种植服务的连接已断开。');
    } catch (error) {
      if (attempt===generation && !quitting) {
        const catchingUp=error.message==='正在时光飞逝……';
        connectionStatus=catchingUp?error.message:'等待种植服务';
        publish();
        if (!catchingUp) {
          phase='disconnected';
          detail='与种植服务的连接已断开。';
          loadHome();
        }
      }
    } finally {
      clearTimeout(timeout);
      stream.abort();
    }
    if (!quitting && attempt===generation) await delay(900);
  }
}

async function beginConnection() {
  const generation=++attempt;
  connection?.abort();
  phase='connecting';
  detail=mode==='local'?'正在查找本地种植服务……':'正在连接服务器……';
  loadHome();
  try {
    const target=mode==='local'?await connectLocal(()=>{
      if (attempt===generation) { detail='正在启动本地种植服务……'; loadHome(); }
    }):await connectRemote(remoteAddress,remotePort);
    if (quitting || attempt!==generation) return;
    const next=new URL(target).origin;
    if (next!==origin) {
      widget?.destroy();
      garden=undefined;
    }
    origin=next;
    phase='connected';
    detail='';
    editingConnection=false;
    loadHome();
    void connectGarden(origin,generation);
  } catch (error) {
    if (quitting || attempt!==generation) return;
    widget?.hide();
    phase='disconnected';
    detail=error.message;
    loadHome();
  }
}

function fromHome(event) {
  return home && event.sender===home.webContents && event.senderFrame?.url===homeUrl();
}

function fromConnection(event) {
  return home && event.sender===home.webContents && isConnectionPage(event.senderFrame?.url);
}

function fromWidget(event) {
  return widget && event.sender===widget.webContents && event.senderFrame?.url===widgetUrl();
}

function finishWidgetDrag() {
  const moved=widgetDrag?.moved;
  widgetDrag=undefined;
  if (!moved || !widget || widget.isDestroyed()) return;
  const [x,y]=widget.getPosition();
  placement='custom';
  position={x,y};
  const bounds=widgetBounds();
  position={x:bounds.x,y:bounds.y};
  widget.setBounds(bounds);
  savePreferences();
  notifyHome();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance',()=>{ if (app.isReady()) showHome(); });
  app.on('activate',showHome);
  app.on('window-all-closed',()=>{ /* The desktop app remains available from the tray. */ });
  app.on('before-quit',()=>{
    quitting=true;
    clearTimeout(revealTimer);
    connection?.abort();
    savePreferences();
  });
  app.whenReady().then(()=>{
    const icon=nativeImage.createFromPath(path.resolve(__dirname,'../room-art/clay-v2.png')).resize({width:20});
    tray=new Tray(icon);
    tray.setToolTip('窗边番薯');
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'打开种植角',click:showHome},
      {label:'显示桌面摆件',click:()=>{
        void showWidget(true).then(()=>{ if (!widget?.isVisible()) showHome(); }).catch(showHome);
      }},
      {label:'退出桌面客户端',click:()=>app.quit()},
    ]));
    tray.on('click',showHome);
    ipcMain.handle('home:connection',event=>{
      if (!fromHome(event)) return;
      editingConnection=true;
      loadHome();
    });
    ipcMain.handle('connection:state',event=>fromConnection(event)?connectionView():null);
    ipcMain.handle('connection:open',event=>{
      if (!fromConnection(event)) return;
      editingConnection=true;
      loadHome();
    });
    ipcMain.handle('connection:close',event=>{
      if (!fromConnection(event)) return;
      editingConnection=false;
      loadHome();
    });
    ipcMain.handle('connection:save',async (event,settings)=>{
      if (!fromConnection(event) || !['local','remote'].includes(settings?.mode)) return;
      try {
        if (settings.mode==='local') saveLocalPort(settings.port);
        else {
          const address=serverHost(settings.address);
          remotePort=portNumber(settings.port);
          remoteAddress=address;
        }
        mode=settings.mode;
        savePreferences();
        void beginConnection();
      } catch (error) {
        detail=error.message;
        loadHome();
      }
    });
    ipcMain.on('widget:ready',event=>{
      if (fromWidget(event)) resolveWidget?.();
    });
    ipcMain.on('widget:drag-start',(event,x,y)=>{
      if (!fromWidget(event) || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const [left,top]=widget.getPosition();
      widgetDrag={x,y,left,top,moved:false};
    });
    ipcMain.on('widget:drag-move',(event,x,y)=>{
      if (!fromWidget(event) || !widgetDrag || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const dx=x-widgetDrag.x,dy=y-widgetDrag.y;
      if (!widgetDrag.moved && Math.hypot(dx,dy)<4) return;
      widgetDrag.moved=true;
      widget.setPosition(Math.round(widgetDrag.left+dx),Math.round(widgetDrag.top+dy));
    });
    ipcMain.on('widget:drag-end',event=>{
      if (fromWidget(event)) finishWidgetDrag();
    });
    ipcMain.handle('home:widget-status',event=>fromHome(event)?widgetStatus():null);
    ipcMain.handle('home:widget-show',event=>fromHome(event)?showWidget(true):null);
    ipcMain.handle('home:widget-pin',async (event,value)=>{
      if (!fromHome(event) || typeof value!=='boolean') return null;
      if (value && !widget?.isVisible()) {
        const result=await showWidget(true);
        if (!widget?.isVisible()) return {...widgetStatus(),message:result.message};
      }
      setWidgetAlwaysOnTop(value);
      return {...widgetStatus(),message:value?'桌面摆件已保持置顶。':'已关闭摆件置顶。'};
    });
    ipcMain.handle('home:widget-hide',event=>{
      if (!fromHome(event)) return null;
      closeWidget();
      return {message:'桌面摆件已隐藏。'};
    });
    ipcMain.handle('home:widget-place',(event,next)=>{
      if (!fromHome(event) || !placements.includes(next)) return null;
      placement=next;
      position=undefined;
      widgetDrag=undefined;
      widget?.setBounds(widgetBounds());
      savePreferences();
      notifyHome();
      return placement;
    });
    screen.on('display-metrics-changed',()=>widget?.setBounds(widgetBounds()));
    screen.on('display-removed',()=>widget?.setBounds(widgetBounds()));
    showHome().webContents.once('did-finish-load',()=>{ void beginConnection(); });
  });
}
