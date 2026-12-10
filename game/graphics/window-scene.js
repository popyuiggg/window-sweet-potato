import { spriteCells } from './sprites.js';

const width = 384, height = 206;
const wallPadding = 4;
const lampX = 367, lampFoot = 49, lampLightY = 33;
export const flameBounds=[lampX-5,31,10,11];
export const seasonNames = ['春', '夏', '秋', '冬'];
export const periods = { dawn: 6.5, day: 12, dusk: 18, night: 23 };
const periodNames = { dawn: '清晨', day: '白昼', dusk: '黄昏', night: '夜晚' };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lights = {
  night: { tint: [31, 41, 75], veil: .54, foliage: [42, 55, 91], foliageAlpha: .5, ray: [140, 181, 239], beam: .095, shadow: .24, shift: -.30, fall: .15, reach: 85, elevation: .48, lantern: 1 },
  dawn: { tint: [94, 64, 82], veil: .21, foliage: [179, 125, 118], foliageAlpha: .12, ray: [255, 189, 139], beam: .38, shadow: .39, shift: 1.32, fall: .26, reach: 211, elevation: .14, lantern: .14 },
  day: { tint: [86, 83, 99], veil: .045, foliage: [239, 199, 139], foliageAlpha: .065, ray: [255, 227, 161], beam: .30, shadow: .45, shift: .56, fall: .18, reach: 100, elevation: .87, lantern: 0 },
  dusk: { tint: [93, 55, 73], veil: .30, foliage: [193, 104, 101], foliageAlpha: .18, ray: [255, 157, 100], beam: .46, shadow: .42, shift: 1.55, fall: .29, reach: 243, elevation: .075, lantern: .43 },
};
const keyframes = [[0,'night'],[4.7,'night'],[6.5,'dawn'],[9.5,'day'],[15.3,'day'],[18,'dusk'],[20.4,'night'],[24,'night']];
const color = (rgb, alpha = 1) => `rgba(${rgb.map(Math.round).join(',')},${alpha})`;

export function windowState(day, preview = {}, clock = new Date()) {
  const number = Math.max(0, (day || 1) - 1);
  const automatic = Math.floor(number / 28) % 4;
  const season = Number.isInteger(preview.season) && preview.season >= 0 && preview.season < seasonNames.length ? preview.season : automatic;
  const localHour = clock.getHours() + clock.getMinutes() / 60 + clock.getSeconds() / 3600;
  const hour = Object.hasOwn(periods, preview.period) ? periods[preview.period] : localHour;
  const period = hour < 5 || hour >= 20 ? 'night' : hour < 9 ? 'dawn' : hour < 16.8 ? 'day' : 'dusk';
  const minute = Math.floor(hour * 60 + .0001);
  const clockLabel = `${String(Math.floor(minute / 60)).padStart(2,'0')}:${String(minute % 60).padStart(2,'0')}`;
  const next = keyframes.findIndex(([time]) => time > hour);
  const [start, from] = keyframes[next - 1], [end, to] = keyframes[next];
  const fraction = (hour - start) / (end - start);
  const ease = fraction * fraction * (3 - 2 * fraction);
  const mix = (a,b) => a + (b-a) * ease;
  const light = Object.fromEntries(Object.keys(lights.day).map(key => {
    const a = lights[from][key], b = lights[to][key];
    return [key, Array.isArray(a) ? a.map((entry, i) => mix(entry,b[i])) : mix(a,b)];
  }));
  const nightProgress=hour>=19.8 ? clamp((hour-19.8)/1.2,0,1) : clamp((5.9-hour)/1.1,0,1);
  const moonlight=nightProgress**2*(3-2*nightProgress);
  return { season, hour, period, month:clock.getMonth(), moonlight, light, clockLabel, label: `${seasonNames[season]} · ${periodNames[period]}`,
    year: Math.floor(number / 112) + 1, seasonalDay: number % 28 + 1 };
}

