import { windowState, loadWindowArt, createRoomLayers, paintDesk, flameBounds, paintLampFlame } from './window-scene.js';
import { spriteCells } from './sprites.js';
import { leafScale, leafSenescenceDays, stressedLeafIds, leafYellowAge } from '../leaf-development.cjs';
import { sceneWidth, shelf, basketX, foamX, foamVolume, crossesFoam, leafHitsFoam, sizes, deskRail, clamp, potOrigin, vinePose, leafSlots, ageTone, vineStemWidth, vineStemTone, detachedLayout, cuttingLayout } from '../scene-layout.cjs';
export { windowState, seasonNames, noteBoardBounds } from './window-scene.js';
export { weatherDay, weatherCity, saveWeatherCity, loadDailyWeather } from './daily-weather.js';
export { leafScale };
export { vinePose, leafSlots, detachedLayout };

const sceneHeight = 206;
const innerGreen = '#789a53';
const assets = {};
const tableTop = 174;
const foamY = 185, foamWidth = 64;
const parcelWidth = 44;
const starterWidth = 24;
const focusArrowWidth = 13;
const toolKinds=['water','fertilize','cut','loosen','shovel','spray_pesticide'];

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function polygon(ctx, points, color) {
  const first = Math.floor(Math.min(...points.map(([, y]) => y)));
  const last = Math.ceil(Math.max(...points.map(([, y]) => y)));
  ctx.fillStyle = color;
  for (let y = first; y < last; y++) {
    const bar = y + .5;
    const intersections = [];
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if ((bar >= y1 && bar < y2) || (bar >= y2 && bar < y1)) intersections.push(x1 + (x2 - x1) * (bar - y1) / (y2 - y1));
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const start = Math.round(intersections[i]);
      ctx.fillRect(start, y, Math.round(intersections[i + 1]) - start, 1);
    }
  }
}

function line(ctx, x, y, xx, yy, color, size = 1) {
  x = Math.round(x); y = Math.round(y); xx = Math.round(xx); yy = Math.round(yy);
  const dx = Math.abs(xx - x), dy = -Math.abs(yy - y);
  const vx = x < xx ? 1 : -1, vy = y < yy ? 1 : -1;
  let error = dx + dy;
  ctx.fillStyle = color;
  while (true) {
    ctx.fillRect(x, y, size, size);
    if (x === xx && y === yy) break;
    const at = 2 * error;
    if (at >= dy) { x += vx; error += dy; }
    if (at <= dx) { y += vy; error += dx; }
  }
}

function oval(ctx, x, y, rx, ry, color) {
  ctx.fillStyle = color;
  for (let row = -ry; row <= ry; row++) {
    const span = Math.round(rx * Math.sqrt(1 - (row / (ry + .5)) ** 2));
    ctx.fillRect(Math.round(x) - span, Math.round(y) + row, span * 2 + 1, 1);
  }
}

const foliagePalettes = {
  young:['#416238','#85a64e','#a7bd67','#c6d78b'],
  green:['#304e37','#618c48','#85a95d','#a7bd76'],
  shade:['#2d4c3b','#527b4c','#709460','#99b67c'],
  mature:['#304b36','#557c47','#7da059','#a5bb76'],
  yellowing:['#686b33','#a6a747','#c4bd61','#dfd88a'],
  golden:['#79592e','#be913d','#dcb55a','#f1d47e'],
  dry:['#6b5033','#a1844a','#c1a564','#ddc181'],
  damaged1:['#676239','#a1a04d','#bdba5f','#d9d68b'],
  damaged2:['#92752c','#cdb345','#e9cb59','#f5e184'],
  damaged3:['#9d711c','#efc12b','#ffdf3e','#fff089'],
};

const leafShapes = [
  {edge:[[0,7],[3,6],[1,4],[2,1],[5,0],[8,1],[12,3],[17,7],[13,10],[9,13],[6,14],[3,13],[1,11],[3,8]],
    highlight:[[3,4],[5,2],[8,2],[11,4],[14,6],[8,6],[5,7]]},
  {edge:[[0,7],[3,5],[3,3],[6,1],[10,2],[14,4],[17,7],[14,9],[10,12],[7,13],[3,11],[3,9]],
    highlight:[[4,5],[6,3],[9,3],[12,5],[14,6],[8,6],[5,7]]},
  {edge:[[0,7],[3,5],[1,3],[2,1],[5,0],[8,2],[9,4],[12,3],[17,7],[13,10],[10,10],[8,12],[4,14],[1,12],[3,9]],
    highlight:[[3,3],[5,2],[7,3],[8,5],[12,5],[14,7],[8,6],[5,7]]},
];
const foliageSprites=new Map();
const foliageWidth=27,foliageHeight=22;
let foliageMaterials=[];

function prepareLeafMaterial(art) {
  if (!art) return null;
  const sample=document.createElement('canvas');
  sample.width=foliageWidth;
  sample.height=foliageHeight;
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  const [, ,w,h]=art.box;
  const height=Math.min(foliageHeight,Math.round(foliageWidth*h/w));
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(art.sprite,...art.box,0,Math.round((foliageHeight-height)/2),foliageWidth,height);
  const data=ctx.getImageData(0,0,foliageWidth,foliageHeight).data;
  const shade=new Uint8Array(foliageWidth*foliageHeight);
  const opacity=new Uint8Array(shade.length);
  function alpha(x,y) {
    return x>=0 && x<foliageWidth && y>=0 && y<foliageHeight?data[(y*foliageWidth+x)*4+3]:0;
  }
  for (let y=0;y<foliageHeight;y++) for (let x=0;x<foliageWidth;x++) {
    const index=y*foliageWidth+x, i=index*4;
    const a=data[i+3];
    if (a<106) continue;
    const edge=Math.min(alpha(x-1,y),alpha(x+1,y),alpha(x,y-1),alpha(x,y+1))<106;
    const light=clamp((data[i]*.25+data[i+1]*.67+data[i+2]*.08-52)/125,0,1);
    shade[index]=Math.round(light*(edge ? .79 : 1)*12);
    opacity[index]=a>178 ? 255 : 168;
  }
  return {shade,opacity};
}

function tintLeaf(ctx,material,palette) {
  const colors=palette.map(hex=>[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16)));
  const frame=ctx.createImageData(foliageWidth,foliageHeight);
  for (let index=0;index<material.shade.length;index++) {
    const i=index*4,light=material.shade[index]/4;
    const from=Math.min(2,Math.floor(light)),to=from+1,mix=light-from;
    for (let channel=0;channel<3;channel++) frame.data[i+channel]=colors[from][channel]*(1-mix)+colors[to][channel]*mix;
    frame.data[i+3]=material.opacity[index];
  }
  ctx.putImageData(frame,0,0);
}

function scarLeaf(ctx) {
  const frame=ctx.getImageData(0,0,foliageWidth,foliageHeight);
  const rust=[[11,14],[12,13],[13,12],[14,12],[15,13],[14,14],[13,15],[12,15],[18,8],[19,8]];
  for (const [x,y] of rust) {
    const index=(y*foliageWidth+x)*4;
    if (frame.data[index+3]===255) frame.data.set([160,102,35],index);
  }
  for (const [x,y] of [[12,14],[13,13],[13,14]]) frame.data[(y*foliageWidth+x)*4+3]=0;
  ctx.putImageData(frame,0,0);
}

function leafSprite(kind,shapeIndex,scarred) {
  const key=`${kind}:${shapeIndex}:${scarred}`;
  if (foliageSprites.has(key)) return foliageSprites.get(key);
  const sprite=document.createElement('canvas');
  sprite.width=foliageWidth;
  sprite.height=foliageHeight;
  const ctx=sprite.getContext('2d');
  const palette=foliagePalettes[kind];
  const material=foliageMaterials[shapeIndex];
  if (material) tintLeaf(ctx,material,palette);
  else {
    ctx.save();
    ctx.scale(foliageWidth/17,foliageHeight/14);
    const {edge,highlight}=leafShapes[shapeIndex];
    const [border,base,light,vein]=palette;
    polygon(ctx,edge,border);
    polygon(ctx,edge.map(([x,y])=>[1.25+x*.86,1.25+y*.83]),base);
    polygon(ctx,highlight,light);
    line(ctx,2,7,12,7,vein);
    line(ctx,5,7,7,5,vein);
    ctx.restore();
  }
  if (scarred) scarLeaf(ctx);
  foliageSprites.set(key,sprite);
  return sprite;
}

function leaf(ctx,x,y,angle,size,dry=false,tone=0,damage=0,node=0,yellowAge=null) {
  const palette=damage?`damaged${damage}`:yellowAge!==null?(yellowAge<leafSenescenceDays/2?'yellowing':'golden')
    :dry?'dry':tone< -1?'mature':tone<0?'shade':tone>0?'young':'green';
  const shape=node%5===3?2:node%3===1?1:0;
  const scarred=damage===3 && node%5===2;
  ctx.save();
  ctx.translate(Math.round(x*2)/2,Math.round(y*2)/2);
  ctx.rotate(angle);
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(leafSprite(palette,shape,scarred),0,-7*size,17*size,14*size);
  ctx.restore();
}

