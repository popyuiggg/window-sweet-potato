import { createView, drawSeedGhost, drawPotGhost, loadArt, paintBrand, paintTool, paintPotIcon, stackLayout, windowState, seasonNames } from './pixel.js';

const query = selector => document.querySelector(selector);
const canvas = query('#scene');
const lampSwitch = query('#lamp-switch');
const view = createView(canvas);
const dropTargets = query('#drop-targets');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const toolNames = { water: '普通水', fertilize: '肥料水', cut: '剪刀', loosen: '筷子', shovel: '小铲子', spray_pesticide: '杀虫剂' };
let garden, selection, tool, cut, hover, effect, busy, frame, armed;
let selectedCutting, drag, avoidClickUntil = 0;
let wiltedCuttings=new Set();
let pendingMove, moveFrame, syncing;
let soilView = false;
let boxOpen = false;
let parcelFocus;
const windowPreview = {};
const leafHistoryKey = 'window-sweet-potato-leaf-days';
const modeKey='window-sweet-potato-developer';
const playTabs=[...document.querySelectorAll('[data-play-tab]')];
let developer=false;
let playPanel='tools';
try { developer=localStorage.getItem(modeKey)==='true'; }
catch { /* The mode can still be changed for this page. */ }

function savedLeafDays() {
  try { return JSON.parse(localStorage.getItem(leafHistoryKey)) || {}; }
  catch { return {}; }
}

let leafHistory = savedLeafDays();

function applyLeafDays(snapshot, previous) {
  const updated = {};
  for (const { id, plant } of snapshot.pots) {
    if (!plant) continue;
    const key = `${id}:${plant.since}`;
    const history = leafHistory[key];
    const older = previous?.pots.find(pot => pot.id === id && pot.plant?.since === plant.since)?.plant;
    const stopped = plant.leafStopDay ?? (plant.stress >= 65 ? history?.stopped ?? snapshot.day : undefined);
    const observedDay = stopped ?? snapshot.day;
    const rate = Math.min(3, Math.max(1, plant.tips.length));
    const births = {};
    for (const node of plant.nodes) {
      if (!node.leaf) continue;
      const inferred = observedDay - Math.floor((plant.sequence - node.id) / rate);
      const firstSeen = older && node.id > older.sequence ? Math.max(previous.day + 1, inferred) : inferred;
      node.bornDay ??= history?.births?.[node.id] ?? Math.max(plant.since, Math.min(observedDay, firstSeen));
      births[node.id] = node.bornDay;
    }
    plant.leafStopDay = stopped;
    updated[key] = { births, stopped };
  }
  leafHistory = updated;
  try { localStorage.setItem(leafHistoryKey, JSON.stringify(updated)); }
  catch { /* The current session can still show leaf development. */ }
}

function el(tag, value, css) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (css) element.className = css;
  return element;
}

function syncInterface() {
  document.body.dataset.ui=developer?'dev':'play';
  query('#dev-toggle').setAttribute('aria-pressed',String(developer));
  const controls=query('#garden-controls');
  const host=query(developer?'#workbench':'#play-dock');
  if (controls.parentElement!==host) host.prepend(controls);
  for (const tab of playTabs) {
    const selected=tab.dataset.playTab===playPanel;
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex=selected?0:-1;
    const panel=document.getElementById(tab.getAttribute('aria-controls'));
    panel.hidden=!developer && !selected;
    if (developer) panel.removeAttribute('role');
    else panel.setAttribute('role','tabpanel');
  }
  if (!developer && playPanel==='notes') query('#notes').open=true;
}

function showPlayPanel(name) {
  playPanel=name;
  syncInterface();
}

function button(label, click, css = '') {
  const element = el('button', label, `button ${css}`);
  element.type = 'button';
  element.addEventListener('click', click);
  return element;
}

function dropdown(values, current, label) {
  const field = el('select');
  field.setAttribute('aria-label', label);
  for (const [id, description] of values) {
    const option = el('option', description);
    option.value = id;
    field.append(option);
  }
  if (current !== undefined) field.value = current;
  return field;
}

function currentPot() { return garden?.pots.find(pot => pot.id === selection); }
function potName(id) { return garden.pots.find(pot => pot.id === id)?.name || ''; }
function itemName(kind) { return garden.catalog.find(item => item.kind === kind)?.name || ''; }
function emptyPots() { return garden.pots.filter(pot => !pot.plant); }
function isDisplayed(pot) { return Number.isFinite(pot?.deskX); }
function deskPots() { return garden.desk.map(entry=>garden.pots.find(pot=>pot.id===entry.potId)); }
function potLabel(pot) { return `${pot.name} ${garden.pots.indexOf(pot)+1}`; }
function potAction(action, options = {}) { return play(action, { potId: selection, ...options }); }
function option(name) { return armed?.tool === name && armed.potId === selection; }
function leafDay(state = garden) { return state.day+(state.clock?.elapsed ?? 0)/(state.clock?.daySeconds || 86400); }
function currentWindow() { return windowState(garden?.day,developer?windowPreview:undefined); }
function lampIsOn() { return garden?.lampLit===true; }
function viewOptions() { return { section: soilView, boxOpen, parcelFocus, selectedCutting, wiltedCuttings, digPreview: option('shovel'), window: currentWindow() }; }
function selectedCut() { return tool === 'cut' ? option('cut') ? cut : hover : null; }

function readout(text, error = false) {
  const feedback = query('#feedback');
  feedback.textContent = text;
  feedback.classList.toggle('error', error);
}

function selectPot(id) {
  selection = id;
  cut = hover = armed = null;
  soilView = false;
  effect = undefined;
  cancelAnimationFrame(frame);
  render();
}

function clearPotFocus() {
  if (selection!==null) selectPot(null);
}