const fallbackPanes = [[33,24,46,44],[86,24,50,44],[33,73,46,42],[86,73,50,42]];
let art = { panes: fallbackPanes };

export async function loadWindowArt(getUrl) {
  async function decode(name) {
    const url = getUrl(name);
    if (!url) return null;
    const image = new Image();
    image.src = url;
    try { await image.decode(); return image; }
    finally { URL.revokeObjectURL(url); }
  }
  const [room,views,lamps,early,late,gold,netCells]=await Promise.all([
    decode('pixel-room'),decode('seasons'),spriteCells(getUrl('hanging-lamp'),2),
    spriteCells(getUrl('wall-art-early'),3,2),spriteCells(getUrl('wall-art-late'),3,2),spriteCells(getUrl('gold-trophy')),
    spriteCells(getUrl('drying-net'),2,2),
  ]);
  const paintings=Array.from({length:12},(_,month)=>month<6?early[month]:late[month-6]);
  const dryingNets=netCells.map(bakeDryingNet);
  art={room,views,lamps,litGlass:lamps[1] && prepareLampGlass(lamps[1]),paintings,gold:gold[0],dryingNets,panes:room?findPanes(room):fallbackPanes};
}

function findPanes(image) {
  const surface = document.createElement('canvas');
  surface.width = width; surface.height = height;
  const ctx = surface.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image,0,0,width,height);
  const rgba = ctx.getImageData(0,0,width,height).data;
  const marked = new Uint8Array(width * height);
  for (let y = 5; y < 156; y++) for (let x = 8; x < 176; x++) {
    const p = y*width+x, i = p*4;
    const [red, green, blue] = [rgba[i],rgba[i+1],rgba[i+2]];
    if (green > red * 1.27 && blue > red * 1.32 && green > 94 && blue > 112 && Math.abs(green-blue)<51) marked[p]=1;
  }
  const areas = [];
  for (let p=0;p<marked.length;p++) {
    if (!marked[p]) continue;
    const visit=[p]; marked[p]=0;
    let minX=width,minY=height,maxX=0,maxY=0;
    for (let j=0;j<visit.length;j++) {
      const spot=visit[j], x=spot%width, y=Math.floor(spot/width);
      minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y);
      for (const next of [spot-1,spot+1,spot-width,spot+width]) if (marked[next]) { marked[next]=0; visit.push(next); }
    }
    if (visit.length > 350) areas.push([minX,minY,maxX-minX+1,maxY-minY+1]);
  }
  if (areas.length !== 4) return fallbackPanes;
  return areas;
}

function drawOutside(ctx, state, bounds, tile) {
  const {left,top,right,bottom} = bounds;
  const w=right-left,h=bottom-top;
  const margin=6;
  ctx.fillStyle=['#a5c99e','#77a88b','#c98257','#abc2ca'][state.season];
  ctx.fillRect(left-margin,top-margin,w+margin*2,h+margin*2);
  if (tile) ctx.drawImage(tile,left-margin,top-margin,w+margin*2,h+margin*2);
  ctx.fillStyle=color(state.light.tint,clamp(state.light.veil*.83+state.light.lantern*.21,0,.76));
  ctx.fillRect(left-margin,top-margin,w+margin*2,h+margin*2);
  if (state.moonlight>0) {
    ctx.globalCompositeOperation='saturation';
    ctx.fillStyle=color([110,110,110],state.moonlight*.6);
    ctx.fillRect(left-margin,top-margin,w+margin*2,h+margin*2);
    ctx.globalCompositeOperation='source-over';
    ctx.fillStyle=color([16,23,36],state.moonlight*.19);
    ctx.fillRect(left-margin,top-margin,w+margin*2,h+margin*2);
  }
  ctx.globalCompositeOperation='screen';
  glow(ctx,left+w*.53,top+h*.19,w*.79,h*.52,.24,state.light.ray,state.light.beam*.28);
  ctx.globalCompositeOperation='source-over';
  if (state.light.lantern > .65) {
    ctx.fillStyle='#e4e9ca99';
    for (const [x,y] of [[.16,.18],[.29,.10],[.61,.21],[.68,.13],[.90,.15]]) ctx.fillRect(Math.round(left+w*x),Math.round(top+h*y),1,1);
  }
  if (state.season === 3) {
    ctx.fillStyle='#d6e7f49c';
    for (const [x,y] of [[.16,.36],[.29,.22],[.61,.45],[.68,.53],[.90,.69],[.46,.13],[.33,.64],[.87,.33],[.44,.83]]) ctx.fillRect(Math.round(left+w*x),Math.round(top+h*y),1,1);
  }
}

