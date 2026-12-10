'use strict';

const { estimatedBirth, leafScale, leafMaturityDays, leafSenescenceDays, stressedLeafIds, leafYellowAge } = require('./leaf-development.cjs');
const { arrangeDesk, addDeskPot, deskLimit, deskFits, deskMove, sizes, shelf, basketX, foamX, vinePose, leafSlots, vineStemWidth, vineStemTone, cuttingLayout } = require('./scene-layout.cjs');
const { potSpecs:pots } = require('./pot-catalog.cjs');
const basketCapacity = 3;
const desktopCapacity = 1;
const nurseryDays = 7;
const nurseryEvaporationPerDay = 100 / 32;
const nurseryUptakePerSeed = .08;
const boxSproutDays = 3;
const boxSpoilDays = 8;
const largeDryingCropGrams = 168;
const daySeconds = 24 * 60 * 60;
const legacyDaySeconds = 60;
const cuttingLifetime = 3 * 60 * 60 * 1000;
const cuttingHours = cuttingLifetime/1000;
const pestChance = .006;
const goldChance = .001;
const goldWindowDays = 30;
const goldPity = 11;
const eventSeed = 0xc7b48729;
const limit = (value, min, max) => Math.max(min, Math.min(max, value));

function createGarden() {
  return {
    version: 1, revision: 0, resetGeneration:0, sequence: 1, day: 1, starter: 'parcel', clock: { running:false, elapsed:0, daySeconds, startOnPlanting:true }, lampLit:null,
    rng: 895131, eventRng:eventSeed, pots: [{ id: 'pot-1', kind: 'clay', plant: null }],
    desk: [{potId:'pot-1',x:180}], desktopPots: [],
    cuttings: [], nursery: [], nurseryWater: 100, deliveries: [], harvest: [], driedSweetPotatoes: 0, driedStockUnit:'strips',
    goldSweetPotatoes:0, goldHarvests:[],
    fallenLeaves: [], notes: [], log: [],
  };
}

function resetGarden(current) {
  const garden=createGarden();
  garden.revision=current.revision+1;
  garden.resetGeneration=(current.resetGeneration ?? 0)+1;
  return garden;
}

function id(garden, type) { return `${type}-${++garden.sequence}`; }
function roll(garden,key='rng') {
  let value = garden[key];
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  garden[key] = value >>> 0;
  return garden[key] / 0x100000000;
}

function startPlant(garden) {
  return {
    since: garden.day, water: 71, nutrients: 49, compaction: 6, stress: 0, crop: 0,
    sequence: 1,
    nodes: [{ id: 0, x: 0, y: 0, parent: null }, { id: 1, x: -2, y: -12, parent: 0, leaf: .58, direction: -2.8, bornDay: garden.day }],
    tips: [{ node: 1, heading: -1.43, main: true, steps: 0 }], regrowth: null,
  };
}

function extend(garden, plant, tip) {
  const from = plant.nodes.find(node => node.id === tip.node);
  let heading = tip.heading + (roll(garden) - .5) * .49;
  if (tip.main && tip.steps < 11) heading += .155;
  const length = 7 + roll(garden) * 5;
  const predictedX = from.x + Math.cos(heading) * length;
  if (predictedX < -91 || predictedX > 100) heading = Math.PI - heading;
  const predictedY = from.y + Math.sin(heading) * length;
  if (predictedY < -102 || predictedY > 2) heading = -heading;
  const side = tip.steps % 2 ? -1 : 1;
  const node = {
    id: ++plant.sequence, parent: from.id,
    x: Math.round(from.x + Math.cos(heading) * length),
    y: Math.round(from.y + Math.sin(heading) * length),
    leaf: .68 + roll(garden) * .30, direction: heading + side * 1.25, bornDay: garden.day,
  };
  plant.nodes.push(node);
  Object.assign(tip, { node: node.id, heading, steps: tip.steps + 1 });
}

function updateOldGrowth(plant) {
  if (!plant.buds) return;
  const waiting = plant.buds.find(bud => bud.main) || (plant.tips.length ? null : plant.buds[0]);
  plant.regrowth ??= waiting ? { anchor: waiting.node } : null;
  delete plant.buds;
}

function chooseNode(garden, candidates) {
  let result = roll(garden) * candidates.reduce((total, item) => total + item.weight, 0);
  for (const candidate of candidates) {
    result -= candidate.weight;
    if (result <= 0) return candidate;
  }
  return candidates.at(-1);
}

function growSideShoots(garden, plant) {
  const cut = plant.regrowth;
  const maxTips = 5;
  if (!cut && (plant.nodes.length < 5 || plant.tips.length >= maxTips)) return;
  const nodes = new Map(plant.nodes.map(node => [node.id, node]));
  const counts = new Map();
  for (const node of plant.nodes) counts.set(node.parent, (counts.get(node.parent) ?? 0) + 1);
  const active = new Set(plant.tips.map(tip => tip.node));
  const cutNode = cut && nodes.get(cut.anchor);
  const healthy = plant.nutrients > 16 && plant.water >= 18;
  const vigor = (healthy ? 1 : .59) * (1 - plant.stress / 65);
  let candidates = plant.nodes.filter(node => node.parent !== null && (counts.get(node.id) ?? 0) < 2).map(node => {
    const distance = cutNode ? Math.hypot(node.x - cutNode.x, node.y - cutNode.y) : 0;
    const nearCut = cutNode ? 1 + 2.2 / (1 + distance / 12) : 1;
    const activeWeight = active.has(node.id) ? .35 : 1;
    return { node, weight: (.35 + node.leaf) * nearCut * activeWeight };
  });
  if (!candidates.length && cut) candidates.push({ node: plant.nodes[0], weight: 1 });
  if (!candidates.length) return;
  const branchChance = Math.min(.48, candidates.reduce((total, item) => total + item.weight, 0) * .047 * vigor);
  if (!cut && roll(garden) >= branchChance) return;

  // A cut diverts the lost growing tip's energy into side shoots on surviving nodes.
  const count = cut ? Math.min(maxTips + 1 - plant.tips.length, 2) : 1;
  const side = roll(garden) < .5 ? -1 : 1;
  let opened = 0;
  for (let i = 0; i < count && candidates.length; i++) {
    const { node } = chooseNode(garden, candidates);
    const parent = nodes.get(node.parent);
    const heading = parent ? Math.atan2(node.y - parent.y, node.x - parent.x) : -Math.PI / 2;
    const turn = side * (i % 2 ? -1 : 1) * (1 + roll(garden) * .28);
    plant.tips.push({ node: node.id, heading: heading + turn, main: !plant.tips.some(tip => tip.main), steps: 0 });
    opened += 1;
    const children = (counts.get(node.id) ?? 0) + 1;
    counts.set(node.id, children);
    if (candidates.length > 1 || children >= 2) candidates = candidates.filter(item => item.node !== node);
  }
  if (opened > 0) plant.regrowth = null;
  return opened;
}