function install(snapshot) {
  if (garden && (snapshot.resetGeneration ?? 0)!==(garden.resetGeneration ?? 0)) {
    if (drag) endDrag({pointerId:drag.pointer});
    selection=tool=cut=hover=armed=effect=parcelFocus=selectedCutting=undefined;
    boxOpen=soilView=false;
    leafHistory={};
    cancelAnimationFrame(frame);
  }
  applyLeafDays(snapshot, garden);
  if (garden && snapshot.revision !== garden.revision) armed = null;
  if (!garden && !developer && snapshot.starter==='used') selection=null;
  garden = snapshot;
  if (!garden.cuttings.some(item => item.id === selectedCutting)) selectedCutting = undefined;
  if (!garden.deliveries.some(item=>item.id===parcelFocus && !item.opened)) parcelFocus=undefined;
  if (selection!==null && !currentPot()) selection = garden.pots[0]?.id ?? null;
  if (cut && !currentPot()?.cuts.some(item => item.nodeId === cut)) cut = null;
  hover = null;
  render();
}

function animation(action, previous, params) {
  if (reducedMotion.matches) return;
  const lengths = { open_starter: 750, plant_starter: 680, next_day: 560, cut: 330, water: 650, fertilize: 650, loosen: 690, open_parcel: 720, shovel: 890, spray_pesticide: 650 };
  const duration = lengths[action];
  if (!duration) return;
  cancelAnimationFrame(frame);
  const start = performance.now();
  effect = {
    type: action, previousDay: leafDay(previous), potId:params.potId, nodeId:params.nodeId,
    previousPots:new Map(previous.pots.map(pot=>[pot.id,pot])),
    basket: params.potId === 'basket',
    previousWater: previous.nurseryWater,
    previousLeaves: previous.fallenLeaves ?? [],
    previousLeafIds: new Set(previous.fallenLeaves?.map(leaf=>leaf.id)),
    previousHarvest:action==='next_day' ? new Map(previous.harvest.map(crop=>[crop.id,crop])) : undefined,
    kind: previous.deliveries.find(item => item.id === params.parcelId)?.kind,
    parcelId:params.parcelId,
    previousStack:new Map(stackLayout(previous).map(box=>[box.id,box])),
  };
  function step(now) {
    const t = Math.max(0, Math.min(1, (now - start) / duration));
    if (t === 1) effect = undefined;
    view.draw(garden, currentPot(), selectedCut(), effect, t * (2 - t), viewOptions());
    if (effect) frame = requestAnimationFrame(step);
  }
  step(start);
}

function cutAt(nodeId) {
  const pot = currentPot();
  if (busy || !pot?.cuts.some(item => item.nodeId === nodeId)) return;
  if (option('cut') && armed.nodeId === nodeId) {
    void potAction('cut', { nodeId });
    return;
  }
  cut = nodeId;
  hover = null;
  armed = { tool: 'cut', potId: selection, nodeId };
  renderSceneActions(pot);
  draw();
}

function shovelAt() {
  const pot = currentPot();
  if (busy || !pot?.plant) return;
  if (option('shovel')) { void potAction('shovel'); return; }
  armed = { tool: 'shovel', potId: selection };
  if (pot.kind === 'harvest') soilView = true;
  render();
}

async function play(action, params = {}) {
  if (busy || !garden) return false;
  busy = true;
  const previous = garden;
  try {
    const response = await fetch('/api/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, action, revision: garden.revision }),
    });
    const result = await response.json();
    if (result.garden) {
      if (response.ok && ['transplant', 'plant_harvest', 'place_pot'].includes(action)) selection = params.potId;
      if (response.ok && (action==='open_parcel' || action==='open_starter')) boxOpen=false;
      install(result.garden);
    }
    if (!response.ok) { readout(result.error, true); return false; }
    readout(result.message);
    animation(action, previous, params);
    return true;
  } catch {
    readout('本地种植角暂时连不上，请检查试玩是否还在运行。', true);
    return false;
  } finally { busy = false; }
}

function renderSceneActions(pot) {
  const row = query('#scene-actions');
  row.replaceChildren();
  if (garden.starter === 'parcel') {
    row.append(button('打开包裹', () => play('open_starter'), 'primary'), el('span', '窗边收到一个包裹。', 'instruction'));
    return;
  }
  if (garden.starter === 'held' && pot && !pot.plant) {
    row.append(button('种进这个盆', () => potAction('plant_starter'), 'primary'), el('span', '包裹里是一颗发芽的番薯。', 'instruction'));
    return;
  }
  if (garden.canRecover) row.append(button('再领一颗发芽番薯', () => play('recover'), 'primary'));
  if (!pot) {
    row.append(el('span',garden.starter==='held'?'选一个空盆，种下包裹里的发芽番薯。':'点花盆查看或照料。','instruction'));
    return;
  }
  if (!pot.plant) {
    row.append(el('span', '这是个空盆。可以移栽水培篮里的生根苗，或种下已发芽的红薯。', 'instruction'));
    return;
  }
  if (pot.plant.stress<65 && Number.isInteger(pot.plant.pestSince)) {
    if (pot.plant.pesticideDay) row.append(el('span','已喷药，次日生效。','instruction'));
    else row.append(button('喷杀虫剂',()=>potAction('spray_pesticide'),'small primary'));
  } else if (tool==='spray_pesticide') row.append(el('span','点有虫害的花盆或小虫喷药。','instruction'));
  if (tool === 'shovel') {
    const ripe = pot.kind === 'harvest' && pot.plant.crop >= 100;
    const preview = option('shovel');
    row.append(button(preview ? (ripe ? '挖出红薯' : '清盆') : '预览铲子', shovelAt, ripe ? 'primary' : 'danger'));
    row.append(el('span', preview ? (ripe ? '再点盆一次，挖出红薯并清盆。' : '再点盆一次，就会清出植株。') : '点一下花盆，预览清盆或收获。', 'instruction'));
    return;
  }
  if (pot.plant.stress >= 65) { row.append(el('span', '番薯藤已经枯萎。可以用小铲子清盆。', 'instruction')); return; }
  if (tool === 'cut') {
    const choice = pot.cuts.find(item => item.nodeId === cut) || pot.cuts.at(-1);
    if (!choice) { row.append(el('span', '等番薯长出新节，就可以选剪口。', 'instruction')); return; }
    cut = choice.nodeId;
    const select = dropdown(pot.cuts.map(item => [item.nodeId, `藤节 ${item.nodeId} · ${item.label}`]), cut, '剪口');
    const preview = option('cut');
    const trim = button(preview ? (choice.count < 2 ? '摘心' : '剪下这里') : '确认剪口', () => cutAt(cut), 'primary');
    select.onchange = () => cutAt(Number(select.value));
    row.append(select, trim);
    row.append(el('span', preview ? `${choice.label}。再点同一处就剪下。` : pot.plant.regrowth ? '修剪后的藤正在准备分出侧枝。' : '点藤节或叶片确定剪口。', 'instruction'));
    return;
  }
  if (tool!=='spray_pesticide' && (tool || !isDisplayed(pot))) row.append(button({ water: '浇普通水', fertilize: '浇肥料水', loosen: '松开表土' }[tool||'water'], () => potAction(tool||'water'), 'primary'));
  const detail = el('div', undefined, 'grow-details');
  detail.dataset.devOnly='';
  const plant = pot.plant;
  const air = plant.compaction > 57 ? '表土板结' : '表土透气';
  detail.append(el('span',soilWaterText(plant.water),'soil-water'), el('span', `养分 ${plant.nutrients}%`), el('span', air));
  if (pot.kind === 'harvest') detail.append(el('strong', plant.crop >= 100 ? '红薯成熟了' : `结薯 ${plant.crop}%`));
  if (plant.stress > 14) detail.append(el('strong', plant.stress >= 60 ? '濒危 · 还能救' : plant.stress > 37 ? '新梢萎蔫' : '部分叶片发黄'));
  row.append(detail);
}