function tuber(ctx, x, y, scale = 1, sprout = true, spoiled = false) {
  const at = points => points.map(([a, b]) => [x + a * scale, y + b * scale]);
  polygon(ctx, at([[-22,6],[-15,2],[-9,-7],[1,-11],[10,-10],[18,-5],[21,0],[18,6],[12,10],[1,12],[-9,10],[-17,9]]), spoiled?'#393026':'#65414b');
  polygon(ctx, at([[-19,6],[-12,1],[-7,-5],[1,-9],[8,-8],[16,-4],[18,0],[14,6],[7,10],[-8,9]]), spoiled?'#68513b':'#a35b63');
  polygon(ctx, at([[-11,4],[-7,-2],[1,-7],[8,-7],[13,-4],[7,-4],[1,-1],[-3,4]]), spoiled?'#8a7952':'#ce8276');
  rect(ctx,x+8*scale,y+5*scale,Math.max(1,3*scale),Math.max(1,2*scale),spoiled?'#384132':'#814652');
  if (spoiled) {
    rect(ctx,x-6*scale,y,2,1,'#3d4732');
    rect(ctx,x+3*scale,y-3*scale,1,1,'#29352b');
  }
  if (sprout) {
    line(ctx,x+3*scale,y-8*scale,x+10*scale,y-24*scale,innerGreen,Math.max(1,Math.round(2*scale)));
    leaf(ctx, x + 7 * scale, y - 16 * scale, -2.7, .72 * scale);
    leaf(ctx, x + 10 * scale, y - 24 * scale, -.8, .64 * scale);
  }
}

function starterPotato(ctx,x,y,scale=1) {
  const art=assets.starter;
  const width=Math.round(starterWidth*scale);
  const height=propHeight('starter',width,Math.round(12*scale));
  const shoulder=y-height/2;
  const tipX=x+2*scale,tipY=shoulder-8*scale;
  line(ctx,x+scale,shoulder+2*scale,tipX,tipY,innerGreen);
  if (art) paintProp(ctx,'starter',x,Math.round(y+height/2),width);
  else tuber(ctx,x,y,.55*scale,false);
  leaf(ctx,tipX,tipY+2*scale,-2.65,.47*scale,false,1,0,0);
  leaf(ctx,tipX,tipY,-.65,.35*scale,false,1,0,1);
}

const roomArtUrl=name=>`/room-art/${name}.png`;
const toolArt=[toolKinds.map(kind=>`tool-${kind}`),'gardening-tools',3];

async function loadSprites(sources) {
  await Promise.all(sources.map(async ([keys,name,columns=keys.length])=>{
    const cells=await spriteCells(roomArtUrl(name),columns,keys.length/columns);
    for (const [index,cell] of cells.entries()) if (cell) assets[keys[index]]=cell;
  }));
}

export async function loadPotArt() {
  await loadSprites([
    [['clay'],'clay-v2'], [['painted'],'painted-v2'], [['harvest','section'],'harvest-v2'],
    [['celadon','porcelain','indigo','sand'],'small-glazes',2],
    [['vermilion','stoneware','honey','charcoal'],'small-clays',2],
    [['leaf-heart','leaf-pointed','leaf-lobed'],'foliage',3],
  ]);
  foliageMaterials=['leaf-heart','leaf-pointed','leaf-lobed'].map(kind=>prepareLeafMaterial(assets[kind]));
  foliageSprites.clear();
}

export async function loadArt() {
  await Promise.all([loadPotArt(),loadWindowArt(roomArtUrl),loadSprites([
    [['basket'],'basket-v2'], [['parcel','parcel-open'],'parcel'], [['foam','foam-open'],'foam'],
    toolArt,
    [['starter'],'starter-sprout'], [['focus-bracket'],'pot-focus-bracket'], [['focus-arrow'],'pot-focus-arrow'],
  ])]);
  document.querySelector('.canvas-frame').dataset.roomArt = 'loaded';
}

export async function loadDesktopArt() {
  await Promise.all([loadPotArt(),loadSprites([toolArt])]);
}

function object(ctx, kind, x, y, scale = 1) {
  const image = assets[kind] ?? assets.clay;
  if (!image) return;
  const [width, height] = sizes[kind].map(size => Math.round(size * scale));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image.sprite, ...image.box, Math.round(x - width / 2), Math.round(y - height), width, height);
}

export function paintPotIcon(canvas,kind) {
  const ctx=canvas.getContext('2d');
  const [w,h]=sizes[kind];
  const scale=Math.min(canvas.width/w,canvas.height/h);
  object(ctx,kind,canvas.width/2,(canvas.height+h*scale)/2,scale);
}

function backdrop() {
  const frame = document.createElement('canvas');
  frame.width = 384; frame.height = 206;
  const ctx = frame.getContext('2d');
  rect(ctx, 0, 0, 384, 180, '#ead4af');
  polygon(ctx, [[144,18],[180,30],[350,168],[218,168],[106,77]], '#f1dfbd');
  polygon(ctx, [[149,18],[174,22],[301,136],[280,139],[126,61]], '#f4e4c6');
  rect(ctx, 374, 0, 10, 174, '#dec098');
  for (let i = 0; i < 540; i++) rect(ctx, (i * 137 + Math.floor(i / 12) * 31) % 384, (i * 47 + Math.floor(i / 7)) % 170, i % 9 ? 1 : 2, 1, '#dcc19d');
  rect(ctx, 23, 16, 125, 114, '#d0ad83');
  rect(ctx, 23, 15, 123, 108, '#926b4d');
  rect(ctx, 28, 20, 113, 99, '#fbe5b8');
  rect(ctx, 32, 24, 105, 91, '#c6dfcd');
  for (const [x, y, width] of [[43,45,16],[55,43,12],[99,36,20],[104,34,10]]) rect(ctx, x, y, width, 2, '#e7ecce');
  polygon(ctx, [[32,92],[48,84],[66,83],[84,88],[109,78],[125,78],[137,81],[137,115],[32,115]], '#a0bd94');
  polygon(ctx, [[32,104],[55,95],[75,97],[89,102],[109,91],[137,97],[137,115],[32,115]], '#8ba37a');
  rect(ctx, 79, 24, 7, 91, '#ad8057');
  rect(ctx, 79, 24, 2, 91, '#f6dcb0');
  rect(ctx, 31, 68, 108, 5, '#b4865d');
  rect(ctx, 31, 68, 108, 1, '#f7e2b8');
  rect(ctx, 20, 117, 129, 9, '#a97852');
  rect(ctx, 20, 117, 129, 3, '#eec695');
  rect(ctx, 0, 168, 384, 38, '#c79666');
  rect(ctx, 0, 169, 384, 3, '#e0af7d');
  rect(ctx, 0, 192, 384, 3, '#a7754f');
  rect(ctx, 0, 199, 384, 1, '#e0ae7b');
  for (const [x, y, n] of [[7,176,23],[42,185,33],[90,174,22],[127,188,36],[182,175,31],[217,185,22],[257,178,29],[313,188,33],[348,175,20],[30,201,28],[219,202,36]]) {
    rect(ctx, x, y, n, 1, '#b07a54');
    rect(ctx, x + 2, y + 1, n - 8, 1, '#dfaa77');
  }
  return frame;
}

function propHeight(kind, width, fallback) {
  const box = assets[kind]?.box;
  return box ? Math.round(width*box[3]/box[2]) : fallback;
}

function paintProp(ctx, kind, x, y, width) {
  const art = assets[kind];
  if (!art) return false;
  const height = propHeight(kind,width);
  ctx.drawImage(art.sprite,...art.box,Math.round(x-width/2),y-height,width,height);
  return true;
}

export function stackLayout(garden,boxOpen=false) {
  const parcels=garden.deliveries.filter(item=>item.eta<=garden.day && !item.opened);
  if (garden.starter!=='used') parcels.unshift({id:'starter-box'});
  const foamHeight=propHeight(boxOpen?'foam-open':'foam',foamWidth,boxOpen?60:39);
  const base=foamY-foamHeight+9;
  const width=clamp(Math.floor((base-10)/(.83*Math.max(1,parcels.length))),23,parcelWidth);
  const height=propHeight('parcel',width,Math.round(width*.9));
  const step=Math.min(height-5,(base-height-9)/Math.max(1,parcels.length-1));
  return parcels.map(({id,kind},index)=>({id,kind,x:foamX,y:base-Math.round(index*step),width}));
}