function pressureOn(pot) {
  const plant = pot.plant;
  const crowding = Math.max(0, plant.nodes.length - 1 - pots[pot.kind].capacity);
  const dry = plant.water < 23;
  const wet = plant.water > 92;
  const compacted = plant.compaction > 72;
  return {dry,wet,compacted,crowding,pests:Number.isInteger(plant.pestSince)};
}

function plantHealth(pot) {
  const { plant } = pot;
  if (!plant) return null;
  const pressure = pressureOn(pot);
  const causes = [];
  if (pressure.dry) causes.push('盆土缺水');
  if (pressure.wet) causes.push('盆土过湿');
  if (pressure.compacted) causes.push('表土板结');
  if (pressure.crowding > 0) causes.push('枝叶太密');
  if (pressure.pests) causes.push('藤叶有虫害');
  const advice = pressure.pests ? (plant.pesticideDay ? '已喷药，次日虫害会消失' : '用杀虫剂喷洒藤叶') : pressure.dry ? '点盆浇普通水' : pressure.wet ? '先等盆土稍干' : pressure.compacted ? '用筷子松土' : pressure.crowding > 0 ? '剪去一段太密的侧藤' : '维持水分和透气，继续观察';
  const stage = plant.stress >= 65 ? 'dead' : plant.stress >= 60 ? 'critical' : plant.stress >= 38 ? 'wilt' : plant.stress >= 15 ? 'yellow' : 'healthy';
  return { stage, causes, advice };
}

function settleAfterCare(pot, before) {
  const after = pressureOn(pot);
  const improved = Number(before.dry && !after.dry) + Number(before.wet && !after.wet)
    + Number(before.compacted && !after.compacted) + Number(before.crowding > 5 && after.crowding <= 5)
    + Number(before.pests && !after.pests);
  if (!improved) return false;
  pot.plant.stress = Math.max(0, pot.plant.stress - 7 * improved);
  if (pot.plant.stress < 60) delete pot.plant.criticalSince;
  return true;
}

function grow(garden, pot) {
  const plant = pot.plant;
  if (!plant || plant.stress >= 65) return;
  updateOldGrowth(plant);
  const count = plant.nodes.length - 1;
  const {dry,wet,compacted,crowding,pests} = pressureOn(pot);
  const root = dry ? (plant.water < 8 ? 10 : 6) : wet ? 6 : 0;
  const air = compacted ? (plant.compaction > 84 ? 4 : 2) : 0;
  const recovery = root || air || pests ? 3 : 8;
  const nextStress = limit(plant.stress+root+air+(pests?6:0)+Math.min(crowding*.62,12)-recovery,0,65);
  if (nextStress === 65 && plant.criticalSince === undefined) {
    plant.stress = 64;
    plant.criticalSince = garden.day;
  } else {
    plant.stress = nextStress;
    if (nextStress < 60) delete plant.criticalSince;
  }
  if (plant.stress === 65) plant.leafStopDay = garden.day;
  if (pot.kind === 'harvest' && garden.day - plant.since >= 4 && plant.stress < 32 && !dry && !wet) {
    const nourishment = plant.nutrients > 79 ? 8 : plant.nutrients > 22 ? 17 : 11;
    plant.crop = limit(plant.crop + nourishment, 0, 100);
  }
  plant.compaction = limit(plant.compaction + (plant.water > 75 ? 7 : 3), 0, 100);
  plant.nutrients = Math.max(0, plant.nutrients - 3);
  if (plant.stress >= 38) return;
  if (!plant.tips.length) plant.regrowth ??= { anchor: 0 };
  const sideShoots = growSideShoots(garden, plant);
  for (const tip of plant.tips) {
    if (plant.nodes.length >= 92) break;
    if (tip.steps === 0 || tip.main || (garden.day + tip.node) % 3 !== 0) extend(garden, plant, tip);
  }
  return sideShoots;
}

function descendants(plant, start) {
  const detached = new Set([start]);
  for (const node of plant.nodes) if (detached.has(node.parent)) detached.add(node.id);
  return detached;
}

function cuttingShape(pot,detached,base) {
  const {plant}=pot;
  const pose=vinePose(pot);
  const dry=stressedLeafIds(plant);
  return [{id:0,parent:null,x:0,y:0},...plant.nodes.filter(node=>detached.has(node.id)).map(node=>{
    const joint=pose.get(node.id);
    const cutStemTone=vineStemTone(joint,plant.stress);
    return {...node,parent:detached.has(node.parent)?node.parent:0,x:node.x-base.x,y:node.y-base.y,
      stemWidth:vineStemWidth(node,joint),cutStemTone,cutDry:dry.has(node.id),cutBack:joint.order%3===1};
  })];
}

function cuttingTips(shape) {
  const byId = new Map(shape.map(node => [node.id,node]));
  const parents = new Set(shape.map(node => node.parent));
  const tips = shape.filter(node => node.parent !== null && !parents.has(node.id));
  tips.sort((a,b) => Math.hypot(b.x,b.y) - Math.hypot(a.x,a.y));
  return tips.slice(0,5).map((node,index) => {
    const parent = byId.get(node.parent);
    return { node:node.id, heading:Math.atan2(node.y-parent.y,node.x-parent.x), main:index === 0, steps:0 };
  });
}