function glow(ctx, x, y, rx, ry, angle, tint, strength) {
  ctx.save();
  ctx.translate(x,y); ctx.rotate(angle); ctx.scale(rx,ry);
  const fade=ctx.createRadialGradient(0,0,0,0,0,1);
  fade.addColorStop(0,color(tint,strength));
  fade.addColorStop(.25,color(tint,strength*.82));
  fade.addColorStop(.55,color(tint,strength*.37));
  fade.addColorStop(.8,color(tint,strength*.08));
  fade.addColorStop(1,color(tint,0));
  ctx.fillStyle=fade; ctx.fillRect(-1,-1,2,2);
  ctx.restore();
}

function windowGlow(ctx, state, window, strength) {
  const {light} = state;
  const x = window.right - 17;
  const y = window.top + 52 - light.elevation * 23;
  const length = light.reach;
  const amount = light.beam * strength;
  ctx.save();
  ctx.globalCompositeOperation='screen';
  // Overlapping soft pools suggest a slanting shaft without tracing a hard polygon edge.
  glow(ctx,x-6,y+17,41,55,.23,light.ray,amount*.47);
  glow(ctx,x+length*.32,y+48,length*.58+39,42,.44+light.elevation*.17,light.ray,amount*.68);
  glow(ctx,x+length*.68,y+86,length*.48+41,43,.36,light.ray,amount*.23);
  glow(ctx,x+length*.52,175,56+length*.24,22,.08,light.ray,amount*.47);
  ctx.restore();
}

function fallbackLamp(ctx,strength) {
  function block(x,y,w,h,shade) {
    ctx.fillStyle=shade;
    ctx.fillRect(lampX+x,lampFoot+y,w,h);
  }
  block(-13,-1,26,3,'#332a2b');
  block(-11,-5,22,4,'#75543c');
  block(-10,-6,20,2,'#b18a57');
  block(-2,-36,5,1,'#30272a');
  block(-4,-35,9,2,'#483331');
  block(-5,-33,2,4,'#594031');block(4,-33,2,4,'#594031');
  block(-3,-35,6,1,'#b88b58');
  block(-7,-30,14,2,'#a77d4f');
  block(-9,-28,18,2,'#83603f');
  block(-11,-26,22,3,'#513934');
  block(-10,-25,18,1,'#ce9b66');
  block(-9,-23,18,17,'#473231');
  block(-7,-22,14,15,strength>.1?'#a46b44':'#56616a');
  block(-5,-22,10,13,strength>.1?'#bc8750':'#697471');
  block(-8,-22,1,15,'#b78b59');block(7,-22,1,15,'#ad7a4d');
  block(-5,-22,1,5,strength>.1?'#e0b681':'#9da996');
  block(5,-17,1,6,strength>.1?'#d09a69':'#849487');
  block(-9,-8,18,2,'#8f693f');block(-11,-4,20,1,'#d29e63');
}

function prepareLampGlass(on) {
  const glass=surface(24,33);
  const ctx=glass.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(on.sprite,...on.box,0,0,24,33);
  const patch=ctx.getImageData(8,17,8,7);
  for (let y=0;y<7;y++) for (let x=1;x<7;x++) {
    const a=y*32, i=a+x*4, mix=x/7;
    for (let channel=0;channel<3;channel++) patch.data[i+channel]=patch.data[a+channel]*(1-mix)+patch.data[a+28+channel]*mix;
  }
  ctx.putImageData(patch,8,17);
  return glass;
}