function parcel(ctx, x, y, open, width) {
  if (paintProp(ctx,open?'parcel-open':'parcel',x,y,open?Math.round(width*1.34):width)) return;
  const shape = (points, color) => polygon(ctx, points.map(([a, b]) => [x + a, y + b]), color);
  shape([[-18,-17],[-3,-25],[18,-22],[18,-8],[10,0],[-18,-3]], '#77523a');
  shape([[-17,-16],[9,-13],[9,-2],[-17,-4]], '#c89a62');
  shape([[9,-13],[17,-21],[17,-9],[9,-2]], '#a77248');
  shape([[-18,-17],[-3,-25],[18,-22],[9,-13]], open ? '#775139' : '#e6b67d');
  if (open) {
    shape([[-18,-17],[-9,-27],[-3,-25],[-12,-15]], '#d4a477');
    shape([[7,-14],[17,-22],[26,-21],[18,-12]], '#eab980');
  } else shape([[-9,-16],[6,-24],[12,-23],[0,-15],[0,-7],[-6,-8]], '#f6d3a2');
  rect(ctx, x - 13, y - 9, 7, 3, '#ead4a9');
}

function paintStorage(ctx,garden,base,effect,time,options) {
  const layout=stackLayout(garden,options.boxOpen);
  const previous=effect?.previousStack;
  const receiving=effect?.type==='open_parcel';
  const showStarter=effect?.type==='plant_starter' && time<.9;
  const moving=receiving || showStarter;
  const progress=receiving ? clamp((time-.48)/.52,0,1)**2 : time;
  const stack=layout.map(entry=>{
    const from=moving && previous?.get(entry.id);
    if (!from) return entry;
    return {...entry,y:Math.round(from.y+(entry.y-from.y)*progress),width:Math.round(from.width+(entry.width-from.width)*progress)};
  });
  const starter=stack.find(box=>box.id==='starter-box') ?? (showStarter && previous?.get('starter-box'));
  const removed=receiving && previous?.get(effect.parcelId);
  const focused=options.boxOpen?'foam':removed?.id ?? options.parcelFocus ?? (garden.starter==='held'?'starter-box':null);
  const openBox=box=>box.id===focused || box.id==='starter-box' && garden.starter==='held';
  const paintBox=(box,alpha=1,open=openBox(box))=>{
    ctx.save();
    ctx.globalAlpha=alpha;
    parcel(ctx,box.x,box.y,open,box.width);
    ctx.restore();
  };
  if (!options.boxOpen) {
    ctx.save();
    ctx.globalAlpha=focused ? .45:1;
    foamBox(ctx,false);
    ctx.restore();
  }
  const ordered=[...stack.filter(box=>box.id!==focused),...stack.filter(box=>box.id===focused)];
  for (const box of ordered) paintBox(box,focused && box.id!==focused ? .45:1,openBox(box));
  let harvest=[];
  if (options.boxOpen) {
    foamBox(ctx,true);
    harvest=boxContents(ctx,garden.harvest,effect,time);
  }
  if (removed && time<.48) {
    paintBox(removed,Math.min(1,(.48-time)*7),true);
    object(ctx,effect.kind,removed.x,removed.y-22-Math.sin(time*Math.PI)*23,.48);
  }
  let starterY;
  if (starter && (garden.starter==='held' || showStarter)) {
    const tuberY=starter.y-52;
    if (garden.starter==='held') {
      starterY=effect?.type==='open_starter'?starter.y-29-time*23:tuberY;
      starterPotato(ctx,starter.x,starterY);
    }
    if (showStarter && base) {
      paintBox(starter,Math.min(1,(.9-time)*5),true);
      starterPotato(ctx,starter.x+time*(base.x-starter.x),tuberY+time*(base.y-tuberY)-Math.sin(Math.PI*time)*25,1-time*.55);
    }
  }
  return {stack:ordered.map(box=>({...box,open:openBox(box),starterY:box===starter?starterY:undefined})),harvest};
}