function uprightSeed(seed) {
  const main=seed.tips.find(tip=>tip.main) ?? seed.tips[0];
  const tip=seed.shape.find(node=>node.id===main?.node);
  const anchor=tip && Math.hypot(tip.x,tip.y)>0 ? tip : seed.shape[1];
  const turn=-Math.PI/2-Math.atan2(anchor.y,anchor.x);
  const cs=Math.cos(turn),sn=Math.sin(turn);
  const nodes=seed.shape.map(node=>({
    ...node,x:node.x*cs-node.y*sn,y:node.x*sn+node.y*cs,
    ...(Number.isFinite(node.direction)?{direction:node.direction+turn}:{}),
  }));
  const tips=seed.tips.map(item=>({...item,heading:item.heading+turn}));
  return {nodes,tips};
}

function retainShootTip(seed) {
  if (seed.shape.length <= 4) return;
  const byId = new Map(seed.shape.map(node => [node.id, node]));
  const tip = seed.tips.find(item => item.main) ?? cuttingTips(seed.shape)[0];
  const top = [];
  let part = byId.get(tip?.node);
  while (part && part.parent !== null && top.length < 3) {
    top.unshift(part);
    part = byId.get(part.parent);
  }
  seed.shape = [{ id: 0, parent: null, x: 0, y: 0 }, ...top.map((node, index) => ({
    ...node, parent: index ? node.parent : 0, x: node.x - part.x, y: node.y - part.y,
  }))];
  seed.tips = cuttingTips(seed.shape);
}

function addNurseryGrowth(seed, day) {
  // Early saves recorded a node count without retaining the cut branch's geometry.
  if (!seed.shape?.some(node=>node.parent !== null)) {
    const count = Math.max(1,seed.nodes ?? 2);
    seed.shape = [{ id:0,parent:null,x:0,y:0 }, ...Array.from({length:count},(_,i)=>({
      id:i+1,parent:i,x:(i+1)*2,y:-(i+1)*8,leaf:.75,direction:i%2 ? -.3 : -2.7,
    }))];
  }
  seed.cutDay ??= day;
  seed.since ??= day;
  seed.stress ??= 0;
  seed.rootDays ??= seed.roots >= 100 ? 1 : 0;
  seed.sequence ??= Math.max(...seed.shape.map(node=>node.id));
  seed.tips ??= cuttingTips(seed.shape);
  retainShootTip(seed);
  seed.nodes = seed.shape.length - 1;
}

function normalizeBox(garden) {
  for (const old of garden.sprouting ?? []) {
    if (!garden.harvest.some(crop => crop.id === old.id)) {
      const { ready, ...crop } = old;
      garden.harvest.push({ ...crop, storedDay: garden.day, sproutDay: ready, spoilDay: garden.day + boxSpoilDays });
    }
  }
  delete garden.sprouting;
  for (const crop of garden.harvest) {
    crop.storedDay ??= garden.day;
    crop.sproutDay ??= crop.storedDay + boxSproutDays;
    crop.spoilDay ??= crop.storedDay + boxSpoilDays;
  }
}

function spoilBox(garden) {
  if (!garden.harvest.some(crop => crop.spoiled || crop.spoilDay <= garden.day)) return 0;
  let spoiled = 0;
  for (const crop of garden.harvest) {
    if (crop.spoiled) continue;
    crop.spoiled = true;
    spoiled++;
  }
  return spoiled;
}

function awardGold(garden,count) {
  garden.goldHarvests=garden.goldHarvests.filter(entry=>garden.day-entry.day<goldWindowDays);
  let total=garden.goldHarvests.reduce((sum,entry)=>sum+entry.count,0);
  let won=false;
  for (let index=0;index<count;index++) {
    const entry=garden.goldHarvests.at(-1);
    if (entry?.day===garden.day) entry.count++;
    else garden.goldHarvests.push({day:garden.day,count:1});
    total++;
    if (won || total<goldPity && roll(garden,'eventRng')>=goldChance) continue;
    garden.goldSweetPotatoes++;
    garden.goldHarvests=[];
    total=0;
    won=true;
  }
  return won;
}

function displayedPots(garden) {
  return garden.desk.map(({potId,x})=>({...garden.pots.find(pot=>pot.id===potId),deskX:x}));
}

function chooseLegacyDesk(collection) {
  const large=collection.find(pot=>pot.kind==='harvest');
  const row=large ? [...collection.filter(pot=>pot!==large).slice(0,2),large] : collection.slice(0,4);
  return arrangeDesk(row);
}

function settleLeaf(garden,pot,node,position,row) {
  const leafId=id(garden,'fallen-leaf');
  const sample=salt=>{
    const wave=Math.sin(garden.sequence*18.317+salt*11.593)*9261.741;
    return wave-Math.floor(wave);
  };
  const {fromX,fromY,angle:fromAngle,lane}=position;
  const distance=limit(172-fromY,4,159);
  const drift=(sample(1)-sample(2))*(14+distance*.74);
  const x=limit(Math.round(fromX+drift),7,375);
  const depth=limit(Math.round(183+(lane-177)*.32+(sample(3)-.48)*25),172,203);
  let y=depth;
  if (depth<=190) {
    const surfaces=[
      {x:basketX,half:15,y:139},
      {x:foamX,half:29,y:153},
      ...row.map(item=>({x:item.deskX,half:sizes[item.kind][0]/2-1,y:shelf-sizes[item.kind][1]+3})),
    ];
    if (garden.starter!=='used' || garden.deliveries.some(parcel=>!parcel.opened && parcel.eta<=garden.day)) {
      surfaces.push({x:foamX-1,half:20,y:116});
    }
    for (const surface of surfaces) {
      if (Math.abs(surface.x-x)<=surface.half && surface.y>=fromY) y=Math.min(y,surface.y);
    }
  }
  for (const leaf of garden.fallenLeaves) {
    const dx=Math.abs(leaf.x-x);
    if (dx>13 || Math.abs((leaf.depth ?? leaf.y)-depth)>8 || leaf.y<fromY) continue;
    y=Math.min(y,Math.max(fromY,Math.round(leaf.y-2+dx*.24)));
  }
  const angle=(sample(4)-.5)*2.65;
  garden.fallenLeaves.push({id:leafId,potId:pot.id,nodeId:node.id,size:leafScale(node,Math.min(garden.day,pot.plant.leafStopDay ?? garden.day)),
    x,y,depth,angle,fromX,fromY,fromAngle,flutter:(sample(5)-.5)*16,pestDamage:node.pestDamage,
    yellowAge:leafYellowAge(node,garden.day)});
}