function percent(value) { return String(Math.round(value*10)/10); }
function soilState(water) { return water<24?'土偏干':water>90?'土过湿':'土湿润'; }
function soilWaterText(water) {
  return `${soilState(water)} · 水分 ${percent(water)}%`;
}

function renderCareAlert(pot) {
  const alert = query('#care-alert');
  const plant = pot?.plant;
  if (!plant || plant.stress >= 65) { alert.hidden=true; return; }
  const capacity = pot.kind === 'harvest' ? 54 : 25;
  const checks = [
    [plant.water < 23,'盆土缺水','点盆浇普通水'],
    [plant.water > 92,'盆土过湿','先等盆土稍干'],
    [plant.compaction > 72,'表土板结','用筷子松土'],
    [plant.nodes.length - 1 > capacity,'枝叶太密','剪去一段太密的侧藤'],
    [Number.isInteger(plant.pestSince),'藤叶有虫害',plant.pesticideDay?'已喷药，次日生效':'用杀虫剂喷洒藤叶'],
  ].filter(([applies])=>applies);
  const causes = pot.health?.causes ?? checks.map(([,cause])=>cause);
  const advice = pot.health?.advice ?? checks[0]?.[2] ?? '维持土壤湿润和透气';
  alert.hidden = causes.length === 0 && plant.stress < 15;
  alert.classList.toggle('critical',plant.stress >= 60);
  const status = plant.stress >= 60 ? '濒危。' : plant.stress >= 38 ? '正在萎蔫。' : '';
  alert.textContent = `${status}${causes.length ? `${causes.join('、')}。${advice}。` : '土壤条件已改善，维持照料，叶色会慢慢恢复。'}`;
}

function renderGrowthTime(pot) {
  const area = query('#growth-time');
  area.replaceChildren();
  area.hidden = pot?.kind !== 'harvest' || !pot.plant;
  if (area.hidden) return;
  const plant = pot.plant;
  const crop = plant.crop;
  const age = garden.day - plant.since;
  const stage = crop >= 100 ? '可收获' : crop > 0 ? '块根膨大' : age >= 3 ? '开始结薯' : '扎根长藤';
  const row = el('div', undefined, 'growth-label');
  row.append(el('strong', stage));
  if (crop < 100 && plant.stress < 65) {
    const rate = plant.nutrients > 79 ? 8 : plant.nutrients > 22 ? 17 : 11;
    const days = Math.max(0, 3 - age) + Math.ceil((100 - crop) / rate);
    row.append(el('span', `${plant.stress >= 32 || plant.water < 22 || plant.water > 91 ? '恢复后约' : '约'} ${days} 个模拟日`));
  } else row.append(el('span', crop >= 100 ? '用小铲子收获' : '藤已枯萎'));
  const progress = el('progress');
  progress.max = 100;
  progress.value = crop;
  progress.setAttribute('aria-label', `块根成熟度 ${crop}%`);
  area.append(row, progress);
}