function boxContents(ctx,harvest,effect,time) {
  const count=Math.min(18,harvest.length);
  if (!count) return [];
  const spots=[];
  const illustrated=Boolean(assets['foam-open']);
  const bottom=foamY-(illustrated?22:16);
  const rows=Math.ceil(count/6);
  const mouth=illustrated?[[foamX-25,145],[foamX+28,145],[foamX+30,156],[foamX+21,165],[foamX-28,165]]
    : [[foamX-11,155],[foamX+21,155],[foamX+21,167],[foamX+14,173],[foamX-19,170]];
  ctx.save();
  ctx.beginPath();
  mouth.forEach(([x,y],index)=>index?ctx.lineTo(x,y):ctx.moveTo(x,y));
  ctx.closePath();
  ctx.clip();
  const back=illustrated?153:mouth[0][1];
  const depth=ctx.createLinearGradient(0,back,0,bottom+2);
  depth.addColorStop(0,'#42262072');
  depth.addColorStop(.62,'#42262027');
  depth.addColorStop(1,'#42262061');
  ctx.fillStyle=depth;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(foamX-18,back); ctx.lineTo(foamX+27,back); ctx.lineTo(foamX+19,bottom+1); ctx.lineTo(foamX-26,bottom+1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  for (let row=0,index=0;row<rows;row++) {
    const items=Math.min(6,count-index);
    for (let col=0;col<items;col++,index++) {
      const crop=harvest[Math.floor(index*harvest.length/count)];
      const before=effect?.type==='next_day' && time<.42 ? effect.previousHarvest?.get(crop.id) : null;
      const state=before || crop;
      const x=foamX+(col-(items-1)/2)*(illustrated?7.6:5.6)+(row%2?-2.5:1.5);
      const bed=rows-1-row;
      const y=bottom-bed*3.9+(index%3-1)*.85+(col-(items-1)/2)*.26;
      const size=(.19+clamp((crop.grams-86)/165,0,1)*.065)*(1-bed*.07);
      const angle=[-.42,.29,-.16,.43,.06,-.30][index%6];
      const sprouted=state.sprouted && crop.sprouted && !crop.spoiled;
      oval(ctx,x+.5,y+1,4.5,1,'#30231d73');
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      tuber(ctx,0,0,size,state.sprouted && !state.spoiled,state.spoiled);
      ctx.restore();
      spots.push({x,y,size,angle,id:crop.id,sprouted});
    }
  }
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  const lip=illustrated?[[foamX-32,161],[foamX-25,163],[foamX+17,163],[foamX+22,162],[foamX+29,154],[foamX+33,153]]
    : [[foamX-32,168],[foamX-19,169],[foamX+15,172],[foamX+24,165],[foamX+33,165]];
  lip.forEach(([x,y],index)=>index?ctx.lineTo(x,y):ctx.moveTo(x,y));
  ctx.lineTo(foamX+33,foamY);
  ctx.lineTo(foamX-32,foamY);
  ctx.closePath();
  ctx.clip();
  foamBox(ctx,true,false);
  ctx.restore();
  return spots;
}

function foamBox(ctx, open, shadow = true) {
  const x=foamX,y=foamY;
  const part=(points,color)=>polygon(ctx,points.map(([a,b])=>[x+a,y+b]),color);
  if (shadow) contactShadow(ctx,x,y,32);
  if (paintProp(ctx,open?'foam-open':'foam',x,y,foamWidth)) return;
  part([[-21,-18],[-10,-23],[23,-20],[23,-5],[15,0],[-21,-2]],'#5f615b');
  part([[-20,-16],[15,-13],[15,-1],[-20,-3]],'#d2d2c0');
  part([[15,-13],[22,-19],[22,-6],[15,-1]],'#abb4ae');
  rect(ctx,x-20,y-7,34,1,'#b1b9ad');
  rect(ctx,x-16,y-12,3,1,'#b8bdb1');rect(ctx,x-8,y-10,2,1,'#f5edd8');rect(ctx,x+6,y-9,4,1,'#eee9d4');
  if (open) {
    part([[-18,-18],[-10,-22],[21,-19],[14,-14]],'#7a786c');
    part([[-9,-24],[-7,-32],[24,-29],[21,-21]],'#c4c7b7');
    part([[-7,-32],[25,-29],[24,-27],[-8,-29]],'#f4edd6');
    rect(ctx,x-20,y-16,34,2,'#eee9d7');
  } else {
    part([[-22,-19],[-11,-26],[25,-22],[17,-16]],'#eae6d4');
    part([[-22,-19],[17,-16],[17,-13],[-22,-16]],'#f1ecd7');
    part([[17,-16],[25,-22],[25,-19],[17,-13]],'#bfc9bc');
    rect(ctx,x-13,y-21,12,1,'#faf0d9');rect(ctx,x+4,y-21,11,1,'#cccfc0');
  }
}

export function paintBrand(canvas) {
  const ctx = canvas.getContext('2d');
  rect(ctx, 2, 1, 18, 20, '#e1c7a4');
  rect(ctx, 1, 3, 20, 16, '#e1c7a4');
  tuber(ctx, 11, 13, .36);
}

export function paintTool(canvas, kind) {
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  drawToolSprite(ctx,kind,canvas.width/2,canvas.height/2,Math.min(canvas.width,canvas.height)-3);
}

const toolGrips={water:[.045,.34],fertilize:[.045,.34],cut:[.94,.15],loosen:[.03,.96],shovel:[.12,.94],spray_pesticide:[.03,.09]};

function drawToolSprite(ctx,kind,x,y,extent,angle=0,pivot=[.5,.5]) {
  const art=assets[`tool-${kind}`];
  if (!art) return;
  const [, ,width,height]=art.box;
  const scale=extent/Math.max(width,height);
  const w=Math.round(width*scale), h=Math.round(height*scale);
  ctx.save();
  ctx.translate(Math.round(x),Math.round(y));
  if (angle) ctx.rotate(angle);
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(art.sprite,...art.box,Math.round(-w*pivot[0]),Math.round(-h*pivot[1]),w,h);
  ctx.restore();
}

const stemColors={green:['#304632','#829851'],shade:['#304632','#658252'],dry:['#5e4d31','#8c7650']};

function vine(ctx, pot, cut, effect, time, day, pestLeaves, focus) {
  if (!pot.plant) return;
  const plant = pot.plant;
  const pose = vinePose(pot);
  const priorPose = effect?.previousPot && (effect.type === 'next_day' || effect.type === 'cut') ? vinePose(effect.previousPot) : null;
  const points = new Map();
  const selection = new Set(cut ? [cut] : []);
  for (const node of plant.nodes) {
    if (selection.has(node.parent)) selection.add(node.id);
    const parent = points.get(node.parent);
    const target = pose.get(node.id);
    const old = priorPose?.get(node.id);
    const newGrowth = effect?.type === 'next_day' && priorPose && !old;
    const start = old || (newGrowth && parent) || target;
    const point={x:start.x+(target.x-start.x)*time,y:start.y+(target.y-start.y)*time};
    if (crossesFoam(point,point,3)) {
      if (point.x-foamVolume.left<point.y-foamVolume.top) point.x=foamVolume.left-4;
      else point.y=foamVolume.top-4;
    }
    const {x,y}=point;
    if (focus && Math.abs(x-focus.x)<11) focus.top=Math.min(focus.top,y-2);
    points.set(node.id, {...point,scale:newGrowth?Math.max(0,(time-.2)/.8):1});
    if (parent) {
      if (y >= tableTop - 3 && parent.y >= tableTop - 4) line(ctx, parent.x, parent.y + 2, x, y + 2, '#b1855e');
      const stressed=plant.stress>=54;
      const bark=selection.has(node.id)?['#85502b','#d69b62']:stemColors[vineStemTone(target,plant.stress)];
      stemCurve(ctx,parent,point,Math.sin(node.id*1.91)*1.28,vineStemWidth(node,target),bark);
      if (node.leaf && (target.step<4 || node.id%3===0)) rect(ctx,x-.5,y-.5,1.5,1.5,stressed?'#a38a58':'#a3ad6a');
    }
  }
  const dayInFrame = effect?.type === 'next_day' ? effect.previousDay + (day - effect.previousDay) * time : day;
  const ageDay = Math.min(dayInFrame, plant.leafStopDay ?? day);
  const dryLeaves=stressedLeafIds(plant);
  for (const { node, length, angle, back } of leafSlots(pot, pose)) {
    const point = points.get(node.id);
    if (point.scale <= 0) continue;
    const yellowAge=leafYellowAge(node,ageDay);
    const dry=dryLeaves.has(node.id);
    const size=leafScale(node,ageDay)*point.scale;
    const direction=leafHitsFoam(point,angle,length,size)
      ? [Math.PI,-Math.PI/2,0,Math.PI/2].find(value=>!leafHitsFoam(point,value,length,size)) ?? angle : angle;
    const x = point.x + Math.cos(direction) * length;
    const y = point.y + Math.sin(direction) * length;
    const join=Math.min(3.2,size*2.6);
    line(ctx,point.x,point.y,x+Math.cos(direction)*join,y+Math.sin(direction)*join,dry || yellowAge!==null?'#90804e':'#728d52');
    leaf(ctx,x,y,direction,size,dry,ageTone(node,ageDay,back),node.pestDamage,node.id,yellowAge);
    if (pestLeaves && size>=.24) pestLeaves.push({x,y,angle:direction,size,node});
    if (focus) {
      const cos=Math.cos(direction),sin=Math.sin(direction);
      const centerX=x+cos*8.5*size;
      const halfWidth=(Math.abs(cos)*8.5+Math.abs(sin)*7)*size;
      if (Math.abs(centerX-focus.x)<halfWidth+focusArrowWidth/2+2) {
        const centerY=y+sin*8.5*size;
        const halfHeight=(Math.abs(sin)*8.5+Math.abs(cos)*7)*size;
        focus.top=Math.min(focus.top,centerY-halfHeight);
      }
    }
  }
  if (plant.stress<38) for (const tip of plant.tips) {
    const origin=points.get(tip.node), joint=pose.get(tip.node);
    if (!origin?.scale || !Number.isFinite(joint?.heading)) continue;
    const {heading}=joint;
    const end={x:origin.x+Math.cos(heading)*4,y:origin.y+Math.sin(heading)*4-1.5};
    if (crossesFoam(origin,end,3)) continue;
    stemCurve(ctx,origin,end,1.1,.9,['#648344','#a4b965']);
  }
  if (cut && points.has(cut)) {
    const { x, y } = points.get(cut);
    rect(ctx, x - 3, y - 1, 7, 3, '#fff4c7');
    rect(ctx, x - 1, y - 3, 3, 7, '#fff4c7');
    rect(ctx, x - 1, y - 1, 3, 3, '#9e5b3e');
  }
}

function stemCurve(ctx,from,to,bend,width,[outline,highlight]) {
  const dx=to.x-from.x,dy=to.y-from.y;
  if (Math.abs(dx)+Math.abs(dy)<.4) return;
  const length=Math.hypot(dx,dy);
  const control={x:(to.x+from.x)/2-dy/length*bend,y:(to.y+from.y)/2+dx/length*bend};
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(from.x,from.y);
  if (crossesFoam(from,to,2)) {
    ctx.lineTo(foamVolume.left-4,foamVolume.top-4);
    ctx.lineTo(to.x,to.y);
  } else ctx.quadraticCurveTo(control.x,control.y,to.x,to.y);
  ctx.lineCap='round';
  ctx.strokeStyle=outline;
  ctx.lineWidth=width;
  ctx.stroke();
  ctx.strokeStyle=highlight;
  ctx.lineWidth=width*.43;
  ctx.stroke();
  ctx.restore();
}

function nurseryLayout(plant, index, day) {
  return detachedLayout(plant,basketX-7+index*7,shelf-35,true,index,day);
}

function detachedVine(ctx, layout, dry, selected) {
  const points = new Map(layout.map(point=>[point.id,point]));
  for (const point of layout) {
    const parent = points.get(point.parent);
    if (!parent) continue;
    if (selected) line(ctx,parent.x,parent.y,point.x,point.y,'#f9da8b',Math.ceil(point.stemWidth+1));
    stemCurve(ctx,parent,point,.5,point.stemWidth,dry?stemColors.dry:stemColors[point.stemTone] ?? stemColors.green);
  }
  for (const point of layout) {
    if (point.size) leaf(ctx,point.x,point.y,point.facing,point.size,dry || point.dry,point.tone,point.pestDamage,point.id,point.yellowAge);
  }
}

export function drawTransferGhost(canvas, source, day) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if (source.kind==='starter') {
    starterPotato(ctx,canvas.width/2,canvas.height-15,1.45);
    return;
  }
  const inWater=source.kind==='seed';
  const layout=detachedLayout(source.item,inWater?53:20,inWater?102:91,inWater,1,day);
  detachedVine(ctx,layout,source.item.stress>=38 || source.dry,true);
}

function detachedHit(points, items, layout, day) {
  let closest = 8, id;
  items.forEach((item,index) => {
    const path = layout(item,index,day);
    const positions = new Map(path.map(point => [point.id,point]));
    for (const point of path) {
      const parent = positions.get(point.parent);
      if (parent) {
        const dx=point.x-parent.x,dy=point.y-parent.y;
        const ratio=clamp(((points.x-parent.x)*dx+(points.y-parent.y)*dy)/(dx*dx+dy*dy||1),0,1);
        const distance=Math.hypot(points.x-parent.x-dx*ratio,points.y-parent.y-dy*ratio);
        if (distance < closest) { closest=distance;id=item.id; }
      }
      if (!point.size) continue;
      const dx=points.x-point.x,dy=points.y-point.y;
      const u=(dx*Math.cos(point.facing)+dy*Math.sin(point.facing))/point.size;
      const v=(-dx*Math.sin(point.facing)+dy*Math.cos(point.facing))/point.size;
      if (((u-8)/10)**2+(v/7)**2>1) continue;
      const distance=Math.hypot(u-8,v)*.64;
      if (distance < closest) { closest=distance;id=item.id; }
    }
  });
  return id;
}