function spreadPestDamage(plant,day) {
  const leaves=plant.nodes.filter(node=>node.leaf);
  for (const node of leaves) {
    if (!node.pestDamage || node.pestDropDay) continue;
    node.pestDamage++;
    if (node.pestDamage>=3) node.pestDropDay=day+1;
  }
  const targets=leaves.filter(node=>!node.pestDamage && !Number.isFinite(node.yellowSince) && node.bornDay<day);
  targets.sort((a,b)=>Math.min(leafMaturityDays,day-b.bornDay)-Math.min(leafMaturityDays,day-a.bornDay));
  for (const node of targets.slice(0,2)) node.pestDamage=1;
}

function shedLeaves(garden, pot, placedPot, row) {
  if (!pot.plant) return 0;
  let origins;
  const depth = new Map();
  let dropped = 0;
  for (const node of pot.plant.nodes) {
    const layer = node.parent === null ? 0 : (depth.get(node.parent) ?? 0) + 1;
    depth.set(node.id, layer);
    if (!node.leaf) continue;
    if (!(node.pestDropDay<=garden.day)) {
      if (!Number.isFinite(node.yellowSince)) {
        const basal=layer<=3 && node.leaf>=.72;
        const yellowAge=basal?28+node.id%7:40+node.id%12;
        if (garden.day-node.bornDay<yellowAge) continue;
        node.yellowSince=garden.day;
      }
      if (garden.day-node.yellowSince<leafSenescenceDays) continue;
    }
    if (placedPot) {
      if (!origins) {
        const pose=vinePose(placedPot);
        origins=new Map(leafSlots(placedPot,pose).map(slot=>{
          const joint=pose.get(slot.node.id);
          return [slot.node.id,{fromX:joint.x+Math.cos(slot.angle)*slot.length,
            fromY:joint.y+Math.sin(slot.angle)*slot.length,angle:slot.angle,lane:joint.lane}];
        }));
      }
      settleLeaf(garden,pot,node,origins.get(node.id),row);
      dropped++;
    }
    node.leaf = 0;
  }
  return dropped;
}

function normalizeSavedGarden(garden) {
  garden.resetGeneration ??= 0;
  garden.clock ??= { running:false, elapsed:0, daySeconds };
  if (garden.clock.daySeconds!==daySeconds) {
    const duration=garden.clock.daySeconds;
    const previousDaySeconds=Number.isFinite(duration) && duration>0?duration:legacyDaySeconds;
    const elapsed=Number.isFinite(garden.clock.elapsed)?garden.clock.elapsed:0;
    const progress=limit(elapsed/previousDaySeconds,0,1);
    garden.clock.elapsed=progress*daySeconds;
    garden.clock.daySeconds=daySeconds;
  }
  garden.lampLit ??= null;
  garden.driedSweetPotatoes ??= 0;
  if (garden.driedStockUnit!=='strips') {
    garden.driedSweetPotatoes*=3;
    garden.driedStockUnit='strips';
    for (const entry of garden.log ?? []) if (typeof entry.message==='string') entry.message=entry.message.replaceAll('红薯干','地瓜干');
  }
  garden.goldSweetPotatoes ??= 0;
  garden.goldHarvests ??= [];
  garden.eventRng ??= eventSeed;
  garden.desk ??= chooseLegacyDesk(garden.pots);
  garden.desktopPots = Array.isArray(garden.desktopPots)
    ? [...new Set(garden.desktopPots)].filter(id=>garden.pots.some(pot=>pot.id===id)).slice(0,desktopCapacity)
    : [];
  const row=displayedPots(garden);
  if (!deskFits(row)) garden.desk=arrangeDesk(row);
  if (garden.nurseryWater === undefined) {
    const previous = garden.nursery.map(seed=>seed.water).filter(Number.isFinite);
    garden.nurseryWater = previous.length ? limit(Math.max(...previous),0,100) : 100;
  }
  for (const seed of garden.nursery) {
    addNurseryGrowth(seed,garden.day);
    delete seed.water;
  }
  for (const cutting of garden.cuttings) cutting.cutDay ??= garden.day;
  garden.fallenLeaves ??= [];
  normalizeBox(garden);
  spoilBox(garden);
  for (const {plant} of garden.pots) {
    if (!plant) continue;
    for (const part of plant.nodes) if (part.leaf) part.bornDay ??= estimatedBirth(part,plant,plant.leafStopDay ?? garden.day);
  }
}

function growNursery(garden) {
  const water = garden.nurseryWater;
  let losses = 0;
  const before = garden.nursery.length;
  garden.nursery = garden.nursery.filter(seed => garden.day - seed.since < nurseryDays);
  const expired = before - garden.nursery.length;
  for (const seed of garden.nursery) {
    if (seed.stress >= 65) continue;
    if (water < 22) {
      seed.stress = Math.min(65,seed.stress + (water === 0 ? 22 : 12));
      if (seed.stress === 65) { seed.leafStopDay = garden.day; losses++; }
      continue;
    }
    seed.stress = Math.max(0,seed.stress - 12);
    if (seed.stress >= 38) continue;
    seed.rootDays++;
  }
  return {losses,expired};
}

function consumeDuringDay(garden, fraction) {
  for (const {plant} of garden.pots) if (plant && plant.stress < 65) {
    const use = 4 + Math.floor((plant.nodes.length - 1) / 5);
    plant.water = Math.max(0,plant.water-use*fraction);
  }
  const live = garden.nursery.filter(seed=>seed.stress<65);
  const use = nurseryEvaporationPerDay + live.length * nurseryUptakePerSeed;
  const wetted = Math.min(fraction,Math.max(0,(garden.nurseryWater-22)/use));
  for (const seed of live) if (seed.stress<38) {
    const roots = seed.roots + wetted * 100;
    seed.roots = roots >= 100-1e-6 ? 100 : roots;
  }
  garden.nurseryWater = Math.max(0,garden.nurseryWater-use*fraction);
}