function renderNursery() {
  const area = query('#nursery');
  query('#capacity').textContent = `${garden.nursery.length} / ${garden.capacity}`;
  const water = garden.nurseryWater ?? (garden.nursery.length ? Math.max(...garden.nursery.map(seed=>seed.water ?? 0)) : 100);
  const reservoir = el('div',undefined,`nursery-water${water < 22 ? ' low' : ''}`);
  const level = el('progress');level.value=water;level.max=100;level.setAttribute('aria-label','水培篮水位');
  reservoir.append(el('span',reservoirText(water)),level);
  const slots = el('div', undefined, 'slots');
  for (let index = 0; index < garden.capacity; index++) {
    const seed = garden.nursery[index];
    const slot = el('div', undefined, `slot${seed ? '' : ' empty'}`);
    if (!seed) { slot.textContent = `苗位 ${index + 1} · 空`; slots.append(slot); continue; }
    const title = el('div', undefined, 'slot-title');
    const dead = seed.stress >= 65;
    const condition = dead ? '已枯萎' : seed.stress >= 38 ? '缺水萎蔫' : seed.roots >= 100 ? '已长出白根' : '生根中';
    title.append(el('strong', `苗位 ${index + 1}`), el('span', `${condition}${seed.nodes ? ` · ${seed.nodes} 节` : ''}`));
    slot.append(title);
    if (!dead && seed.roots < 100) {
      const roots = el('span',`生根 ${percent(seed.roots)}%`,'root-progress');
      roots.dataset.seedId = seed.id;
      slot.append(roots);
    }
    if (typeof seed.daysLeft === 'number') slot.append(el('p',seed.daysLeft ? `还可育苗 ${seed.daysLeft} 天` : '再过一天会清出育苗篮','slot-age'));
    if (dead) {
      slot.append(button('移除枯苗', () => play('discard_seedling',{ seedlingId:seed.id }), 'small danger'));
    } else if (seed.roots >= 100) {
      const actions = el('div', undefined, 'inline-actions');
      if (!seed.orderId) {
        const book = dropdown(garden.catalog.map(item => [item.kind, item.name]), 'harvest', '要订购的花盆');
        actions.append(book, button('订盆', () => play('order_pot', { seedlingId: seed.id, kind: book.value }), 'small'));
      }
      if (emptyPots().length) {
        const targets = dropdown(emptyPots().map(pot => [pot.id, pot.name]), emptyPots().find(pot => pot.kind === 'harvest')?.id, '移栽目标');
        actions.append(targets, button('移栽', () => play('transplant', { seedlingId: seed.id, potId: targets.value }), 'small'));
      }
      if (actions.childElementCount) slot.append(actions);
    }
    slots.append(slot);
  }
  area.replaceChildren(reservoir,slots);
  const actions = el('div', undefined, 'inline-actions cutting-tray');
  for (const item of garden.cuttings) {
    const pickup=button(`捡起 ${item.nodes} 节藤入篮`,()=>play('put_in_basket',{cuttingId:item.id}),'small');
    if (Number.isFinite(item.expiresAt)) {
      const countdown=el('span',undefined,'cutting-expiry');
      countdown.dataset.cuttingId=item.id;
      pickup.append(countdown);
    }
    actions.append(pickup);
  }
  actions.append(button('给篮子补水', () => play('water', { potId: 'basket' }), 'small'));
  area.append(actions);
  renderCuttingCountdown();
}

function renderCatalog() {
  const catalog=query('#pot-catalog');
  const small=garden.catalog.filter(item=>item.kind!=='harvest');
  const harvest=garden.catalog.find(item=>item.kind==='harvest');
  query('#catalog-count').textContent=`${small.length} 种`;
  const owned=new Map();
  for (const pot of garden.pots) owned.set(pot.kind,(owned.get(pot.kind) ?? 0)+1);
  function card(item) {
    const tile=el('li',undefined,'catalog-pot');
    tile.dataset.kind=item.kind;
    const sprite=el('canvas');
    sprite.width=42;
    sprite.height=34;
    sprite.setAttribute('aria-hidden','true');
    paintPotIcon(sprite,item.kind);
    const count=owned.get(item.kind);
    tile.append(sprite,el('span',item.name));
    if (count) tile.append(el('small',`已有 ${count}`));
    return tile;
  }
  const grid=el('ul',undefined,'catalog-grid');
  grid.append(...small.map(card));
  catalog.replaceChildren(grid,el('p','生根苗可以订购花盆。','catalog-hint'));
  if (harvest) {
    const large=el('ul',undefined,'catalog-grid catalog-large');
    large.append(card(harvest));
    catalog.append(el('h3','收获用盆'),large);
  }
}

function renderCuttingCountdown() {
  if (!garden) return false;
  const now=Date.now();
  const simulated=leafDay()*86400;
  const wilted=new Set();
  for (const countdown of document.querySelectorAll('.cutting-expiry')) {
    const cutting=garden.cuttings.find(item=>item.id===countdown.dataset.cuttingId);
    if (!cutting) continue;
    const wall=(cutting.expiresAt-now)/1000;
    const game=Number.isFinite(cutting.expiresInGarden)?cutting.expiresInGarden-simulated:Infinity;
    const seconds=Math.max(0,Math.ceil(Math.min(wall,game)));
    if (seconds<=3600) wilted.add(cutting.id);
    const clock=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
      .map(part=>String(part).padStart(2,'0')).join(':');
    const text=seconds ? `剩 ${clock}` : '已到期';
    if (countdown.textContent!==text) countdown.textContent=text;
    countdown.parentElement.disabled=seconds===0;
  }
  if (wilted.size===wiltedCuttings.size && [...wilted].every(id=>wiltedCuttings.has(id))) return false;
  wiltedCuttings=wilted;
  return true;
}

function reservoirText(water) { return `水位 ${percent(water)}%${water<22?' · 需要补水':''}`; }

function formatClockDuration(seconds) {
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
    .map(part=>String(part).padStart(2,'0')).join(':');
}

function renderClock() {
  const clock = query('#live-clock');
  const running = Boolean(garden.clock?.running);
  const elapsed = Math.floor(garden.clock?.elapsed ?? 0);
  clock.setAttribute('aria-pressed',String(running));
  clock.textContent = running ? '暂停自然时间' : '开启自然时间';
  const phase = query('#clock-phase');
  phase.hidden = !running && !elapsed;
  phase.textContent = `${formatClockDuration(elapsed)} / ${formatClockDuration(garden.clock?.daySeconds ?? 86400)}`;
}

function syncTime(snapshot) {
  garden.clock = snapshot.clock;
  garden.nurseryWater = snapshot.nurseryWater;
  for (const [index,pot] of garden.pots.entries()) {
    if (pot.plant) pot.plant.water = snapshot.pots[index].plant.water;
    pot.health = snapshot.pots[index].health;
  }
  for (const [index,seed] of garden.nursery.entries()) seed.roots = snapshot.nursery[index].roots;
  renderClock();
  renderWindowLabel();
  const pot = currentPot();
  const field = query('.soil-water');
  if (field && pot?.plant) field.textContent = soilWaterText(pot.plant.water);
  renderSceneHeader(pot);
  renderCareAlert(pot);
  renderGrowthTime(pot);
  const reservoir = query('.nursery-water');
  reservoir.firstElementChild.textContent = reservoirText(garden.nurseryWater);
  reservoir.lastElementChild.value = garden.nurseryWater;
  reservoir.classList.toggle('low',garden.nurseryWater<22);
  for (const roots of document.querySelectorAll('.root-progress')) {
    const seed = garden.nursery.find(item => item.id === roots.dataset.seedId);
    if (seed.roots >= 100) { renderNursery(); break; }
    roots.textContent = `生根 ${percent(seed.roots)}%`;
  }
  if (!effect) draw();
}

