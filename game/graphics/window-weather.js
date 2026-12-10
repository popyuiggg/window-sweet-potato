export const weatherProfiles = {
  clear:    { label:'晴朗', sky:['#65abc9','#c6e0dd'], tint:[143,179,192,0],        beam:1,   veil:0,   ray:[255,230,167], clouds:1, cloudAlpha:.38 },
  cloudy:   { label:'多云', sky:['#78a7bc','#ceddda'], tint:[144,161,171,.16],      beam:.78, veil:.06, ray:[222,226,211], clouds:5, cloudAlpha:.77 },
  overcast: { label:'阴天', sky:['#78838e','#acb6b8'], tint:[118,132,144,.32],      beam:.46, veil:.14, ray:[178,199,215], clouds:8, cloudAlpha:.75 },
  fog:      { label:'有雾', sky:['#a9b8bc','#d3d8d2'], tint:[162,179,179,.42],      beam:.29, veil:.12, ray:[202,223,224], clouds:0, cloudAlpha:0 },
  rain:     { label:'下雨', sky:['#495b6d','#8b9eaa'], tint:[70,99,123,.36],        beam:.34, veil:.21, ray:[145,183,216], clouds:8, cloudAlpha:.58 },
  snow:     { label:'飘雪', sky:['#9daebf','#d2dce5'], tint:[182,207,224,.23],      beam:.59, veil:.05, ray:[188,219,248], clouds:7, cloudAlpha:.66 },
  wind:     { label:'大风', sky:['#7398b0','#c0ced6'], tint:[131,153,172,.21],      beam:.66, veil:.09, ray:[196,217,230], clouds:6, cloudAlpha:.65 },
};

const rgba = (rgb,alpha=1) => `rgba(${rgb.map(Math.round).join(',')},${alpha})`;
const wrap = (value,period) => (value%period+period)%period;

export function readWeatherCondition(text,windPower) {
  const levels=String(windPower??'').match(/\d+/g)?.map(Number)??[];
  const windy=/大风|强风|疾风|劲风|烈风|暴风|阵风|飑/.test(text)
    || (!/^[<＜]|小于|低于/.test(String(windPower??'').trim()) && levels.some(level=>level>=5));
  if (/雪|冰粒|冻雨/.test(text)) return {weather:'snow',windy};
  if (/雨|冰雹/.test(text)) return {weather:'rain',windy};
  if (/雾|霾|沙|尘/.test(text)) return {weather:'fog',windy};
  if (/阴/.test(text)) return {weather:'overcast',windy};
  if (/云/.test(text)) return {weather:'cloudy',windy};
  if (/晴/.test(text)) return {weather:'clear',windy};
  return {weather:windy?'wind':null,windy};
}

export function weatherLighting(light,weather,moonlight) {
  const profile=weatherProfiles[weather];
  const exposure=1-moonlight*.86;
  const colorMix=weather==='clear'?0:exposure*.72;
  return {
    ...light,
    beam:light.beam*profile.beam,
    veil:light.veil+profile.veil*exposure,
    ray:light.ray.map((value,index)=>value+(profile.ray[index]-value)*colorMix),
    reach:light.reach*(.75+profile.beam*.25),
    shadow:light.shadow*(.26+profile.beam*.74),
    foliageAlpha:light.foliageAlpha+profile.veil*exposure*.28,
  };
}

export function paintSky(ctx,state,[x,y,w,h]) {
  const profile=weatherProfiles[state.weather];
  const gradient=ctx.createLinearGradient(0,y,0,y+h*.62);
  gradient.addColorStop(0,profile.sky[0]);
  gradient.addColorStop(1,profile.sky[1]);
  ctx.fillStyle=gradient;
  ctx.fillRect(x,y,w,h);
  ctx.fillStyle=rgba(state.light.tint,state.light.veil*.72+state.moonlight*.2);
  ctx.fillRect(x,y,w,h);
  if (state.weather==='clear' && state.moonlight>.35) {
    ctx.fillStyle=rgba([218,232,238],state.moonlight*.5);
    for (const [dx,dy] of [[.13,.17],[.29,.09],[.52,.22],[.73,.12],[.85,.28]]) {
      ctx.fillRect(Math.round(x+w*dx),Math.round(y+h*dy),1,1);
    }
  }
}

// The edges on distant clouds step in two-pixel increments, like the scenery.
function cloud(ctx,x,y,w,h,seed) {
  for (let row=0;row<h;row+=2) {
    const end=Math.sin((row+1)/(h+1)*Math.PI)**.65;
    const inset=(1-end)*w*.43;
    const wobble=Math.sin(row*.4+seed)*w*.047;
    ctx.fillRect(Math.round(x+inset+wobble),Math.round(y+row),Math.ceil(w-inset*2),2);
  }
}