function finishDay(garden) {
  garden.day += 1;
  let branches = 0;
  let fallen = 0;
  let infestations=0;
  let treated=0;
  let emergency = null;
  const row=displayedPots(garden);
  for (const pot of garden.pots) {
    const plant=pot.plant;
    const wasAlive = plant && plant.stress < 65;
    const cleared = plant?.pesticideDay<=garden.day;
    if (cleared) {
      const before=pressureOn(pot);
      delete plant.pesticideDay;
      delete plant.pestSince;
      settleAfterCare(pot,before);
      treated++;
    }
    branches += grow(garden,pot) || 0;
    if (!cleared && plant && plant.stress<60 && !Number.isInteger(plant.pestSince) &&
        plant.nodes.some(node=>node.leaf) && roll(garden,'eventRng')<pestChance) {
      plant.pestSince=garden.day;
      infestations++;
    }
    if (plant && plant.stress<65 && Number.isInteger(plant.pestSince)) spreadPestDamage(plant,garden.day);
    fallen += shedLeaves(garden,pot,row.find(item=>item.id===pot.id),row);
    if (wasAlive && !emergency && pot.plant.stress >= 60) {
      const health = plantHealth(pot);
      emergency = health.stage === 'dead' ? '有一盆番薯严重失水或持续受压，已经枯萎。'
        : `有一盆番薯濒危。${health.causes.join('、') || '仍在恢复'}，${health.advice}。`;
    }
  }
  const {losses,expired} = growNursery(garden);
  const spoiled = spoilBox(garden);
  const sprouted = garden.harvest.filter(crop=>!crop.spoiled && crop.sproutDay===garden.day).length;
  const arrivals = garden.deliveries.filter(parcel=>parcel.eta===garden.day && !parcel.opened).length;
  const updates = [emergency,expired && `${expired} 株藤苗在篮里满七天，已丢弃。`,
    losses && `${losses} 株水培苗持续缺水枯萎。`,spoiled && '有红薯放得太久，泡沫箱里的红薯全坏了。',
    infestations && `有 ${infestations} 盆藤叶出现虫害，可以用杀虫剂。`,
    treated && `${treated} 盆藤叶上的虫害已消失，受损的叶子会提前脱落。`,
    sprouted && `泡沫箱里有 ${sprouted} 颗红薯发芽了。`,fallen && `有 ${fallen} 片枯叶落在桌上。`,
    arrivals && `窗边到了 ${arrivals} 个包裹。`,garden.nurseryWater < 22 && garden.nursery.some(seed=>seed.stress<65) && '水培篮的水快见底了。'];
  const notice = updates.filter(Boolean).join('');
  if (notice) return `第 ${garden.day} 天。${notice}`;
  if (branches) return `第 ${garden.day} 天，藤节长出了 ${branches} 条侧枝。`;
  return `到了第 ${garden.day} 天。`;
}

function passTime(garden, seconds) {
  const untilBoundary = daySeconds-garden.clock.elapsed;
  const step = Math.min(untilBoundary,seconds);
  consumeDuringDay(garden,step/daySeconds);
  if (step < untilBoundary-1e-6) {
    garden.clock.elapsed += step;
    return null;
  }
  garden.clock.elapsed = 0;
  const message = finishDay(garden);
  const remainder = Math.max(0,seconds-step);
  if (remainder>1e-6) {
    consumeDuringDay(garden,remainder/daySeconds);
    garden.clock.elapsed = remainder;
  }
  return message;
}

function nurseryFree(garden) { return basketCapacity - garden.nursery.length - garden.cuttings.length; }

function describeCuts(garden, plant) {
  if (!plant || plant.stress >= 65) return [];
  return plant.nodes.filter(node => node.id !== 0).map(node => {
    const detached = descendants(plant, node.id);
    const count = detached.size;
    const fits = count >= 2 && nurseryFree(garden) > 0;
    return { nodeId: node.id, count, fits, label: count < 2 ? '摘心' : fits ? `可育苗 · ${count} 节` : '育苗篮已满 · 丢弃' };
  });
}

function canRecover(garden) {
  return garden.starter === 'used' && !garden.pots.some(pot => pot.plant && pot.plant.stress < 65)
    && garden.cuttings.length === 0 && !garden.nursery.some(seed=>seed.stress < 65) && !garden.harvest.some(crop=>!crop.spoiled);
}

function readGarden(garden) {
  const snapshot = structuredClone(garden);
  normalizeSavedGarden(snapshot);
  const shown=new Map(snapshot.desk.map(item=>[item.potId,item.x]));
  for (const pot of snapshot.pots) {
    pot.name = pots[pot.kind].name;
    pot.cuts = describeCuts(garden, pot.plant);
    pot.health = plantHealth(pot);
    pot.deskX = shown.get(pot.id) ?? null;
  }
  snapshot.capacity = basketCapacity;
  snapshot.deskCapacity = deskLimit(displayedPots(snapshot));
  snapshot.desktopCapacity = desktopCapacity;
  snapshot.catalog = Object.entries(pots).map(([kind,{name,small}])=>({kind,name,small}));
  snapshot.canRecover = canRecover(snapshot);
  snapshot.vineRules = 3;
  snapshot.careRules = 2;
  snapshot.nurseryRules = 2;
  for (const seed of snapshot.nursery) seed.daysLeft = Math.max(0,seed.since+nurseryDays-snapshot.day);
  for (const crop of snapshot.harvest) crop.sprouted = !crop.spoiled && crop.sproutDay<=snapshot.day;
  snapshot.sprouting = [];
  delete snapshot.rng;
  delete snapshot.eventRng;
  delete snapshot.goldHarvests;
  delete snapshot.savedAt;
  return snapshot;
}

function requireThat(condition, message) { if (!condition) throw new Error(message); }