function renderPackages() {
  const area = query('#arrivals');
  const list = garden.deliveries.filter(item => !item.opened);
  area.hidden = list.length === 0;
  area.replaceChildren(el('h2', '包裹'));
  for (const item of list) {
    const row = el('div', undefined, 'list-row');
    row.append(el('span', itemName(item.kind)));
    if (item.eta <= garden.day) {
      const take=button(parcelFocus===item.id?'取出花盆':'拆开花盆包裹',()=>play('open_parcel',{parcelId:item.id}),'small primary');
      take.dataset.parcelId=item.id;
      row.append(take);
    }
    else row.append(el('span', `第 ${item.eta} 天到货`));
    area.append(row);
  }
}

function toggleHarvestBox() {
  boxOpen = !boxOpen;
  parcelFocus=undefined;
  renderPackages();
  renderHarvest();
  draw();
}

function focusParcel(id) {
  if (id==='starter-box') { void play('open_starter'); return; }
  if (parcelFocus===id) { void play('open_parcel',{parcelId:id}); return; }
  boxOpen=false;
  parcelFocus=id;
  readout('已打开包裹，点「取出花盆」收下。');
  renderPackages();
  renderHarvest();
  draw();
}

function renderHarvest() {
  const actions = query('#desk-actions');
  const toggle = button(boxOpen ? '合上泡沫箱' : '打开泡沫箱',toggleHarvestBox,'small');
  toggle.setAttribute('aria-expanded',String(boxOpen));
  actions.replaceChildren(toggle,el('span',`地瓜干 · ${garden.driedSweetPotatoes ?? 0} 条`,'count dried-stock'));
  if (garden.goldSweetPotatoes) {
    const gold=el('span',`金番薯 · ${garden.goldSweetPotatoes}`,'count gold-stock');
    if (garden.goldSweetPotatoes>12) gold.title='墙上展示 12 颗';
    actions.append(gold);
  }
  const fallen = garden.fallenLeaves ?? [];
  if (fallen.length) actions.append(button(`打扫桌面（${fallen.length} 片枯叶）`,()=>play('sweep_leaves'),'small'));
  const area = query('#produce');
  area.hidden = !boxOpen;
  area.replaceChildren();
  if (!boxOpen) return;
  const heading=el('div',undefined,'section-head');
  heading.append(el('h2','泡沫箱'),el('span',`箱内 ${garden.harvest.length} 颗`,'count'));
  area.append(heading);
  if (!garden.harvest.length) { area.append(el('p','箱子是空的。','box-note')); return; }
  for (const crop of garden.harvest) {
    const row = el('div', undefined, 'list-row');
    const item = el('div', undefined, 'box-item');
    item.dataset.cropStage=crop.spoiled?'spoiled':crop.sprouted?'sprouted':'fresh';
    const controls = el('div', undefined, 'box-controls');
    if (crop.sprouted && emptyPots().length) {
      const targets = dropdown(emptyPots().map(pot => [pot.id,pot.name]),emptyPots().some(pot=>pot.id===selection)?selection:undefined,'红薯种植目标');
      item.append(button(`发芽红薯 · ${crop.grams} 克`,()=>play('plant_harvest',{harvestId:crop.id,potId:targets.value}),'small primary'));
      controls.append(targets);
    } else {
      item.append(el('strong',`${crop.spoiled ? '坏薯' : crop.sprouted ? '发芽红薯' : '红薯'} · ${crop.grams} 克`));
    }
    const date = crop.spoiled ? '取走坏薯再放新收成' : crop.sprouted ? `${emptyPots().length ? '点发芽红薯即可种下 · ' : '需要空盆 · '}第 ${crop.spoilDay} 天前处理`
      : `第 ${crop.sproutDay} 天发芽 · 第 ${crop.spoilDay} 天前处理`;
    item.append(el('span',date,'box-note'));
    const take=button('取走',()=>play('take_harvest',{harvestId:crop.id}),'small');
    if (!crop.spoiled) take.title='取走后做成 3～4 条地瓜干';
    controls.append(take);
    row.append(item,controls);area.append(row);
  }
}

function renderNotes() {
  query('#note-count').textContent = String(garden.notes.length);
  const notes = query('#note-list');
  notes.replaceChildren();
  for (const note of garden.notes.slice(-15).reverse()) {
    const item = el('article');
    item.append(el('span', `${note.actor} · 第 ${note.day} 天${note.potId ? ` · ${potName(note.potId)}` : ''}`), el('p', note.text));
    notes.append(item);
  }
  query('#activity').replaceChildren(...garden.log.slice(-12).reverse().map(item => el('li', `第 ${item.day} 天 · ${item.actor} · ${item.message}`)));
}

function syncLampSwitch() {
  const lit=lampIsOn();
  lampSwitch.setAttribute('aria-pressed',String(lit));
  lampSwitch.title=lit?'关灯':'开灯';
}

function draw() {
  syncLampSwitch();
  view.draw(garden,currentPot(),selectedCut(),undefined,1,viewOptions());
}