export function paintClouds(ctx,state,[x,y,w,h],time) {
  const {weather,windy,moonlight}=state;
  const profile=weatherProfiles[weather];
  const thick=weather==='overcast' || weather==='rain' || weather==='snow';
  const tint=weather==='rain' ? [113,136,157] : thick ? [185,196,205] : [237,240,231];
  const rgb=tint.map((channel,index)=>channel+([68,85,111][index]-channel)*moonlight*.8);
  for (let index=0;index<profile.clouds;index++) {
    const span=w*(thick?.65+index%3*.18:windy?.43+index%3*.1:.24+index%3*.1);
    const px=x-span+wrap(w*(index*.48+.11)+time*(windy?.019+index%3*.009:.002+index%3*.0013),w+span);
    const py=y+h*(.075+(index%4)*(thick?.064:.053));
    const deep=h*(thick?.13+index%2*.03:windy?.047+index%2*.015:.073+index%2*.022);
    ctx.fillStyle=rgba(rgb,profile.cloudAlpha*(thick?.38:.58));
    cloud(ctx,px,py+deep*.23,span,deep,index);
    ctx.fillStyle=rgba(rgb,profile.cloudAlpha*(thick?.18:.48));
    cloud(ctx,px+span*.13,py,span*.77,deep*.85,index+2);
  }
}

export function paintMist(ctx,[x,y,w,h],time,moonlight) {
  const color=[204-71*moonlight,218-75*moonlight,218-51*moonlight];
  const base=ctx.createLinearGradient(0,y+h*.23,0,y+h);
  base.addColorStop(0,rgba(color,.06));
  base.addColorStop(.38,rgba(color,.64));
  base.addColorStop(1,rgba(color,.16));
  ctx.fillStyle=base;
  ctx.fillRect(x,y,w,h);
  for (let index=0;index<4;index++) {
    const span=w*(.74+index*.13);
    const px=x-span/2+wrap(w*index*.39+time*(.004+index*.0009),w+span)-span/4;
    const py=y+h*(.36+index*.12);
    ctx.save();
    ctx.translate(px,py);
    ctx.scale(1,.24);
    const band=ctx.createRadialGradient(0,0,0,0,0,span*.53);
    band.addColorStop(0,rgba(color,.34));
    band.addColorStop(1,rgba(color,0));
    ctx.fillStyle=band;
    ctx.fillRect(-span*.53,-span*.53,span*1.06,span*1.06);
    ctx.restore();
  }
}

export function paintPrecipitation(ctx,state,[x,y,w,h],time,seeds) {
  const snow=state.weather==='snow';
  const drift=state.windy?(snow?.049:.092):(snow?.018:.029);
  for (const [index,seed] of seeds.entries()) {
    if (snow && index%5===0) continue;
    const {x:dx,y:dy,depth}=seed;
    const speed=snow ? .009+depth*.019 : .07+depth*.073;
    const flutter=snow?Math.sin(time*.002+index)*3:0;
    const px=Math.round(x+wrap(dx*w+time*drift*(.48+depth*.52)+flutter,w));
    const py=Math.round(y+wrap(dy*h+time*speed,h));
    ctx.globalAlpha=(.32+depth*.58)*(1-state.moonlight*.28);
    if (snow) {
      ctx.fillStyle='#e7f0f4';
      ctx.fillRect(px,py,1+(depth>.72),1+(depth>.72));
      if (depth>.88) ctx.fillRect(px-1,py+1,4,1);
    } else {
      ctx.fillStyle=depth>.58?'#b5cbdc':'#88aabf';
      const length=depth>.6?3:2;
      ctx.fillRect(px,py,1,length);
      ctx.fillRect(px+1,py+length-1,1,length);
      if (state.windy) ctx.fillRect(px+2,py+length*2-2,1,length);
    }
  }
  ctx.globalAlpha=1;
}

export function paintGusts(ctx,state,[x,y,w,h],time,seeds) {
  const leaf=['#e8c893','#cad996','#edb65e','#d4e1e5'][state.season];
  for (let index=0;index<14;index++) {
    const seed=seeds[index];
    const travel=time*(.048+seed.depth*.059)+seed.x*(w+24);
    const px=Math.round(x-12+wrap(travel,w+24));
    const py=Math.round(y+h*(.22+seed.y*.7)+Math.sin(travel*.042+index)*4);
    const glint=.45+.34*Math.sin(travel*.035+index);
    ctx.globalAlpha=(index<8?.28+glint*.72:.21+glint*.32)*(1-state.moonlight*.44);
    ctx.fillStyle=index<8?leaf:'#e3ebdf';
    if (index<8) {
      ctx.fillRect(px,py,3,1);
      ctx.fillRect(px+1,py+(Math.sin(travel*.08)>0?1:-1),2,1);
    } else {
      ctx.fillRect(px,py,7+(index%3)*4,1);
      ctx.fillRect(px-3,py+1,6,1);
    }
  }
  ctx.globalAlpha=1;
}