function apply(garden, input, actor, now) {
  const action = input.action;
  const target = () => {
    const pot = garden.pots.find(item => item.id === input.potId);
    requireThat(pot, '先选一个花盆。');
    return pot;
  };
  const living = () => {
    const pot = target();
    requireThat(pot.plant && pot.plant.stress < 65, '这个盆里没有可照料的番薯藤。');
    return pot.plant;
  };
  const seedling = () => {
    const seed = garden.nursery.find(item => item.id === input.seedlingId);
    requireThat(seed, '这个苗位是空的。');
    return seed;
  };
  switch (action) {
    case 'open_starter':
      requireThat(garden.starter === 'parcel', '开场包裹已经拆开。');
      garden.starter = 'held';
      return '获得了一颗发芽的番薯。';
    case 'plant_starter': {
      const pot = target();
      requireThat(garden.starter === 'held' && !pot.plant, '准备一颗发芽番薯和一个空盆。');
      garden.starter = 'used';
      pot.plant = startPlant(garden);
      if (garden.clock.startOnPlanting && input.running === true) garden.clock.running = true;
      delete garden.clock.startOnPlanting;
      return `把开场的番薯种进了${pots[pot.kind].name}。`;
    }
    case 'water': {
      if (input.potId === 'basket') {
        if (garden.nurseryWater < 22) for (const seed of garden.nursery) {
          if (seed.stress < 65) seed.stress = Math.max(0,seed.stress - 12);
        }
        garden.nurseryWater = 100;
        return '给水培篮添了普通水。';
      }
      const plant = living();
      const pot = target(), before = pressureOn(pot);
      plant.water = limit(plant.water + 32, 0, 99);
      if (settleAfterCare(pot,before)) return '浇了普通水，缓解了盆土缺水。';
      return plant.water > 92 ? '浇了普通水，土已经很湿，先等它稍干。' : '浇了普通水。';
    }
    case 'fertilize': {
      const plant = living();
      const pot = target(), before = pressureOn(pot);
      plant.water = limit(plant.water + 21, 0, 99);
      plant.nutrients = limit(plant.nutrients + 24, 0, 100);
      settleAfterCare(pot,before);
      return plant.nutrients > 79 ? '浇了肥料水。养分有些高，结薯会变慢。' : '浇了肥料水，盆土的水分和养分都增加了。';
    }
    case 'loosen': {
      const plant = living();
      const pot = target(), before = pressureOn(pot);
      plant.compaction = Math.max(0, plant.compaction - 30);
      return settleAfterCare(pot,before) ? '用筷子松开了表土，根区透气多了。' : '用筷子松开了表土。';
    }
    case 'remove_pests':
    case 'spray_pesticide': {
      const plant=living();
      requireThat(Number.isInteger(plant.pestSince),'这盆藤叶没有虫害。');
      requireThat(!plant.pesticideDay,'已经喷过药，等到次日生效。');
      plant.pesticideDay=garden.day+1;
      if (!plant.nodes.some(node=>node.leaf && node.pestDamage)) spreadPestDamage(plant,garden.day);
      for (const node of plant.nodes) if (node.leaf && node.pestDamage) {
        node.pestDropDay=Math.min(node.pestDropDay ?? Infinity,garden.day+2);
      }
      return '已喷杀虫剂，虫害会在次日消失。';
    }
    case 'cut': {
      const plant = living();
      const pot = target(), before = pressureOn(pot);
      updateOldGrowth(plant);
      const node = plant.nodes.find(item => item.id === input.nodeId && item.parent !== null);
      requireThat(node, '这段藤已经变了，重新选一个剪口。');
      const detached = descendants(plant, node.id);
      const tipLost = plant.tips.some(tip => detached.has(tip.node));
      const base = plant.nodes.find(item => item.id === node.parent);
      const deskX=garden.desk.find(item=>item.potId===pot.id)?.x;
      const shape = detached.size >= 2 && nurseryFree(garden) > 0 ? cuttingShape({...pot,deskX},detached,base) : null;
      plant.nodes = plant.nodes.filter(item => !detached.has(item.id));
      plant.tips = plant.tips.filter(tip => !detached.has(tip.node));
      settleAfterCare(pot,before);
      if (tipLost || !plant.tips.length) plant.regrowth = { anchor: node.parent };
      if (detached.size < 2) return '摘下了嫩尖，保留下来的藤节会发出侧枝。';
      if (!shape) return '育苗篮的三个苗位都已占用，剪下的藤段已丢弃。';
      garden.cuttings.push({id:id(garden,'cutting'),nodes:detached.size,shape,cutDay:garden.day,cutLeafDay:garden.day+garden.clock.elapsed/daySeconds,
        expiresAt:now+cuttingLifetime,expiresInGarden:cuttingClock(garden)+cuttingHours});
      return `剪下一段 ${detached.size} 节的藤，可以捡进水培篮。`;
    }
    case 'put_in_basket': {
      const cutting = garden.cuttings.find(item => item.id === input.cuttingId);
      requireThat(cutting && garden.nursery.length < basketCapacity, '需要一段剪下的藤和一个空苗位。');
      garden.cuttings = garden.cuttings.filter(item => item !== cutting);
      const seed = { ...cutting, roots:0, orderId:null, since:garden.day };
      delete seed.expiresAt;
      delete seed.expiresInGarden;
      addNurseryGrowth(seed,garden.day);
      const elapsed=garden.day+garden.clock.elapsed/daySeconds-(cutting.cutLeafDay ?? cutting.cutDay);
      for (const node of seed.shape) {
        if (Number.isFinite(node.bornDay)) node.bornDay+=elapsed;
        if (Number.isFinite(node.yellowSince)) node.yellowSince+=elapsed;
        if (Number.isFinite(node.pestDropDay)) node.pestDropDay+=elapsed;
      }
      garden.nursery.push(seed);
      return '把藤段放进了水培篮。';
    }
    case 'discard_seedling': {
      const seed = seedling();
      requireThat(seed.stress >= 65,'只能移除已经枯萎的苗。');
      garden.nursery = garden.nursery.filter(item=>item!==seed);
      return '移除了枯苗，水培篮腾出一个苗位。';
    }
    case 'order_pot': {
      const seed = seedling();
      requireThat(seed.stress < 65 && seed.roots >= 100 && !seed.orderId, '每支存活的生根苗可以订一只盆。');
      requireThat(Object.hasOwn(pots, input.kind), '选择图鉴里的花盆。');
      seed.orderId = id(garden, 'parcel');
      garden.deliveries.push({ id: seed.orderId, kind: input.kind, eta: garden.day + 1, opened: false });
      return `订了${pots[input.kind].name}，第 ${garden.day + 1} 天到货。`;
    }
    case 'open_parcel': {
      const parcel = garden.deliveries.find(item => item.id === input.parcelId);
      requireThat(parcel && parcel.eta <= garden.day && !parcel.opened, '包裹还没到，或已经拆开了。');
      parcel.opened = true;
      const pot={id:id(garden,'pot'),kind:parcel.kind,plant:null};
      const row=displayedPots(garden);
      garden.pots.push(pot);
      const fits=row.length+1<=deskLimit([...row,pot]);
      if (fits) garden.desk=addDeskPot(row,pot);
      return `拆开包裹，得到一只${pots[parcel.kind].name}。${fits?'':'桌面已满，花盆放在未摆放区。'}`;
    }
    case 'place_pot': {
      const pot=target();
      const row=displayedPots(garden);
      requireThat(!row.some(item=>item.id===pot.id),'这只花盆已经摆在桌上了。');
      const replacements=input.replacePotIds ?? [];
      requireThat(Array.isArray(replacements) && replacements.length<=2 && new Set(replacements).size===replacements.length,
        '请选择不同的花盆换下。');
      requireThat(replacements.every(id=>row.some(item=>item.id===id)),'要换下的花盆已不在桌上。');
      const index=row.findIndex(item=>replacements.includes(item.id));
      const updated=row.filter(item=>!replacements.includes(item.id));
      updated.splice(index<0?updated.length:index,0,pot);
      requireThat(updated.length<=deskLimit(updated),'桌面已满。摆大陶盆时最多三盆，其余情况最多四盆。');
      garden.desk=replacements.length ? arrangeDesk(updated) : addDeskPot(row,pot);
      return replacements.length ? `已把${pots[pot.kind].name}换上桌。` : `把${pots[pot.kind].name}摆上了桌。`;
    }
    case 'store_pot': {
      const pot=target();
      requireThat(!pot.plant,'只有空盆可以收起。');
      requireThat(garden.desk.some(item=>item.potId===pot.id),'这只空盆已经收起来了。');
      garden.desk=garden.desk.filter(item=>item.potId!==pot.id);
      return `收起了${pots[pot.kind].name}，可以随时摆回来。`;
    }
    case 'move_pot': {
      const pot=target();
      const row=displayedPots(garden);
      requireThat(row.some(item=>item.id===pot.id),'花盆摆上桌后才能移动。');
      requireThat(Number.isFinite(input.x),'请选择桌上的落点。');
      garden.desk=deskMove(row,pot,input.x);
      return `调整了${pots[pot.kind].name}的桌面位置。`;
    }
    case 'transplant': {
      const seed = seedling();
      const pot = target();
      requireThat(seed.stress < 65 && seed.roots >= 100 && !pot.plant, '需要一株存活的生根苗和一个空盆。');
      pot.plant = {...startPlant(garden),...uprightSeed(seed),sequence:seed.sequence,stress:Math.max(0,seed.stress-10)};
      garden.nursery = garden.nursery.filter(item => item !== seed);
      return `移栽到了${pots[pot.kind].name}，水培篮腾出一个苗位。`;
    }
    case 'shovel': {
      const pot = target();
      requireThat(pot.plant, '这个盆已经空了。');
      const mature = pot.kind === 'harvest' && pot.plant.crop >= 100;
      pot.plant = null;
      if (!mature) return '清出了植株，花盆可以重新种。';
      const count = 2 + Math.floor(roll(garden) * 2);
      for (let i = 0; i < count; i++) garden.harvest.push({ id: id(garden, 'sweet-potato'), grams: 86 + Math.floor(roll(garden) * 165),
        storedDay: garden.day, sproutDay: garden.day+boxSproutDays, spoilDay: garden.day+boxSpoilDays });
      const gold=awardGold(garden,count);
      const harvestMessage=spoilBox(garden) ? `收获 ${count} 颗红薯，但泡沫箱里还有过期的薯，整箱都坏了。`
        : `收获 ${count} 颗红薯，已经放进泡沫箱。`;
      return harvestMessage+(gold?'还挖到了一颗金番薯。':'');
    }
    case 'take_harvest': {
      const crop = garden.harvest.find(item => item.id === input.harvestId);
      requireThat(crop, '这颗红薯已经用了。');
      garden.harvest = garden.harvest.filter(item => item !== crop);
      if (crop.spoiled) return '取走了一颗坏薯。';
      const strips=crop.grams>=largeDryingCropGrams?4:3;
      garden.driedSweetPotatoes+=strips;
      return `从泡沫箱取走了一颗红薯，做成了 ${strips} 条地瓜干，挂进了网兜。`;
    }
    case 'plant_harvest': {
      const crop = garden.harvest.find(item => item.id === input.harvestId);
      const pot = target();
      requireThat(crop && !crop.spoiled && crop.sproutDay <= garden.day && !pot.plant, '需要一颗已发芽的好红薯和一个空盆。');
      garden.harvest = garden.harvest.filter(item => item !== crop);
      pot.plant = startPlant(garden);
      return '把自己收获的发芽红薯种回盆里了。';
    }
    case 'sweep_leaves': {
      const picked = garden.fallenLeaves.filter(leaf => input.leafId === undefined || leaf.id===input.leafId);
      requireThat(picked.length > 0,'桌面上没有这片枯叶。');
      garden.fallenLeaves = garden.fallenLeaves.filter(leaf => !picked.includes(leaf));
      return `扫掉了桌上的 ${picked.length} 片枯叶。`;
    }
    case 'recover': {
      requireThat(canRecover(garden), '种植角还有苗或红薯可以继续种。');
      const row=displayedPots(garden);
      let empty=row.find(pot=>!pot.plant) ?? garden.pots.find(pot=>!pot.plant);
      if (!empty) {
        empty={id:id(garden,'pot'),kind:'clay',plant:null};
        garden.pots.push(empty);
      }
      if (!row.some(pot=>pot.id===empty.id) && row.length+1<=deskLimit([...row,empty])) garden.desk=addDeskPot(row,empty);
      garden.starter = 'parcel';
      return '窗边收到一个新的新手包裹。';
    }
    case 'next_day': {
      const message=passTime(garden,daySeconds-garden.clock.elapsed);
      return message+cuttingNotice(settleCuttings(garden,now));
    }
    case 'set_clock':
      requireThat(typeof input.running === 'boolean','请选择开启或暂停自然时间。');
      garden.clock.running = input.running;
      delete garden.clock.startOnPlanting;
      return input.running ? '自然时间已开启。现实 24 小时经过一个游戏日。' : '自然时间已暂停。';
    case 'set_lamp':
      requireThat(typeof input.lit==='boolean','请选择开灯或关灯。');
      garden.lampLit=input.lit;
      return input.lit?'打开了吊灯。':'关上了吊灯。';
    case 'set_desktop_pot': {
      const pot=target();
      requireThat(typeof input.pinned==='boolean','请选择添加或移除桌面摆件。');
      if (!input.pinned) garden.desktopPots=garden.desktopPots.filter(id=>id!==pot.id);
      else garden.desktopPots=[pot.id];
      return input.pinned?`把${pots[pot.kind].name}选作桌面摆件。`:`从桌面摆件移除了${pots[pot.kind].name}。`;
    }
    case 'post_note': {
      const message = typeof input.text === 'string' ? input.text.trim() : '';
      requireThat(message.length > 0 && message.length <= 500, '留言需要 1 到 500 个字。');
      requireThat(!input.potId || garden.pots.some(pot => pot.id === input.potId), '找不到留言关联的花盆。');
      garden.notes.push({ id: id(garden, 'note'), text: message, potId: input.potId || null, day: garden.day, actor });
      return '留言已保存。';
    }
    case 'delete_note': {
      const index=garden.notes.findIndex(note=>note.id===input.noteId);
      requireThat(typeof input.noteId==='string' && index>=0,'找不到这张便条，可能已经删除了。');
      garden.notes.splice(index,1);
      return '已删除这张便条。';
    }
    default: throw new Error('没有这个照料动作。');
  }
}