function renderDesk(pot) {
  const panel=query('#pot-layout');
  const row=deskPots();
  panel.replaceChildren(el('span',`桌上 ${row.length} / ${garden.deskCapacity} 盆`,'count'));
  if (!pot || isDisplayed(pot)) {
    if (pot) {
      if (!pot.plant) panel.append(button('收起空盆',()=>potAction('store_pot'),'small'));
      const index=row.indexOf(pot);
      if (index>0) panel.append(button('左移',()=>potAction('move_pot',{x:row[index-1].deskX}),'small'));
      if (index<row.length-1) panel.append(button('右移',()=>potAction('move_pot',{x:row[index+1].deskX}),'small'));
    }
    const stored=garden.pots.filter(item=>!isDisplayed(item));
    if (stored.length) {
      if (developer) {
        const choose=dropdown(stored.map(item=>[item.id,potLabel(item)]),stored[0].id,'未摆放的花盆');
        panel.append(choose,button('摆放花盆',()=>selectPot(choose.value),'small'));
      } else {
        const shelf=el('details',undefined,'stored-pots');
        shelf.append(el('summary','未摆放的花盆'));
        const list=el('div',undefined,'stored-pot-list');
        list.append(...stored.map(item=>button(potLabel(item),()=>selectPot(item.id),'small')));
        shelf.append(list);
        panel.append(shelf);
      }
    }
    return;
  }
  const limit=pot.kind==='harvest'?3:garden.deskCapacity;
  const toReplace=Math.max(0,row.length+1-limit);
  const fields=Array.from({length:toReplace},(_,index)=>{
    const name=`换下第 ${index+1} 只盆`;
    const field=dropdown(row.map(item=>[item.id,potLabel(item)]),row.at(-1-index).id,name);
    const label=el('label',name);
    label.append(field);
    panel.append(label);
    return field;
  });
  panel.append(button(toReplace?'换上桌':'摆上桌',
    ()=>potAction('place_pot',{replacePotIds:fields.map(field=>field.value)}),'small primary'));
}

function renderWindowLabel() {
  const normal=windowState(garden?.day);
  const selected=windowState(garden?.day,windowPreview);
  const preview=Number.isInteger(windowPreview.season)||Boolean(windowPreview.period);
  query('#window-summary').textContent = `窗景 · ${selected.label}`;
  query('#window-calendar').textContent = preview ? '窗景预览 · 不推进种植日' : `第 ${normal.year} 年 · ${seasonNames[normal.season]}季第 ${normal.seasonalDay} 日 · ${normal.clockLabel}`;
}

function renderSceneHeader(pot) {
  const heading=query('#view-heading');
  const subtitle=query('#scene-subtitle');
  const title=!developer && pot ? potLabel(pot) : '窗边种植角';
  const plant=pot?.plant;
  const age=plant?`${Math.max(1,garden.day-plant.since+1)} 天株龄`:'空盆';
  const care=plant && !developer
    ? plant.stress>=65?'已枯萎':pot.kind==='harvest' && plant.crop>=100?'红薯成熟了':soilState(plant.water)
    : '';
  const pests=plant && plant.stress<65 && Number.isInteger(plant.pestSince)?(plant.pesticideDay?'已喷药，次日生效':'有虫害'):'';
  const status=pot?[developer?pot.name:'',age,pests,care,isDisplayed(pot)?'':'未摆上桌'].filter(Boolean).join(' · '):'';
  if (heading.textContent!==title) heading.textContent=title;
  if (subtitle.textContent!==status) subtitle.textContent=status;
}

function render() {
  const pot = currentPot();
  query('#day').textContent = `第 ${garden.day} 天`;
  renderClock();
  renderSceneHeader(pot);
  const overview=el('option','全部花盆');
  overview.value='';
  query('#pot-picker').replaceChildren(overview,...garden.pots.map((item, index) => {
    const option = el('option', `${item.name} ${index + 1}${isDisplayed(item)?'':'（未摆放）'}`); option.value = item.id; return option;
  }));
  query('#pot-picker').value = selection ?? '';
  renderWindowLabel();
  const section = query('#soil-view');
  section.hidden = pot?.kind !== 'harvest' || !isDisplayed(pot);
  section.textContent = soilView ? '看外观' : '看盆内';
  section.setAttribute('aria-pressed', String(soilView));
  for (const [kind, control] of Object.entries(tools)) control.setAttribute('aria-pressed', String(kind === tool));
  canvas.classList.toggle('cutting', tool === 'cut' && Boolean(pot?.plant));
  renderDesk(pot);
  renderSceneActions(pot);
  renderCareAlert(pot);
  renderGrowthTime(pot);
  renderNursery();
  renderCatalog();
  renderPackages();
  renderHarvest();
  renderNotes();
  syncLampSwitch();
  if (!effect) draw();
}

const tools = Object.fromEntries(Object.entries(toolNames).map(([kind, text]) => {
  const control = el('button', undefined, 'tool');
  control.type = 'button';
  const icon = el('canvas');
  icon.width = icon.height = 32;
  icon.setAttribute('aria-hidden', 'true');
  control.append(icon, el('span', text));
  control.onclick = () => { if (garden) { tool = tool === kind ? null : kind; cut = hover = armed = null; render(); } };
  query('#tools').append(control);
  return [kind, control];
}));

