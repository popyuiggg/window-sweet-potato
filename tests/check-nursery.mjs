import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { detachedLayout, leafScale, nurseryWaterline } from '../game/pixel.js';

const require = createRequire(import.meta.url);
const { createGarden, changeGarden, readGarden, advanceClock } = require('../game/garden.cjs');
const { vinePose, vineStemWidth, cuttingLayout } = require('../game/scene-layout.cjs');
const act = (state, action, params={}) => changeGarden(state,{action,...params},'玩家').garden;
const leafSizes = (item, inWater, day) => detachedLayout(item,inWater?318:48,143,inWater,1,day).filter(p=>p.size).map(p=>[p.id,p.size]);

let garden = act(act(createGarden(),'open_starter'),'plant_starter',{potId:'pot-1'});
const empty = act(garden,'next_day');
assert.equal(empty.nurseryWater,96.875,'an empty basket evaporates in small daily increments');
let month=createGarden();
for (let day=0;day<31;day++) month=act(month,'next_day');
assert.equal(month.nurseryWater,3.125,'the basket still has water after 31 days');
assert.equal(act(month,'next_day').nurseryWater,0);
for (let i=0;i<5;i++) garden=act(garden,'next_day');
const pot=readGarden(garden).pots[0];
const selection=pot.cuts.find(cut=>cut.count===2);
assert(selection);
const stressed=structuredClone(garden);
stressed.clock.elapsed=23.5*60*60;
stressed.pots[0].plant.stress=60;
const originalPot=readGarden(stressed).pots[0];
const potPose=vinePose(originalPot);
const rootCut=act(stressed,'cut',{potId:pot.id,nodeId:1});
const onTable=cuttingLayout(rootCut.cuttings[0],0,rootCut.day);
assert(onTable.some(point=>point.size && point.dry));
assert(onTable.every(point=>point.parent===null || point.stemTone==='dry'));
for (const node of originalPot.plant.nodes.slice(1)) {
  const retained=onTable.find(point=>point.id===node.id);
  assert.equal(retained.stemWidth,vineStemWidth(node,potPose.get(node.id)));
}
const acrossMidnight=act(rootCut,'next_day');
const inserted=act(acrossMidnight,'put_in_basket',{cuttingId:rootCut.cuttings[0].id});
const threeTips=detachedLayout(inserted.nursery[0],48,142,true,0,inserted.day);
assert.equal(threeTips.length,4);
for (const point of threeTips.slice(1)) {
  const previous=onTable.find(item=>item.id===point.id);
  assert.equal(point.stemWidth,previous.stemWidth);
  assert.equal(point.stemTone,previous.stemTone);
  assert.equal(point.dry,previous.dry);
  assert(Math.abs(point.size-previous.size)<1e-10);
}
garden=act(garden,'cut',{potId:pot.id,nodeId:selection.nodeId});
const cutting=garden.cuttings[0];
const original=cutting.shape.slice(1).map(part=>{
  const potted=pot.plant.nodes.find(node=>node.id===part.id);
  return [potted.id,leafScale(potted,cutting.cutDay)];
});
assert.deepEqual(leafSizes(cutting,false,garden.day),original,'leaves retain the exact on-plant size after cutting');
const held=advanceClock(act(garden,'set_clock',{running:true}),2*60*60);
assert.deepEqual(leafSizes(held.cuttings[0],false,held.day),original,'a cutting on the table holds its leaf size while viable');
const beforeInsert=garden.nurseryWater;
garden=act(garden,'put_in_basket',{cuttingId:cutting.id});
let seed=garden.nursery[0];
assert.equal(garden.nurseryWater,beforeInsert,'adding a cutting does not replace the shared water');
assert.deepEqual(leafSizes(seed,true,garden.day),original,'changing posture in the basket does not shrink the leaves');

garden=act(garden,'next_day');
assert(beforeInsert-garden.nurseryWater>3.125 && beforeInsert-garden.nurseryWater<3.5,
  'a cutting adds only a small amount of water use');
assert(nurseryWaterline(garden.nurseryWater)>nurseryWaterline(beforeInsert),'waterline drops as the reservoir falls');
seed=garden.nursery[0];
assert.equal(seed.roots,100);
const rootedSize=seed.shape.length;
garden=act(garden,'next_day');
seed=garden.nursery[0];
assert.equal(seed.shape.length,rootedSize,'the nursery retains only the cut tip');
assert.equal(seed.rootDays,2,'roots keep developing while the stem length stays capped');
assert(leafSizes(seed,true,garden.day).some(([id,value])=>original.some(([oldId,old])=>oldId===id && value>old)),'existing small leaves mature normally in the basket');

let transplant=act(garden,'order_pot',{kind:'harvest',seedlingId:seed.id});
transplant=act(transplant,'next_day');
transplant=act(transplant,'open_parcel',{parcelId:transplant.deliveries[0].id});
const preserved=transplant.nursery[0].shape;
transplant=act(transplant,'transplant',{seedlingId:seed.id,potId:transplant.pots[1].id});
const planted=transplant.pots[1].plant;
const details=nodes=>nodes.map(({x,y,direction,...node})=>node);
assert.deepEqual(details(planted.nodes),details(preserved),'transplant keeps the water-grown vine and its leaves');
const apex=planted.nodes.find(node=>node.id===planted.tips.find(tip=>tip.main).node);
assert(Math.abs(apex.x)<1e-6 && apex.y<0,'the new vine is oriented upright over the soil');
for (const node of planted.nodes.filter(item=>item.parent!==null)) {
  const old=preserved.find(item=>item.id===node.id);
  const oldParent=preserved.find(item=>item.id===node.parent);
  const parent=planted.nodes.find(item=>item.id===node.parent);
  assert(Math.abs(Math.hypot(node.x-parent.x,node.y-parent.y)-Math.hypot(old.x-oldParent.x,old.y-oldParent.y))<1e-6);
}

garden.nurseryWater=0;
let dehydrated=act(garden,'next_day');
assert(dehydrated.nursery[0].stress>0);
const rewatered=act(dehydrated,'water',{potId:'basket'});
assert.equal(rewatered.nurseryWater,100);
assert(rewatered.nursery[0].stress<dehydrated.nursery[0].stress,'refilling helps a living cutting recover');
while (dehydrated.nursery[0].stress<65) dehydrated=act(dehydrated,'next_day');
assert(dehydrated.nursery[0].leafStopDay);
assert.throws(()=>act(dehydrated,'order_pot',{kind:'harvest',seedlingId:seed.id}),/存活/);
const deadSize=dehydrated.nursery[0].nodes;
const filled=act(dehydrated,'water',{potId:'basket'});
assert.equal(filled.nursery[0].stress,65,'refilling never revives a dead seedling');
assert.equal(filled.nursery[0].nodes,deadSize);
assert.equal(act(filled,'discard_seedling',{seedlingId:seed.id}).nursery.length,0);

const legacy=createGarden();
delete legacy.nurseryWater;
legacy.nursery=[{id:'old',roots:100,water:0,nodes:5,orderId:'legacy-parcel'}];
const upgraded=readGarden(legacy);
assert.equal(upgraded.nurseryWater,0);
assert.equal(upgraded.nursery[0].stress,0);
assert.equal(upgraded.nursery[0].nodes,3);
assert.equal(upgraded.nursery[0].orderId,'legacy-parcel');
assert.equal(legacy.nursery[0].water,0,'reading an old save is non-destructive');
console.log('Verified exact leaf sizes through cutting and insertion, root development under the node cap, month-long water use and visible waterline, drought death, cleanup, transplant and legacy saves.');