function drawFallenLeaf(ctx,item,effect,time) {
  const falling=effect?.type==='next_day' && Number.isFinite(item.fromY);
  const lift=Math.sin(time*Math.PI);
  const x=falling ? item.fromX+(item.x-item.fromX)*time+lift*Math.sin(time*10)*item.flutter : item.x;
  const y=falling ? item.fromY+(item.y-item.fromY)*time*time : item.y;
  const angle=falling ? item.fromAngle+(item.angle-item.fromAngle)*time+lift*Math.sin(time*8)*.42 : item.angle;
  leaf(ctx,x,y,angle,item.size,true,-2,item.pestDamage,item.nodeId,item.yellowAge);
}

export function nurseryWaterline(water) { return Math.round(174 - clamp(water,0,100)*.19); }

function nursery(ctx, plants, water, day) {
  contactShadow(ctx,basketX,shelf,18);
  if (assets.basket) {
    // The woven openings reveal the inner rim rather than the background.
    rect(ctx,basketX-14,shelf-34,28,3,'#4c3629');
    rect(ctx,basketX-14,shelf-32,28,1,'#6f4d35');
  }
  object(ctx,'basket',basketX,shelf);
  const body=14;
  const left=basketX-body,right=basketX+body,bottom=shelf-4;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(left,155);ctx.lineTo(right,155);ctx.lineTo(right-1,168);
  ctx.lineTo(right-4,bottom);ctx.lineTo(left+4,bottom);ctx.lineTo(left+1,168);
  ctx.closePath();ctx.clip();
  ctx.globalCompositeOperation='destination-out';
  rect(ctx,left,155,body*2,bottom-155,'#0005');
  ctx.globalCompositeOperation='source-over';
  const waterline = nurseryWaterline(water);
  if (water > 0) {
    rect(ctx,left,waterline,body*2,174-waterline,'#4a999dbc');
    rect(ctx,left,waterline,body*2,1,'#d4eee1c9');
    if (waterline<170) rect(ctx,left+3,waterline+2,body*2-6,1,'#a5d2c478');
  }
  plants.forEach((plant,index) => {
    if (!plant.roots) return;
    const x=basketX-7+index*7;
    const reach=Math.min(23,3+plant.roots*.10+Math.max(0,(plant.rootDays ?? 1)-1)*3);
    const end=Math.min(173,151+reach), pale=plant.stress>=65?'#9b8566':'#f3e6bb';
    line(ctx,x,150,x+2,Math.min(end,156),pale);
    if (end>156) {
      line(ctx,x+2,156,x+1,end,pale);
      line(ctx,x+1,end-5,x-3,end-1,pale);
      if (reach>13) line(ctx,x+2,159,x+5,Math.min(173,end+1),pale);
    }
  });
  ctx.restore();
  if (waterline<170 && water>0) rect(ctx,left+2,waterline+2,1,Math.min(12,170-waterline),'#e5efe076');
  plants.forEach((plant,index) => detachedVine(ctx,nurseryLayout(plant,index,day),plant.stress>=38,false));
}

function contactShadow(ctx, x, y, radius) {
  ctx.save();
  ctx.globalAlpha = .19;
  oval(ctx, x + 6, y + 2, radius + 7, 4, '#573a29');
  ctx.globalAlpha = .44;
  oval(ctx, x + 1, y, radius, 2, '#412b21');
  ctx.restore();
}

function groundFruit(ctx, x, y, scale, angle) {
  const cs = Math.cos(angle) * scale, sn = Math.sin(angle) * scale;
  const at = points => points.map(([u, v]) => [x + u * cs - v * sn, y + u * sn + v * cs]);
  polygon(ctx, at([[-3,-12],[5,-11],[8,-6],[7,2],[4,8],[-1,14],[-3,10],[-7,7],[-9,1],[-8,-6]]), '#502638');
  polygon(ctx, at([[-3,-11],[4,-10],[7,-5],[6,3],[2,9],[-1,12],[-3,8],[-6,6],[-7,0],[-7,-5]]), '#a04d53');
  polygon(ctx, at([[-3,-10],[3,-9],[5,-5],[3,-2],[1,4],[-4,7],[-6,2],[-6,-5]]), '#bc6868');
  polygon(ctx, at([[-4,-8],[1,-8],[2,-5],[-2,-3],[-4,1],[-5,-2]]), '#de9183');
}

function soilCutaway(ctx, pot, day, effect, time) {
  const base = potOrigin(pot.kind,pot.deskX);
  const [width,height]=sizes.section;
  const rootY=shelf-Math.round(height*.57);
  const bottom=shelf-Math.round(height*.14);
  const yScale=(bottom-rootY)/36;
  const xScale=width/55;
  const soil=[[base.x-width*.34,rootY],[base.x+width*.34,rootY],[base.x+width*.25,bottom],[base.x-width*.25,bottom]];
  if (!assets.section) {
    polygon(ctx,soil,'#593322');
  }
  if (!pot.plant) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...soil[0]);
  for (const point of soil.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.clip();
  const age = day - pot.plant.since;
  const lastCrop = effect?.type === 'next_day' ? effect.previousPot?.plant?.crop : undefined;
  const crop = (lastCrop ?? pot.plant.crop) + (pot.plant.crop - (lastCrop ?? pot.plant.crop)) * time;
  const depth = clamp((age + 1) / 5, .2, 1);
  function roots(points, color) {
    for (let index = 1; index < points.length; index++) {
      const [x, y] = points[index - 1], [xx, yy] = points[index];
      line(ctx,base.x+x*depth*xScale,rootY+y*depth*yScale,base.x+xx*depth*xScale,rootY+yy*depth*yScale,color);
    }
  }
  roots([[0,0],[-4,4],[-6,10],[-11,17],[-13,27],[-17,33]], '#d0ac76');
  roots([[0,0],[2,5],[2,14],[1,22],[-4,34]], '#d8b789');
  roots([[2,5],[8,9],[12,16],[13,26],[16,33]], '#caa16f');
  roots([[-6,10],[-13,12],[-18,18]], '#a4805d');
  roots([[8,9],[14,13],[18,19]], '#a4805d');
  roots([[1,22],[5,28],[6,36]], '#a4805d');
  if (crop > 5) {
    const fullness=(.13+crop/100*.32)*xScale;
    groundFruit(ctx,base.x-9*xScale,rootY+16*yScale,fullness*.92,.28);
    groundFruit(ctx,base.x+xScale,rootY+22*yScale,fullness,.07);
    if (crop>=30) groundFruit(ctx,base.x+10*xScale,rootY+18*yScale,fullness*.67,-.26);
  }
  ctx.restore();
}

function watering(ctx, x, y, time, fertilize) {
  const lift = Math.sin(Math.PI * time);
  const sx=x+6,sy=y-24-6*lift;
  const kind=fertilize?'fertilize':'water';
  ctx.save();
  ctx.globalAlpha = Math.min(1, time * 12, (1 - time) * 12);
  drawToolSprite(ctx,kind,sx,sy,30,-.12-lift*.30,toolGrips[kind]);
  const primary = fertilize ? '#b4c67c' : '#86c0cb';
  for (let i = 0; i < 8; i++) {
    const drop = (time * 2.4 + i * .12) % 1;
    const px = sx - drop * 6 + (i % 3 - 1) * drop * 6;
    const py = sy + 2 + drop ** 1.55 * (y - sy - 1);
    rect(ctx, px, py, drop > .65 ? 2 : 1, drop > .48 ? 3 : 2, primary);
  }
  for (let i = 0; i < 4; i++) {
    const splash = (time * 4 + i * .24) % 1;
    rect(ctx, x + (i - 1.5) * 5 * splash, y - 1 - Math.sin(Math.PI * splash) * 4, 1, 1, '#cee4d2');
  }
  ctx.restore();
}

function workingSoil(ctx, x, y, time, shovel) {
  const stroke = Math.sin(time * Math.PI * (shovel ? 1 : 2)) ** 2;
  const tipX = x - 6 + time * 13, tipY = y - 4 + stroke * 6;
  const kind=shovel?'shovel':'loosen';
  ctx.save();
  ctx.globalAlpha = Math.min(1, time * 10, (1 - time) * 11);
  drawToolSprite(ctx,kind,tipX,tipY,shovel?28:31,-.16-stroke*.24,toolGrips[kind]);
  for (let i = 0; i < (shovel ? 11 : 7); i++) {
    const dust = (time * 1.8 + i * .154) % 1;
    const dx = (i % 2 ? 1 : -1) * (6 + i) * dust;
    const dy = Math.sin(Math.PI * dust) * (3 + i * .58) * (shovel ? 1.5 : 1);
    rect(ctx, x + dx, y - dy, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1, ['#865840','#bc8253','#e3b378'][i % 3]);
  }
  ctx.restore();
}