function recordAction(garden,actor,message) {
  garden.revision += 1;
  garden.log.push({ id:garden.revision,actor,day:garden.day,message });
  if (garden.log.length>100) garden.log.shift();
}

function cuttingClock(garden) {
  const pace=garden.clock?.daySeconds || daySeconds;
  return garden.day*daySeconds+limit((garden.clock?.elapsed ?? 0)/pace,0,1)*daySeconds;
}

function cuttingNotice(count) {
  return count ? `${count} 段剪下的藤放了三小时，已经枯成了桌上的落叶。` : '';
}

function settleCuttings(garden,now) {
  const simulated=cuttingClock(garden);
  const remaining=[];
  let expired=0;
  for (const [index,cutting] of garden.cuttings.entries()) {
    if (!Number.isFinite(cutting.expiresAt)) cutting.expiresAt=now+cuttingLifetime;
    if (!Number.isFinite(cutting.expiresInGarden)) {
      if (cutting.cutDay<garden.day) cutting.expiresInGarden=(cutting.cutDay+1)*daySeconds;
      else cutting.expiresInGarden=simulated+limit((cutting.expiresAt-now)/1000,0,cuttingHours);
    }
    if (cutting.expiresAt>now && cutting.expiresInGarden>simulated+1e-6) {
      remaining.push(cutting);
      continue;
    }
    const layout=cuttingLayout(cutting,index,garden.day);
    const leaves=layout.filter(point=>point.size>0);
    if (!leaves.length) leaves.push({...layout.at(-1),size:.55,facing:-.42});
    for (const point of leaves) garden.fallenLeaves.push({
      id:id(garden,'fallen-leaf'),size:point.size,
      x:point.x,y:point.y,depth:point.y,angle:point.facing,pestDamage:point.pestDamage,yellowAge:point.yellowAge,nodeId:point.id,
    });
    expired++;
  }
  garden.cuttings=remaining;
  return expired;
}