const flameTips=[[-.5,4],[0,5],[.5,6],[1,4],[.5,5],[-.5,6],[-1,5],[-.5,4]];

export function paintLampFlame(ctx,phase=0) {
  const [tilt,height]=flameTips[phase%flameTips.length];
  const wick=40;
  ctx.fillStyle='#e69d58';
  ctx.fillRect(lampX-2,wick-2.5,4,2.5);
  ctx.fillStyle='#ffbf64';
  ctx.fillRect(lampX-1+tilt*.5,wick-3.5,2.5,3);
  ctx.fillRect(lampX-.5+tilt,wick-height,1.5,height-2);
  ctx.fillStyle='#ffeaa6';
  ctx.fillRect(lampX-.5+tilt*.45,wick-3,1.5,2.5);
  ctx.fillStyle='#745037';
  ctx.fillRect(lampX-.5,wick,1.5,.5);
}

function lamp(ctx,strength,moonlight) {
  ctx.save();
  ctx.globalCompositeOperation='screen';
  glow(ctx,lampX,lampLightY+11,71,80,0,[255,169,87],strength*.60);
  ctx.restore();
  const top=lampFoot-33;
  ctx.fillStyle='#4a3734';
  ctx.fillRect(lampX-1,-wallPadding,2,top+wallPadding+1);
  const [off,on]=art.lamps ?? [];
  if (off && on) {
    ctx.save();
    if (moonlight>0) ctx.filter=`brightness(${1-moonlight*.77}) saturate(${1-moonlight*.76})`;
    ctx.drawImage(off.sprite,...off.box,lampX-12,top,24,33);
    if (strength>0) {
      ctx.save();
      ctx.globalAlpha=strength;
      ctx.drawImage(art.litGlass,lampX-12,top);
      ctx.restore();
    }
    ctx.restore();
  } else fallbackLamp(ctx,strength);
  ctx.save();
  ctx.globalCompositeOperation='screen';
  glow(ctx,lampX,lampLightY,29,27,0,[255,193,101],strength*.36);
  ctx.restore();
}

function surface(w,h) {
  const canvas=document.createElement('canvas');
  canvas.width=w;
  canvas.height=h;
  return canvas;
}

function wallTexture(source, deskTop) {
  const pad=wallPadding;
  const stretch=surface(width+pad*2,deskTop+pad*2);
  const ctx=stretch.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(source,0,0,width,deskTop,pad,pad,width,deskTop);
  ctx.drawImage(source,0,0,1,deskTop,0,pad,pad,deskTop);
  ctx.drawImage(source,width-1,0,1,deskTop,width+pad,pad,pad,deskTop);
  ctx.drawImage(stretch,0,pad,stretch.width,1,0,0,stretch.width,pad);
  ctx.drawImage(stretch,0,deskTop+pad-1,stretch.width,1,0,deskTop+pad,stretch.width,pad);
  const soft=surface(stretch.width,stretch.height);
  const blurred=soft.getContext('2d');
  blurred.filter='blur(.56px)';
  blurred.drawImage(stretch,0,0);
  return soft;
}

function moonShadow(ctx,strength) {
  const shade=ctx.createLinearGradient(24,0,345,0);
  shade.addColorStop(0,color([14,16,20],strength*.57));
  shade.addColorStop(.42,color([10,12,15],strength*.70));
  shade.addColorStop(1,color([8,9,11],strength*.84));
  return shade;
}