function pruning(ctx,pot,effect,time) {
  const previous=effect.previousPots.get(pot.id);
  const point=previous && vinePose(previous).get(effect.nodeId);
  if (!point) return;
  ctx.save();
  ctx.globalAlpha=Math.min(1,time*9,(1-time)*9);
  drawToolSprite(ctx,'cut',point.x+(1-time)*8,point.y+3,28,.18+Math.sin(time*Math.PI)*.42,toolGrips.cut);
  ctx.restore();
}

function pesticideMist(ctx,spots,time) {
  if (!spots.length) return;
  ctx.save();
  ctx.globalAlpha=Math.min(1,time*10,(1-time)*10);
  drawToolSprite(ctx,'spray_pesticide',spots[0].x+17,spots[0].y-8,25,-.13,toolGrips.spray_pesticide);
  for (const {x,y} of spots) for (let index=0;index<10;index++) {
    const progress=clamp(time*1.7-index*.04,0,1);
    ctx.globalAlpha=Math.sin(progress*Math.PI)*.9;
    const spread=(index%5-2)*(2+progress*4);
    rect(ctx,x+18*(1-progress)+spread,y-10+12*progress-index%3,1+(index%3===0),1,'#e1edc3');
  }
  ctx.restore();
}

function atCanvas(event, canvas) {
  const box = canvas.getBoundingClientRect();
  return { x: (event.clientX - box.left) / box.width * sceneWidth, y: (event.clientY - box.top) / box.height * sceneHeight };
}

function pestPositions(paths,time) {
  return paths.map(({x,y,angle,size,phase,potId,opacity})=>{
    const progress=time/1800+phase;
    const along=(8+2.7*Math.sin(progress))*size;
    const across=Math.cos(progress*2)*1.1*size;
    return {
      x:Math.round((x+Math.cos(angle)*along-Math.sin(angle)*across)*2)/2,
      y:Math.round((y+Math.sin(angle)*along+Math.cos(angle)*across)*2)/2,
      potId,opacity,step:Math.floor(progress*8)%2,
    };
  });
}

function paintPests(ctx,spots) {
  ctx.save();
  ctx.fillStyle='#29251e';
  for (const {x,y,opacity,step} of spots) {
    ctx.globalAlpha=opacity;
    ctx.fillRect(x-1,y-.5,2,1.5);
    for (let row=-1;row<=1;row++) {
      const reach=(row+1+step)%2*.5;
      ctx.fillRect(x-1.5-reach,y+row,.5+reach,.5);
      ctx.fillRect(x+1,y+row,.5+reach,.5);
    }
  }
  ctx.restore();
}

function paintFocusBracket(ctx,marker,drop=false) {
  const art=assets['focus-bracket'];
  if (!art || !marker) return;
  const width=Math.round(marker.width*.86+9);
  ctx.save();
  if (drop) ctx.filter='hue-rotate(43deg)';
  ctx.drawImage(art.sprite,...art.box,Math.round(marker.x-width/2),shelf-4,width,8);
  ctx.restore();
}

function paintPottedPlant(ctx,pot,active,cut,effect,time,day,options,pestPaths,opacity=1) {
  const base=potOrigin(pot.kind,pot.deskX);
  const previousPot=effect?.previousPots?.get(pot.id);
  const ownEffect=effect && (effect.type==='next_day' || effect.potId===pot.id) ? {...effect,previousPot} : undefined;
  const section=active && options.section && pot.kind==='harvest';
  const beforeDig=ownEffect?.type==='shovel' && time<.5 && previousPot?.plant;
  const pestLeaves=pestPaths && Number.isInteger(pot.plant?.pestSince) && pot.plant.stress<65 ? [] : null;
  const [width,height]=sizes[pot.kind];
  const focus=active?{x:base.x,top:shelf-height,width}:null;
  contactShadow(ctx,base.x,shelf,Math.round(width*.53));
  object(ctx,section && assets.section?'section':pot.kind,base.x,shelf);
  if (section) soilCutaway(ctx,beforeDig?previousPot:pot,day,ownEffect,time);
  if (beforeDig) {
    ctx.save();
    ctx.globalAlpha=Math.max(.05,1-time*2);
    vine(ctx,previousPot,null,null,1,day,null,focus);
    ctx.restore();
  } else vine(ctx,pot,active?cut:null,ownEffect,time,day,pestLeaves,focus);
  if (pestLeaves) {
    pestLeaves.sort((a,b)=>(b.node.pestDamage ?? 0)-(a.node.pestDamage ?? 0));
    const leaves=pestLeaves.length ? pestLeaves.slice(0,2) : [{x:base.x-3,y:base.y,angle:0,size:.36,node:{id:0}}];
    for (const {x,y,angle,size,node} of leaves) {
      pestPaths.push({x,y,angle,size,phase:pot.deskX*.037+node.id*1.9,potId:pot.id,opacity});
    }
  }
  return focus;
}

export function drawPotGhost(canvas,pot,day) {
  const ctx=canvas.getContext('2d');
  const centered={...pot,deskX:canvas.width/2};
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.translate(0,canvas.height-shelf-4);
  paintPottedPlant(ctx,centered,false,null,null,1,day,{});
}

export function createDesktopPotView(canvas) {
  const source=document.createElement('canvas');
  source.width=sceneWidth;
  source.height=shelf+5;
  const ctx=source.getContext('2d',{willReadFrequently:true});
  const output=canvas.getContext('2d');
  output.imageSmoothingEnabled=false;
  let previousPot,previousDay,projection;

  function prepare(pot,day) {
    const {width,height}=source;
    const anchor=pot.deskX??180;
    ctx.clearRect(0,0,width,height);
    const pests=[];
    paintPottedPlant(ctx,{...pot,deskX:anchor},false,null,null,1,day,{},pests);
    paintPests(ctx,pestPositions(pests,day*86400000));
    const pixels=ctx.getImageData(0,0,width,height).data;
    let left=width,right=0,top=height,bottom=0;
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
      if (pixels[(y*width+x)*4+3]<12) continue;
      left=Math.min(left,x);
      right=Math.max(right,x+1);
      top=Math.min(top,y);
      bottom=Math.max(bottom,y+1);
    }
    if (right<=left || bottom<=top) return null;
    const base=potOrigin(pot.kind,anchor);
    left=Math.min(left,Math.round(anchor-24));
    right=Math.max(right,Math.round(anchor+39));
    top=Math.min(top,Math.max(0,Math.round(base.y-50)));
    const w=right-left,h=bottom-top;
    const scale=Math.min(1.55,(canvas.width-10)/w,(canvas.height-8)/h);
    const drawWidth=Math.round(w*scale), drawHeight=Math.round(h*scale);
    const x=Math.round(clamp(canvas.width/2-(anchor-left)*scale,5,canvas.width-5-drawWidth));
    const y=canvas.height-4-drawHeight;
    return {base,left,top,w,h,x,y,drawWidth,drawHeight};
  }

  return (pot,day,effect,progress=1)=>{
    if (pot!==previousPot || day!==previousDay) {
      projection=prepare(pot,day);
      previousPot=pot;
      previousDay=day;
    }
    output.clearRect(0,0,canvas.width,canvas.height);
    if (!projection) return;
    const {base,left,top,w,h,x,y,drawWidth,drawHeight}=projection;
    output.drawImage(source,left,top,w,h,x,y,drawWidth,drawHeight);
    if (effect) {
      output.save();
      output.translate(x,y);
      output.scale(drawWidth/w,drawHeight/h);
      output.translate(-left,-top);
      if (effect.action==='water' || effect.action==='fertilize') watering(output,base.x,base.y,progress,effect.action==='fertilize');
      if (effect.action==='loosen' || effect.action==='shovel') workingSoil(output,base.x,base.y,progress,effect.action==='shovel');
      if (effect.action==='cut' && effect.before) {
        const before={...effect.before,deskX:effect.before.deskX??base.x};
        pruning(output,pot,{previousPots:new Map([[pot.id,before]]),nodeId:effect.nodeId},progress);
      }
      output.restore();
    }
  };
}