paintBrand(query('[data-brand]'));
query('#dev-toggle').onclick=()=>{
  developer=!developer;
  try { localStorage.setItem(modeKey,String(developer)); }
  catch { /* The toggle remains usable in this session. */ }
  syncInterface();
  if (garden) {
    renderSceneHeader(currentPot());
    renderDesk(currentPot());
    if (!effect) draw();
  }
};
const resetDialog=query('#reset-dialog');
const resetCancel=query('#reset-cancel');
const resetConfirm=query('#reset-confirm');
let resetStep,resetRevision;
const resetPrompts=[
  ['清空存档会删除所有花盆、植株、收获和留言。','继续确认'],
  ['种植日会回到第 1 天，桌上会收到一个新手包裹。','确认重新开始'],
  ['清空后无法在游戏内撤销。确定清空当前存档？','清空并重新开始'],
];
function renderResetConfirmation() {
  const [message,label]=resetPrompts[resetStep];
  query('#reset-progress').textContent=`第 ${resetStep+1} 次确认，共 3 次`;
  query('#reset-message').textContent=message;
  resetConfirm.textContent=label;
  resetConfirm.classList.toggle('destructive',resetStep===2);
  resetCancel.focus();
}
query('#reset-save').onclick=()=>{
  if (!developer || busy || !garden) return;
  resetStep=0;
  resetRevision=garden.revision;
  resetDialog.showModal();
  renderResetConfirmation();
};
resetCancel.onclick=()=>resetDialog.close();
resetDialog.oncancel=event=>{ if (busy) event.preventDefault(); };
resetConfirm.onclick=async ()=>{
  if (busy || !developer || !resetDialog.open) return;
  if (resetStep<2) {
    resetStep++;
    renderResetConfirmation();
    return;
  }
  busy=true;
  resetConfirm.disabled=resetCancel.disabled=true;
  try {
    const response=await fetch('/api/reset',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({confirmations:resetStep+1,revision:resetRevision}),
    });
    const result=await response.json();
    if (result.garden) install(result.garden);
    resetDialog.close();
    readout(response.ok?result.message:result.error,!response.ok);
  } catch {
    resetDialog.close();
    readout('暂时无法更新本地存档。',true);
  } finally {
    busy=false;
    resetConfirm.disabled=resetCancel.disabled=false;
  }
};
for (const [index,tab] of playTabs.entries()) {
  tab.onclick=()=>showPlayPanel(tab.dataset.playTab);
  tab.onkeydown=event=>{
    const direction=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if (!direction) return;
    event.preventDefault();
    const next=playTabs[(index+direction+playTabs.length)%playTabs.length];
    showPlayPanel(next.dataset.playTab);
    next.focus();
  };
}
syncInterface();
query('#pot-picker').onchange = event => selectPot(event.target.value || null);
query('#soil-view').onclick = () => { soilView = !soilView; render(); };
query('#window-season').onchange = event => {
  windowPreview.season=event.target.value === '' ? undefined : Number(event.target.value);
  renderWindowLabel();draw();
};
query('#window-period').onchange = event => {
  windowPreview.period=event.target.value || undefined;
  renderWindowLabel();draw();
};
query('#next-day').onclick = () => play('next_day');
query('#live-clock').onclick = () => play('set_clock', {running:!garden?.clock?.running});
lampSwitch.onclick=()=>{ if (garden) void play('set_lamp',{lit:!lampIsOn()}); };
lampSwitch.onpointermove=event=>{ if (event.pointerType==='mouse') view.pointer(event); };
lampSwitch.onpointerleave=()=>view.pointer(null);
query('#note-form').onsubmit = async event => {
  event.preventDefault();
  const input = query('#note-input');
  if (await potAction('post_note', { text: input.value })) input.value = '';
};

function dropPotAt(event) {
  const chip = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-drop-pot]');
  if (chip) return emptyPots().find(pot => pot.id === chip.dataset.dropPot)?.id;
  const pot=view.potAt(event,garden);
  if (pot && !pot.plant) return pot.id;
}

function startDrag(event) {
  canvas.setPointerCapture(drag.pointer);
  canvas.classList.add('grabbing');
  if (drag.pot) {
    drag.ghost=el('canvas',undefined,'pot-ghost');
    drag.ghost.width=120;
    drag.ghost.height=133;
    drag.ghost.setAttribute('aria-hidden','true');
    drawPotGhost(drag.ghost,drag.pot,leafDay());
    document.body.append(drag.ghost);
    moveDrag(event);
    return;
  }
  const choices = emptyPots().map(pot => {
    const choice = el('div',undefined,'drop-pot');
    choice.dataset.dropPot = pot.id;
    const icon=el('canvas');
    icon.width=22;
    icon.height=24;
    icon.setAttribute('aria-hidden','true');
    paintPotIcon(icon,pot.kind);
    choice.append(icon,el('span',`${potLabel(pot)}${isDisplayed(pot)?'':'（未摆放）'}`));
    return choice;
  });
  dropTargets.replaceChildren(el('span','拖到空盆','drop-label'),...choices);
  dropTargets.hidden = false;
  drag.ghost = el('canvas',undefined,'seed-ghost');
  drag.ghost.width = drag.ghost.height = 110;
  drag.ghost.setAttribute('aria-hidden','true');
  drawSeedGhost(drag.ghost,drag.seed,leafDay());
  document.body.append(drag.ghost);
  moveDrag(event);
}

function moveDrag(event) {
  const x = event.clientX, y = event.clientY;
  drag.ghost.style.transform = `translate3d(${x}px,${y}px,0) translate(-48%,-91%)`;
  if (drag.pot) {
    canvas.classList.toggle('drop-over',view.deskX(event)!==undefined);
    return;
  }
  const target = dropPotAt(event);
  if (target===drag.target) return;
  drag.target=target;
  for (const choice of dropTargets.querySelectorAll('[data-drop-pot]')) choice.classList.toggle('over',choice.dataset.dropPot===target);
  canvas.classList.toggle('drop-over',Boolean(target));
}

function endDrag(event, drop = false) {
  if (drag?.pointer !== event.pointerId) return;
  const {ghost,seed,pot,pointer} = drag;
  drag = undefined;
  if (!ghost) return;
  const dropX=drop && pot ? view.deskX(event) : undefined;
  const potId=drop && seed && dropPotAt(event);
  ghost.remove();
  dropTargets.hidden = true;
  canvas.classList.remove('grabbing','drop-over');
  if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  avoidClickUntil = performance.now()+150;
  view.pointer(event.pointerType==='mouse' && canvas.matches(':hover') ? event : null);
  if (potId) void play('transplant',{seedlingId:seed.id,potId});
  if (dropX!==undefined) void play('move_pot',{potId:pot.id,x:dropX});
}

function seedAt(event) {
  const id = view.seedlingAt(event,garden);
  return garden.nursery.find(seed => seed.id===id && seed.roots>=100 && seed.stress<65);
}