function hangGoldCrop(ctx,count,sprite) {
  if (!sprite) return;
  for (let index=0;index<count;index++) {
    const row=Math.floor(index/6);
    const slots=Math.min(6,count-row*6);
    const x=Math.round(255.5+(index%6-(slots-1)/2)*17);
    const y=96+row*25;
    ctx.fillStyle='#735338';
    ctx.fillRect(x,y+1,2,2);
    ctx.drawImage(sprite.sprite,...sprite.box,x-5,y,10,21);
  }
}

function bakeDryingNet(cell) {
  if (!cell) return null;
  const [, ,sourceWidth,sourceHeight]=cell.box;
  const height=57;
  const width=Math.min(46,Math.round(height*sourceWidth/sourceHeight));
  const sprite=surface(width,height);
  const ctx=sprite.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(cell.sprite,...cell.box,0,0,width,height);
  return sprite;
}

function hangDryingNet(ctx,sprite) {
  if (!sprite) return;
  const x=329,y=60;
  ctx.save();
  ctx.shadowColor='#412a2338';
  ctx.shadowBlur=.6;
  ctx.shadowOffsetX=1;
  ctx.shadowOffsetY=1;
  ctx.drawImage(sprite,Math.round(x-sprite.width/2),y);
  ctx.restore();
  ctx.fillStyle='#523b2a';
  ctx.fillRect(x-1,y+3,2,2);
  ctx.fillStyle='#cba172';
  ctx.fillRect(x-1,y+3,1,1);
}

function shadeRoom(ctx,state,bounds,moonlight,x,y,w,h) {
  const {light}=state;
  ctx.fillStyle=color(light.tint,light.veil);
  ctx.fillRect(x,y,w,h);
  if (moonlight>0) {
    ctx.globalCompositeOperation='saturation';
    ctx.fillStyle=color([110,110,110],moonlight*.82);
    ctx.fillRect(x,y,w,h);
    ctx.globalCompositeOperation='source-over';
    ctx.fillStyle=moonShadow(ctx,moonlight);
    ctx.fillRect(x,y,w,h);
  }
  windowGlow(ctx,state,bounds,1);
  const vignette=ctx.createRadialGradient(188,97,70,188,97,235);
  vignette.addColorStop(0,'#1a1a2600');
  vignette.addColorStop(1,color([25,23,37],.28+light.lantern*.12));
  ctx.fillStyle=vignette;
  ctx.fillRect(x,y,w,h);
}