export function createView(canvas) {
  canvas.width = 768;
  canvas.height = 412;
  function layer(native = false) {
    const surface = document.createElement('canvas');
    surface.width = native ? sceneWidth : canvas.width;
    surface.height = native ? sceneHeight : canvas.height;
    return surface;
  }
  const display = canvas.getContext('2d');
  display.scale(2,2);
  display.imageSmoothingEnabled = false;
  const actors = layer(), foreground = layer(), shadow = layer(true);
  const secondary=layer();
  const secondaryCtx=secondary.getContext('2d');
  secondaryCtx.scale(2,2);
  secondaryCtx.imageSmoothingEnabled=false;
  const fallenCanvas=layer();
  const fallenCtx=fallenCanvas.getContext('2d');
  fallenCtx.scale(2,2);
  const ctx = actors.getContext('2d');
  const front = foreground.getContext('2d');
  ctx.scale(2,2);
  front.scale(2,2);
  ctx.imageSmoothingEnabled = false;
  front.imageSmoothingEnabled = false;
  const room = createRoomLayers(backdrop());
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  const [flameX,flameY,flameWidth,flameHeight]=flameBounds;
  const flameBase=document.createElement('canvas');
  flameBase.width=flameWidth*2;
  flameBase.height=flameHeight*2;
  const flameCtx=flameBase.getContext('2d');
  let flameLit=false, flamePhase=0, flameTimer;
  let pestPaths=[], visiblePests=[];
  let selectionMarker, dropMarker, arrowY, overlayTime=0, overlayTimer;
  let scene;
  let visibleStack=[], visibleHarvest=[];
  let leafCount=-1,lastLeaf;
  let pointX=0,pointY=0,goalX=0,goalY=0,wallX=0,wallY=0,skyX=0,skyY=0,frameId,lastFrame;
  function repaintFlame() {
    display.drawImage(flameBase,flameX,flameY,flameWidth,flameHeight);
    paintLampFlame(display,flamePhase);
  }
  function syncFlame() {
    if (!flameLit || !canvas.isConnected || document.hidden || motionPreference.matches) {
      clearTimeout(flameTimer);
      flameTimer=undefined;
      if (flameLit && flamePhase!==0 && motionPreference.matches) {
        flamePhase=0;
        repaintFlame();
      }
      return;
    }
    if (flameTimer!==undefined) return;
    flameTimer=setTimeout(()=>{
      flameTimer=undefined;
      if (!flameLit || !canvas.isConnected || document.hidden || motionPreference.matches) return;
      flamePhase=(flamePhase+1)%8;
      repaintFlame();
      syncFlame();
    },126);
  }
  function paintOutdoorLayer(layer,depth) {
    const x=Math.round(skyX*depth*2)/2,y=Math.round(skyY*depth*2)/2;
    display.drawImage(layer,x,y,sceneWidth,sceneHeight);
  }
  function paintRoom() {
    paintOutdoorLayer(room.sky,.6);
    paintOutdoorLayer(room.clouds,.6);
    paintOutdoorLayer(room.landscape,.85);
    paintOutdoorLayer(room.near,1.2);
    display.drawImage(room.wall,wallX-room.wallPadding,wallY-room.wallPadding);
    display.drawImage(foreground,0,0,sceneWidth,sceneHeight);
    paintFocusBracket(display,selectionMarker,dropMarker?.x===selectionMarker?.x);
    if (dropMarker?.x!==selectionMarker?.x) paintFocusBracket(display,dropMarker,true);
  }
  function positionOverlays() {
    visiblePests=pestPositions(pestPaths,overlayTime);
    if (selectionMarker && assets['focus-arrow']) {
      const bob=Math.round(1.75*(1-Math.cos(overlayTime*Math.PI/820)));
      const bottom=Math.max(propHeight('focus-arrow',focusArrowWidth,9)+7,Math.round(selectionMarker.top)-7);
      arrowY=bottom-bob;
    } else arrowY=undefined;
  }
  function paintOverlays() {
    paintPests(display,visiblePests);
    if (arrowY!==undefined) paintProp(display,'focus-arrow',selectionMarker.x,arrowY,focusArrowWidth);
  }
  function repaintOverlays() {
    // Restore just the patches covered by the previous animation frame.
    display.save();
    display.beginPath();
    if (room.weatherAnimating) display.rect(...room.weatherBounds);
    for (const {x,y} of visiblePests) display.rect(x-3,y-3,6,6);
    if (arrowY!==undefined) {
      const height=propHeight('focus-arrow',focusArrowWidth,9);
      display.rect(selectionMarker.x-focusArrowWidth/2-2,arrowY-height-1,focusArrowWidth+4,height+2);
    }
    display.clip();
    if (room.weatherAnimating) room.paintWeather(overlayTime);
    paintRoom();
    if (flameLit) repaintFlame();
    display.restore();
    positionOverlays();
    paintOverlays();
  }
  function syncOverlays() {
    if ((!pestPaths.length && arrowY===undefined && !room.weatherAnimating) || !canvas.isConnected || document.hidden || motionPreference.matches) {
      clearTimeout(overlayTimer);
      overlayTimer=undefined;
      return;
    }
    if (overlayTimer!==undefined) return;
    const interval=arrowY!==undefined?72:room.weatherAnimating?90:180;
    overlayTimer=setTimeout(()=>{
      overlayTimer=undefined;
      if (!canvas.isConnected || document.hidden || motionPreference.matches) return;
      overlayTime+=interval;
      repaintOverlays();
      syncOverlays();
    },interval);
  }
  function syncMotion() {
    syncFlame();
    syncOverlays();
  }
  if (canvas.isConnected) {
    document.addEventListener('visibilitychange',syncMotion);
    motionPreference.addEventListener('change',syncMotion);
  }
  function compose() {
    paintRoom();
    if (flameLit) {
      flameCtx.drawImage(canvas,flameX*2,flameY*2,flameWidth*2,flameHeight*2,0,0,flameBase.width,flameBase.height);
      repaintFlame();
    }
    paintOverlays();
    syncMotion();
  }
  function frame(now) {
    const ease=1-Math.exp(-Math.min(48,now-lastFrame)/62);
    lastFrame=now;
    pointX+=(goalX-pointX)*ease;
    pointY+=(goalY-pointY)*ease;
    const settled=Math.abs(goalX-pointX)<.02 && Math.abs(goalY-pointY)<.02;
    if (settled) { pointX=goalX; pointY=goalY; }
    const x=-Math.round(pointX*3)/2, y=-Math.round(pointY*2)/2;
    const backX=-Math.round(pointX*7)/2,backY=-Math.round(pointY*4)/2;
    if (x!==wallX || y!==wallY || backX!==skyX || backY!==skyY) {
      wallX=x; wallY=y; skyX=backX; skyY=backY;
      compose();
    }
    frameId=settled ? undefined : requestAnimationFrame(frame);
  }
  function pointer(event) {
    const position = event && !motionPreference.matches ? atCanvas(event,canvas) : null;
    goalX = position ? clamp(position.x/sceneWidth*2-1,-1,1) : 0;
    goalY = position ? clamp(position.y/sceneHeight*2-1,-1,1) : 0;
    if (scene && frameId===undefined && (pointX!==goalX || pointY!==goalY)) {
      lastFrame=performance.now();
      frameId=requestAnimationFrame(frame);
    }
  }
  canvas.dataset.renderer = 'pixel';
  function renderFallen(items,effect,time) {
    const staticLeaves=effect?.type==='next_day' ? effect.previousLeaves : items;
    if (staticLeaves.length!==leafCount || staticLeaves.at(-1)?.id!==lastLeaf) {
      fallenCtx.clearRect(0,0,sceneWidth,sceneHeight);
      for (const item of staticLeaves) drawFallenLeaf(fallenCtx,item,undefined,1);
      leafCount=staticLeaves.length;
      lastLeaf=staticLeaves.at(-1)?.id;
    }
    ctx.drawImage(fallenCanvas,0,0,sceneWidth,sceneHeight);
    if (effect?.type==='next_day') {
      for (const item of items) if (!effect.previousLeafIds.has(item.id)) drawFallenLeaf(ctx,item,effect,time);
    }
  }
  return {
    pointer,
    holdPointer() { goalX=pointX; goalY=pointY; },
    draw(garden, pot, cut, effect, time = 1, options = {}) {
      const outside = options.window || windowState(garden?.day);
      const lampStrength=Number(garden?.lampLit===true);
      flameLit=Boolean(lampStrength);
      if (!flameLit) flamePhase=0;
      canvas.dataset.season=String(outside.season);
      canvas.dataset.period=outside.period;
      canvas.dataset.weather=outside.weather;
      canvas.dataset.windy=String(outside.windy);
      canvas.dataset.frost=outside.iceGrowth>0 ? outside.heart && outside.iceGrowth>.45?'heart':'ice' : 'none';
      const noteAuthors=garden?.notes?.slice(-3).map(note=>note.actor);
      const lightingChanged=room.update(outside,lampStrength,garden?.goldSweetPotatoes ?? 0,garden?.driedSweetPotatoes ?? 0,noteAuthors);
      if (lightingChanged) room.paintWeather(overlayTime);
      if (!garden) {
        front.clearRect(0,0,sceneWidth,sceneHeight);
        front.drawImage(room.desk,0,0);
        scene=undefined;
        pestPaths=[];
        selectionMarker=dropMarker=undefined;
        visibleStack=visibleHarvest=[];
        positionOverlays();
        compose();
        return;
      }
      const base = pot && potOrigin(pot.kind,pot.deskX ?? 180);
      const leafDay = garden.day + (garden.clock?.elapsed ?? 0)/(garden.clock?.daySeconds || 86400);
      const section = Boolean(options.section && pot?.kind === 'harvest');
      const sceneKey=[garden,pot,cut,effect,time,leafDay,section,options.boxOpen,options.parcelFocus,options.selectedCutting,options.wiltedCuttings,options.dropTarget];
      if (!lightingChanged && scene?.every((part,index)=>part===sceneKey[index])) return;
      scene=sceneKey;
      pestPaths=[];
      ctx.clearRect(0,0,sceneWidth,sceneHeight);
      const water = garden.nurseryWater ?? Math.max(0,...garden.nursery.map(seed=>seed.water ?? 0));
      const previousWater = effect?.previousWater ?? water;
      nursery(ctx,garden.nursery,previousWater+(water-previousWater)*time,leafDay);
      const active=Number.isFinite(pot?.deskX);
      const dropPot=garden.pots.find(item=>item.id===options.dropTarget && Number.isFinite(item.deskX));
      const accepting=dropPot?.id!==pot?.id?dropPot:undefined;
      dropMarker=options.dropTarget==='basket'?{x:basketX,width:sizes.basket[0]}
        :dropPot && {x:dropPot.deskX,width:sizes[dropPot.kind][0]};
      const others=garden.pots.filter(item=>item!==accepting && item.id!==pot?.id && Number.isFinite(item.deskX));
      if (active && others.length) {
        secondaryCtx.clearRect(0,0,sceneWidth,sceneHeight);
        for (const item of others) paintPottedPlant(secondaryCtx,item,false,null,effect,time,leafDay,options,pestPaths,.5);
        ctx.save();
        ctx.globalAlpha=.5;
        ctx.drawImage(secondary,0,0,sceneWidth,sceneHeight);
        ctx.restore();
      } else for (const item of others) paintPottedPlant(ctx,item,false,null,effect,time,leafDay,options,pestPaths);
      if (accepting) paintPottedPlant(ctx,accepting,false,null,effect,time,leafDay,options,pestPaths);
      selectionMarker=active?paintPottedPlant(ctx,pot,true,cut,effect,time,leafDay,options,pestPaths):undefined;
      positionOverlays();
      const storage=paintStorage(ctx,garden,base,effect,time,options);
      visibleStack=storage.stack;
      visibleHarvest=storage.harvest;
      garden.cuttings.forEach((cutting,index) => detachedVine(ctx,cuttingLayout(cutting,index,leafDay),options.wiltedCuttings?.has(cutting.id),options.selectedCutting===cutting.id));
      if ((effect?.type === 'water' || effect?.type === 'fertilize') && (effect.basket || Number.isFinite(pot?.deskX))) {
        watering(ctx, effect.basket ? basketX : base.x, effect.basket ? shelf - 37 : base.y, time, effect.type === 'fertilize');
      }
      if ((effect?.type === 'loosen' || effect?.type === 'shovel') && Number.isFinite(pot?.deskX)) workingSoil(ctx, base.x, base.y, time, effect.type === 'shovel');
      if (effect?.type==='cut' && pot?.id===effect.potId && Number.isFinite(pot?.deskX)) pruning(ctx,pot,effect,time);
      if (effect?.type==='spray_pesticide' && pot?.id===effect.potId) pesticideMist(ctx,visiblePests.filter(pest=>pest.potId===pot.id),time);
      renderFallen(garden.fallenLeaves ?? [],effect,time);
      paintDesk(front,room.desk,actors,ctx,shadow,outside,lampStrength);
      compose();
    },
    hit(event, pot, day) {
      if (!pot?.plant || !Number.isFinite(pot.deskX)) return null;
      const pose = vinePose(pot);
      const { x, y } = atCanvas(event,canvas);
      let best = 12, match = null;
      for (const node of pot.plant.nodes.slice(1)) {
        const point = pose.get(node.id);
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < best) { best = distance; match = node.id; }
      }
      if (best < 6) return match;
      for (const { node, angle, length } of [...leafSlots(pot, pose)].reverse()) {
        const point = pose.get(node.id);
        const size=leafScale(node,Math.min(day,pot.plant.leafStopDay ?? day));
        const dx = x - point.x, dy = y - point.y;
        const u = (dx * Math.cos(angle) + dy * Math.sin(angle) - length) / size;
        const v = (-dx * Math.sin(angle) + dy * Math.cos(angle)) / size;
        if (((u - 8) / 9) ** 2 + (v / 6.6) ** 2 <= 1) return node.id;
      }
      return match;
    },
    target(event, garden, boxOpen) {
      const { x, y } = atCanvas(event,canvas);
      const foam=Math.abs(x-foamX)<=foamWidth/2+2 && y>=foamY-propHeight(boxOpen?'foam-open':'foam',foamWidth,32)-3 && y<=foamY+3;
      if (boxOpen && foam) return 'box';
      if (this.parcelAt(event,garden)) return 'parcel';
      if (foam) return 'box';
      if (this.basketAt(event)) return 'basket';
      return this.potAt(event,garden) ? 'pot' : null;
    },
    basketAt(event) {
      const {x,y}=atCanvas(event,canvas);
      return Math.abs(x-basketX)<=20 && y>=shelf-sizes.basket[1]-3 && y<=shelf+3;
    },
    starterAt(event) {
      const starter=visibleStack.find(box=>Number.isFinite(box.starterY));
      if (!starter) return false;
      const {x,y}=atCanvas(event,canvas);
      return Math.abs(x-starter.x)<=starterWidth/2+2 && y>=starter.starterY-22 && y<=starter.starterY+8;
    },
    harvestAt(event) {
      if (!visibleHarvest.length) return;
      const {x,y}=atCanvas(event,canvas);
      const illustrated=Boolean(assets['foam-open']);
      if (y<(illustrated?145:155) || y>(illustrated?162:169) || Math.abs(x-foamX)>28) return;
      const spot=visibleHarvest.findLast(crop=>{
        const dx=x-crop.x,dy=y-crop.y,cos=Math.cos(crop.angle),sin=Math.sin(crop.angle);
        const u=(dx*cos+dy*sin)/crop.size,v=(-dx*sin+dy*cos)/crop.size;
        const body=(u/21)**2+(v/12)**2<=1;
        const sprout=crop.sprouted && ((u-8)/12)**2+((v+17)/11)**2<=1;
        return body || sprout;
      });
      if (spot?.sprouted) return spot.id;
    },
    parcelAt(event,garden) {
      const {x,y}=atCanvas(event,canvas);
      return visibleStack.findLast(item=>{
        if (item.id==='starter-box' && garden.starter!=='parcel') return false;
        const width=item.open?Math.round(item.width*1.34):item.width;
        const height=propHeight(item.open?'parcel-open':'parcel',width,Math.round(width*.9));
        return Math.abs(x-item.x)<=width/2 && y>=item.y-height && y<=item.y;
      })?.id;
    },
    potAt(event,garden) {
      const {x,y}=atCanvas(event,canvas);
      return garden.pots.find(pot=>{
        if (!Number.isFinite(pot.deskX)) return false;
        const [w,h]=sizes[pot.kind];
        return Math.abs(x-pot.deskX)<=w/2+2 && y>=shelf-h-3 && y<=shelf+4;
      });
    },
    pestAt(event) {
      const {x,y}=atCanvas(event,canvas);
      return visiblePests.findLast(point=>Math.hypot(x-point.x,y-point.y)<=5)?.potId;
    },
    deskX(event) {
      const {x,y}=atCanvas(event,canvas);
      if (y>=110 && y<=204 && x>=deskRail.left && x<=deskRail.right) return x;
    },
    fallenAt(event,fallen) {
      const {x,y}=atCanvas(event,canvas);
      for (let index=fallen.length-1;index>=0;index--) {
        const item=fallen[index];
        const reach=17*item.size+2;
        if (Math.abs(x-item.x)>reach || Math.abs(y-item.y)>reach) continue;
        const u=((x-item.x)*Math.cos(item.angle)+(y-item.y)*Math.sin(item.angle))/item.size;
        const v=(-(x-item.x)*Math.sin(item.angle)+(y-item.y)*Math.cos(item.angle))/item.size;
        if (((u-8)/9)**2+(v/7)**2<=1) return item.id;
      }
    },
    cuttingAt(event,garden) {
      return detachedHit(atCanvas(event,canvas),garden.cuttings,cuttingLayout,garden.day);
    },
    seedlingAt(event,garden) {
      const point=atCanvas(event,canvas);
      if (point.y>shelf-33 || this.potAt(event,garden)) return;
      return detachedHit(point,garden.nursery,nurseryLayout,garden.day+(garden.clock?.elapsed ?? 0)/(garden.clock?.daySeconds || 86400));
    },
  };
}
