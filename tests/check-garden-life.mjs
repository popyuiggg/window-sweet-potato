import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { leafScale } from '../game/pixel.js';

const require = createRequire(import.meta.url);
const { createGarden, changeGarden, readGarden } = require('../game/garden.cjs');
const act=(garden,action,args={})=>changeGarden(garden,{action,...args},'玩家');
const next=garden=>act(garden,'next_day').garden;
function advance(garden,days) { for(let i=0;i<days;i++) garden=next(garden);return garden; }

const initial = createGarden();
initial.cuttings.push({id:'long-vine',nodes:8,cutDay:1,shape:Array.from({length:9},(_,id)=>({id,parent:id?id-1:null,x:3*id,y:-8*id,...(id?{leaf:.76,direction:1,bornDay:1}:{})}))});
let basin=act(initial,'put_in_basket',{cuttingId:'long-vine'}).garden;
assert.deepEqual(basin.nursery[0].shape.map(node=>node.id),[0,6,7,8]);
assert.equal(basin.nursery[0].nodes,3);
assert.equal(leafScale(basin.nursery[0].shape[1],1),leafScale(initial.cuttings[0].shape[6],1));
for(let i=0;i<6;i++){
  basin=next(act(basin,'water',{potId:'basket'}).garden);
  assert.equal(basin.nursery[0].shape.length,4);
}
assert.equal(readGarden(basin).nursery[0].daysLeft,1);
const expired=act(basin,'next_day');
assert.equal(expired.garden.nursery.length,0);
assert.match(expired.message,/满七天，已丢弃/);

let leaves=act(act(createGarden(),'open_starter').garden,'plant_starter',{potId:'pot-1'}).garden;
const starterLeaf=leaves.pots[0].plant.nodes[1];
assert(leafScale(starterLeaf,11)>1.45,'mature leaves recover their scale');
assert(leafScale(starterLeaf,11)>leafScale(starterLeaf,6),'the leaf continues expanding after five days');
leaves.day=29;
leaves.pots[0].plant.nodes[1].leaf=.86;
const fullSize=leafScale(leaves.pots[0].plant.nodes[1],leaves.day);
let normal=structuredClone(leaves);
normal.pots[0].plant.nodes[1].leaf=.58;
normal.day=41;
assert.equal(normal.pots[0].plant.nodes[1].yellowSince,undefined);
normal=next(normal);
assert.equal(normal.pots[0].plant.nodes[1].yellowSince,42);
assert.equal(readGarden(leaves).fallenLeaves.length,0);
leaves=next(leaves);
const old=leaves.pots[0].plant.nodes[1];
assert.equal(old.yellowSince,30);
assert(old.leaf>0);
assert.equal(leafScale(old,leaves.day),fullSize,'yellowing keeps the mature size');
leaves=advance(leaves,4);
assert(leaves.pots[0].plant.nodes[1].leaf>0);
leaves=next(leaves);
assert.equal(leaves.pots[0].plant.nodes[1].leaf,0);
assert.equal(leaves.fallenLeaves.length,1);
assert.equal(leaves.fallenLeaves[0].size,fullSize);
const fallenId=leaves.fallenLeaves[0].id;
leaves=advance(leaves,2);
assert(leaves.fallenLeaves.some(leaf=>leaf.id===fallenId),'leaves never disappear just from time passing');
leaves=act(leaves,'sweep_leaves',{leafId:fallenId}).garden;
assert(!leaves.fallenLeaves.some(leaf=>leaf.id===fallenId));

let boxes=act(act(createGarden(),'open_starter').garden,'plant_starter',{potId:'pot-1'}).garden;
const mature=structuredClone(boxes.pots[0].plant);mature.crop=100;
boxes.pots[0].kind='harvest';boxes.pots[0].plant=structuredClone(mature);
boxes=act(boxes,'shovel',{potId:'pot-1'}).garden;
const harvested=boxes.harvest.length;
assert(harvested>=2);
assert(readGarden(boxes).harvest.every(potato=>!potato.sprouted));
boxes=advance(boxes,2);
assert(readGarden(boxes).harvest.every(potato=>!potato.sprouted));
boxes=next(boxes);
assert(readGarden(boxes).harvest.every(potato=>potato.sprouted));
const planted=act(boxes,'plant_harvest',{harvestId:boxes.harvest[0].id,potId:'pot-1'}).garden;
assert.equal(planted.harvest.length,harvested-1);
assert(planted.pots[0].plant);
const removed=act(boxes,'take_harvest',{harvestId:boxes.harvest[0].id}).garden;
assert.equal(removed.harvest.length,harvested-1);
assert.equal(removed.pots[0].plant,null);
boxes=advance(boxes,2);
boxes.pots[0].plant=structuredClone(mature);
boxes=act(boxes,'shovel',{potId:'pot-1'}).garden;
assert(boxes.harvest.some(crop=>crop.storedDay===6));
boxes=advance(boxes,3);
assert(boxes.harvest.every(crop=>crop.spoiled),'one old root spoils the newer harvest as well');
assert(readGarden(boxes).harvest.every(crop=>!crop.sprouted));
assert.throws(()=>act(boxes,'plant_harvest',{harvestId:boxes.harvest[0].id,potId:'pot-1'}),/好红薯/);

const legacy=createGarden();legacy.sprouting=[{id:'previous-sprout',grams:120,ready:1}];
assert(readGarden(legacy).harvest.some(crop=>crop.id==='previous-sprout' && crop.sprouted));
const overdue=createGarden();
overdue.day=9;
overdue.harvest=[{id:'overdue',grams:120,storedDay:1,sproutDay:4,spoilDay:9},
  {id:'new',grams:180,storedDay:6,sproutDay:9,spoilDay:14}];
assert(readGarden(overdue).harvest.every(crop=>crop.spoiled && !crop.sprouted));
assert.throws(()=>act(overdue,'plant_harvest',{harvestId:'new',potId:'pot-1'}),/好红薯/);
assert.equal(act(overdue,'take_harvest',{harvestId:'new'}).garden.driedSweetPotatoes,0);

const opened=act(createGarden(),'open_starter').garden;
const started=act(opened,'plant_starter',{potId:'pot-1',running:true}).garden;
assert(started.clock.running,'the first planting can start natural time');
const paused=act(opened,'set_clock',{running:false}).garden;
assert.equal(act(paused,'plant_starter',{potId:'pot-1',running:true}).garden.clock.running,false);
const lost=structuredClone(started);
lost.pots[0].plant.stress=65;
const recovered=readGarden(act(lost,'recover').garden);
assert.equal(recovered.starter,'parcel');
assert(recovered.pots.some(pot=>!pot.plant && Number.isFinite(pot.deskX)),'recovery makes a usable desk pot available when space permits');
assert.equal(recovered.pots[0].plant.stress,65);
console.log('Seven-day expiry and tip trim, leaf aging, cleanup, clock preferences, recovery, box actions, spoilage and migration passed.');