export function createRoomLayers(fallback) {
  const sky=surface(width,height);
  const wall=surface(width+wallPadding*2,168+wallPadding*2);
  const desk=surface(width,height);
  const skyCtx=sky.getContext('2d'), wallCtx=wall.getContext('2d'), deskCtx=desk.getContext('2d');
  for (const ctx of [skyCtx,wallCtx,deskCtx]) ctx.imageSmoothingEnabled=false;
  const tiles = new Map();
  let previousArt, previousLight, wallArt, deskTop;
  return {
    sky,wall,desk,wallPadding,
    update(state,lampStrength,gold=0,dried=0) {
      const {light,season,month}=state;
      const moonlight=state.moonlight*(1-lampStrength);
      const displayedGold=Math.min(12,gold);
      const netStage=dried>=12?3:dried>=5?2:dried>0?1:0;
      const lightKey = [season,month,displayedGold,netStage,Math.round(state.moonlight*140),Math.round(lampStrength*140),...Object.values(light).flatMap(value=>Array.isArray(value)?value.map(Math.round):Math.round(value*140))].join(',');
      if (previousArt===art && previousLight===lightKey) return false;
      const source=art.room || fallback;
      if (previousArt!==art) {
        tiles.clear();
        deskTop=art.room?164:168;
        wallArt=wallTexture(source,deskTop);
        wall.height=wallArt.height;
        deskCtx.clearRect(0,0,width,height);
      }
      previousArt=art;
      previousLight=lightKey;
      const bounds = {
        left:Math.min(...art.panes.map(([x])=>x)), top:Math.min(...art.panes.map(([,y])=>y)),
        right:Math.max(...art.panes.map(([x,,w])=>x+w)), bottom:Math.max(...art.panes.map(([,y,,h])=>y+h)),
      };
      if (art.views && !tiles.has(season)) {
        const tile=surface(Math.floor(art.views.width/2),Math.floor(art.views.height/2));
        const ctx=tile.getContext('2d');
        // This distant layer is softened once per season, before the moving layers are composited.
        ctx.filter='blur(1px)';
        ctx.drawImage(art.views,(season%2)*tile.width,Math.floor(season/2)*tile.height,tile.width,tile.height,0,0,tile.width,tile.height);
        tiles.set(season,tile);
      }
      skyCtx.clearRect(0,0,width,height);
      drawOutside(skyCtx,state,bounds,tiles.get(season));
      wallCtx.clearRect(0,0,wall.width,wall.height);
      wallCtx.drawImage(wallArt,0,0);
      wallCtx.save();
      wallCtx.translate(wallPadding,wallPadding);
      const painting=art.paintings?.[month];
      if (painting) wallCtx.drawImage(painting.sprite,...painting.box,228,48,55,41);
      wallCtx.imageSmoothingEnabled=false;
      hangGoldCrop(wallCtx,displayedGold,art.gold);
      hangDryingNet(wallCtx,art.dryingNets?.[netStage]);
      shadeRoom(wallCtx,state,bounds,moonlight,-wallPadding,-wallPadding,wall.width,wall.height);
      for (const [x,y,w,h] of art.panes) wallCtx.clearRect(x,y,w,h);
      wallCtx.restore();
      const deskHeight=height-deskTop;
      deskCtx.clearRect(0,0,width,height);
      deskCtx.save();
      deskCtx.beginPath();
      deskCtx.rect(0,deskTop,width,deskHeight);
      deskCtx.clip();
      deskCtx.drawImage(source,0,deskTop,width,deskHeight,0,deskTop,width,deskHeight);
      shadeRoom(deskCtx,state,bounds,moonlight,0,deskTop,width,deskHeight);
      deskCtx.globalCompositeOperation='screen';
      glow(deskCtx,lampX,179,64,24,0,[255,190,109],lampStrength*.28);
      deskCtx.restore();
      lamp(deskCtx,lampStrength,moonlight);
      return true;
    },
  };
}

export function paintDesk(ctx, desk, actorCanvas, actorCtx, shadow, state, lampStrength) {
  const {light}=state;
  const shadowCtx=shadow.getContext('2d');
  shadowCtx.clearRect(0,0,width,height);
  shadowCtx.drawImage(actorCanvas,0,0,width,height);
  shadowCtx.globalCompositeOperation='source-in';
  shadowCtx.fillStyle='#30273a';shadowCtx.fillRect(0,0,width,height);
  shadowCtx.globalCompositeOperation='source-over';
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(desk,0,0);
  ctx.save();
  ctx.beginPath();ctx.rect(0,164,width,height-164);ctx.clip();
  const shadowOriginY=176;
  ctx.globalAlpha=light.shadow*.56;
  ctx.transform(1,0,-light.shift,-light.fall,shadowOriginY*light.shift,shadowOriginY*(1+light.fall));
  ctx.drawImage(shadow,0,0);
  ctx.restore();
  actorCtx.save();actorCtx.globalCompositeOperation='source-atop';
  actorCtx.fillStyle=color(light.foliage,light.foliageAlpha);actorCtx.fillRect(0,0,width,height);
  const moonlight=state.moonlight*(1-lampStrength);
  if (moonlight>0) {
    actorCtx.fillStyle=moonShadow(actorCtx,moonlight);
    actorCtx.fillRect(0,0,width,height);
  }
  if (lampStrength>.05) {
    glow(actorCtx,lampX,lampLightY+54,101,119,0,[255,197,114],lampStrength*.43);
  }
  actorCtx.restore();
  ctx.drawImage(actorCanvas,0,0,width,height);
}
