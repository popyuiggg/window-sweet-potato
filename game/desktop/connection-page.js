const query=selector=>document.querySelector(selector);
const bridge=window.gardenConnection;
const form=query('#connection-form');
const address=query('#server-address');
const port=query('#server-port');
const remote=query('[name="mode"][value="remote"]');
const local=query('[name="mode"][value="local"]');
let state,draft,lastMode;

function showFields() {
  const isRemote=remote.checked;
  address.readOnly=!isRemote;
  address.value=isRemote?draft.remoteAddress:state.localHost;
  port.value=isRemote?draft.remotePort:draft.localPort;
  query('#local-hint').hidden=isRemote;
  lastMode=isRemote?'remote':'local';
}

function rememberFields() {
  if (lastMode==='remote') {
    draft.remoteAddress=address.value;
    draft.remotePort=port.value;
  } else draft.localPort=port.value;
}

function render(next) {
  if (!next) return;
  const opening=next.editing && (!state || !state.editing);
  state=next;
  if (opening) {
    draft={...next};
    remote.checked=next.mode==='remote';
    local.checked=!remote.checked;
    showFields();
  }
  form.hidden=!next.editing;
  query('#connection-welcome').hidden=next.editing;
  query('#welcome-title').textContent=next.phase==='connecting'?'正在连接种植服务……':'请先连接服务器';
  for (const selector of ['#welcome-detail','#connection-feedback']) {
    const feedback=query(selector);
    feedback.textContent=next.detail;
    feedback.hidden=!next.detail;
  }
  query('#connect').disabled=next.phase==='connecting';
}

if (bridge) {
  bridge.onUpdate(render);
  void bridge.state().then(result=>{ if (!state) render(result); });
  query('#open-connection').onclick=()=>bridge.open();
  query('#connection-settings').onclick=()=>bridge.open();
  query('#close-connection').onclick=()=>bridge.close();
  for (const field of [local,remote]) field.onchange=()=>{
    rememberFields();
    showFields();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    rememberFields();
    void bridge.save({mode:remote.checked?'remote':'local',address:address.value,port:port.value});
  };
}