function advanceCuttings(current, now=Date.now()) {
  const simulated=cuttingClock(current);
  const needsUpdate=cutting=>!Number.isFinite(cutting.expiresAt) || cutting.expiresAt<=now ||
    !Number.isFinite(cutting.expiresInGarden) || cutting.expiresInGarden<=simulated+1e-6;
  if (!current.cuttings.some(needsUpdate)) return current;
  const garden=structuredClone(current);
  normalizeSavedGarden(garden);
  const notice=cuttingNotice(settleCuttings(garden,now));
  if (notice) recordAction(garden,'时钟',notice);
  else garden.revision++;
  return garden;
}

function changeGarden(current, input, actor, now=Date.now()) {
  requireThat(input && typeof input === 'object' && typeof input.action === 'string', '缺少照料动作。');
  current=advanceCuttings(current,now);
  requireThat(input.revision === undefined || input.revision === current.revision, '花园刚有新变化，查看后再操作。');
  const garden = structuredClone(current);
  normalizeSavedGarden(garden);
  const message = apply(garden, input, actor, now);
  recordAction(garden,actor,message);
  return { garden, message };
}

function advanceClock(current,seconds,now=Date.now()) {
  if (!current.clock?.running || !Number.isFinite(seconds) || seconds<=0) return current;
  const garden = structuredClone(current);
  normalizeSavedGarden(garden);
  const message = passTime(garden,Math.min(daySeconds,seconds));
  const expiry=cuttingNotice(settleCuttings(garden,now));
  if (message || expiry) recordAction(garden,'时钟',(message ?? '')+expiry);
  return garden;
}

module.exports = { createGarden, resetGarden, readGarden, changeGarden, advanceClock, advanceCuttings };