canvas.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0 || drag || !garden || busy) return;
  if (view.fallenAt(event,garden.fallenLeaves) || view.cuttingAt(event,garden)) return;
  const target=view.potAt(event,garden);
  const pot=target?.id===selection && view.target(event,garden,boxOpen)==='pot' ? target : undefined;
  const seed=!pot && emptyPots().length ? seedAt(event) : undefined;
  if (seed || pot) {
    view.holdPointer();
    drag = {seed,pot,pointer:event.pointerId,x:event.clientX,y:event.clientY};
  }
};
canvas.onpointerup = event => endDrag(event,true);
canvas.onpointercancel = event => endDrag(event);
canvas.onlostpointercapture = event => endDrag(event);
function handlePointerMove(event) {
  if (!garden) return;
  if (drag?.pointer === event.pointerId) {
    if (!event.buttons) { endDrag(event); return; }
    if (drag.ghost) moveDrag(event);
    else if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>5) startDrag(event);
    return;
  }
  if (event.pointerType==='mouse') view.pointer(event);
  if (effect) return;
  const direct = view.fallenAt(event,garden.fallenLeaves ?? []) || view.cuttingAt(event,garden) || view.pestAt(event,garden,leafDay());
  const target = view.target(event,garden,boxOpen);
  const grab = !direct && (target==='pot' && view.potAt(event,garden)?.id===selection || emptyPots().length>0 && Boolean(seedAt(event)));
  if (tool === 'cut' && !option('cut')) {
    const next = direct || grab ? null : view.hit(event,currentPot(),leafDay());
    if (next !== hover) { hover = next; draw(); }
  }
  canvas.classList.toggle('pointing',Boolean(direct || target==='box' || target==='parcel' || tool!=='cut' && target));
  canvas.classList.toggle('grabbable',grab);
}
canvas.onpointermove = event => {
  pendingMove=event;
  if (moveFrame!==undefined) return;
  moveFrame=requestAnimationFrame(() => {
    moveFrame=undefined;
    handlePointerMove(pendingMove);
  });
};
canvas.onpointerleave = event => {
  if (drag?.ghost) return;
  cancelAnimationFrame(moveFrame);
  moveFrame=undefined;
  view.pointer(null);
  if (drag && !drag.ghost) endDrag(event);
  canvas.classList.remove('pointing','grabbable');
  if (hover && !effect) { hover = null; draw(); }
};
canvas.onclick = event => {
  if (!garden || busy || performance.now()<avoidClickUntil) return;
  const fallen = view.fallenAt(event,garden.fallenLeaves ?? []);
  if (fallen) { clearPotFocus(); void play('sweep_leaves',{leafId:fallen}); return; }
  const cutting = view.cuttingAt(event,garden);
  if (cutting) {
    clearPotFocus();
    if (selectedCutting===cutting) void play('put_in_basket',{cuttingId:cutting});
    else {
      selectedCutting = cutting;
      readout('已选中剪下的藤段。再点一次放进水培篮。');
      if (!effect) draw();
    }
    return;
  }
  const target = view.target(event,garden,boxOpen);
  const pestPot=view.pestAt(event,garden,leafDay());
  if (pestPot && (!target || target==='pot') && (!tool || tool==='spray_pesticide')) {
    const wasSpraying=tool==='spray_pesticide';
    if (pestPot!==selection) selectPot(pestPot);
    if (wasSpraying) void play('spray_pesticide',{potId:pestPot});
    return;
  }
  const clickedPot=target==='pot' && view.potAt(event,garden);
  if (clickedPot && tool==='spray_pesticide') {
    if (clickedPot.id!==selection) selectPot(clickedPot.id);
    void play('spray_pesticide',{potId:clickedPot.id});
    return;
  }
  if (clickedPot && clickedPot.id!==selection) { selectPot(clickedPot.id); return; }
  const pot=currentPot();
  if (target === 'box') { clearPotFocus(); toggleHarvestBox(); return; }
  if (target === 'parcel') {
    clearPotFocus();
    const parcelId=view.parcelAt(event,garden);
    if (parcelId) focusParcel(parcelId);
    return;
  }
  if (target === 'basket') {
    clearPotFocus();
    void play('water',{potId:'basket'});
    return;
  }
  if (tool === 'cut') {
    const hit = view.hit(event,pot,leafDay());
    if (hit !== null) cutAt(hit);
    else if (!clickedPot) clearPotFocus();
    return;
  }
  if (!clickedPot) {
    clearPotFocus();
    return;
  }
  if (!pot?.plant) return;
  if (tool === 'shovel') { shovelAt(); return; }
  if (pot.plant.stress < 65) void potAction(tool || 'water');
};

document.addEventListener('click',event=>{
  if (!garden || busy || drag || event.target.closest('canvas,button,select,option,label,textarea,input,summary,a')) return;
  clearPotFocus();
});

async function sync() {
  if (busy || syncing || document.hidden && garden) return;
  syncing=true;
  try {
    const response = await fetch('/api/garden', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const newState = await response.json();
    if (newState.vineRules !== 3 && location.hostname === '127.0.0.1' && ['43871', '43874'].includes(location.port)) {
      location.replace('http://127.0.0.1:43875/');
      return;
    }
    if (busy || newState.revision < (garden?.revision ?? -1)) return;
    if (newState.revision === garden?.revision) {
      if (newState.clock?.elapsed > (garden.clock?.elapsed ?? 0)) syncTime(newState);
      return;
    }
    const previous = garden;
    install(newState);
    const latest = newState.log.at(-1)?.message;
    if (previous && newState.day>previous.day) animation('next_day',previous,{});
    else if (previous) {
      const waiting=new Set(previous.deliveries.filter(item=>!item.opened).map(item=>item.id));
      const received=newState.deliveries.find(item=>item.opened && waiting.has(item.id));
      if (received) animation('open_parcel',previous,{parcelId:received.id});
    }
    readout(previous ? latest || '共享种植角已更新。' : newState.starter === 'parcel' ? '在窗边拆包裹，开始养第一盆番薯。' : latest || '接着照料窗边的番薯。');
  } catch {
    if (!garden) readout('暂时读不到本地存档。', true);
  } finally { syncing=false; }
}

try { await loadArt(); } catch { readout('有容器素材没加载成功。', true); }
for (const [kind,control] of Object.entries(tools)) paintTool(control.firstElementChild,kind);
await sync();
query('#garden').setAttribute('aria-busy', 'false');
function refreshGarden() {
  if (document.hidden) return;
  if (renderCuttingCountdown() && !effect) draw();
  void sync();
}
setInterval(refreshGarden,1000);
document.addEventListener('visibilitychange',refreshGarden);
setInterval(() => {
  if (document.hidden || effect || !garden || garden.clock?.running) return;
  renderWindowLabel();draw();
}, 15000);
