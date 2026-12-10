import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { leafScale, vinePose } from '../game/pixel.js';

const require = createRequire(import.meta.url);
const { createGarden, changeGarden, readGarden } = require('../game/garden.cjs');
const {crossesFoam,foamVolume,leafSlots,leafHitsFoam}=require('../game/scene-layout.cjs');
const {leafMaturityDays}=require('../game/leaf-development.cjs');
let garden = createGarden();
function act(action, args = {}) { garden = changeGarden(garden, { action, ...args }, '玩家').garden; }
const potId = 'pot-1';
const plant = () => garden.pots[0].plant;

act('open_starter');
act('plant_starter', { potId });
for (let i = 0; i < 13; i++) {
  if (plant().water < 40) act('water', { potId });
  act('next_day');
}
assert(plant().tips.length > 1, 'an unpruned plant develops natural branches');

const testPot = structuredClone(garden.pots[0]);
testPot.plant.nodes = Array.from({ length: 22 }, (_, index) => ({
  id: index, parent: index ? index - 1 : null, x: index * 2, y: -index * 8, leaf: 1, direction: -1,
}));
const pose = vinePose(testPot);
assert(pose.get(2).y < pose.get(0).y, 'young stems initially grow upward');
assert.equal(pose.get(16).y, 174, 'the long vine reaches the table');
assert.equal(pose.get(17).y, pose.get(16).y, 'the vine continues along the table');
assert.notEqual(pose.get(17).x, pose.get(16).x);

const nearBox={...testPot,deskX:282};
const routed=vinePose(nearBox);
assert([...routed.values()].some(point=>point.x>=foamVolume.left-14 && point.y>foamVolume.top));
for (const node of nearBox.plant.nodes.slice(1)) {
  assert(!crossesFoam(routed.get(node.parent),routed.get(node.id),2),'the long vine must curve around the crate');
}
for (const {node,angle,length} of leafSlots(nearBox,routed)) {
  assert(!leafHitsFoam(routed.get(node.id),angle,length,leafScale(node,(node.bornDay ?? 0)+leafMaturityDays)),'a full leaf must clear the open crate');
}

const primary = plant().tips.find(tip => tip.main);
const primaryNode = plant().nodes.find(node => node.id === primary.node);
const selected = readGarden(garden).pots[0].cuts.find(cut => cut.nodeId === primaryNode.parent);
assert(selected?.fits, 'the selected branch can be propagated');
const original = structuredClone(plant().nodes);
act('cut', { potId, nodeId: selected.nodeId });
const retained = new Set(plant().nodes.map(node => node.id));
const cutting = garden.cuttings[0];
assert.equal(cutting.shape.length, cutting.nodes + 1);
assert(cutting.shape.slice(1).every(node => !retained.has(node.id) && original.find(old => old.id === node.id)?.leaf === node.leaf));
assert.equal(plant().tips.some(tip => tip.main), false, 'the removed dominant tip does not continue');
const livingTips = new Set(plant().tips.map(tip => tip.node));
act('put_in_basket', { cuttingId: cutting.id });
assert.deepEqual(garden.nursery[0].shape, cutting.shape, 'the same cutting is placed into water');
assert.equal(garden.nursery[0].roots, 0, 'moving it to water does not fake established roots');
if (plant().water < 40) act('water', { potId });
act('next_day');
const shoots = plant().nodes.filter(node => !retained.has(node.id) && !livingTips.has(node.parent));
assert.equal(shoots.length, 2, 'removing a healthy tip produces two new side shoots');
assert.equal(new Set(shoots.map(node => node.parent)).size, 2, 'surviving nodes compete to form the offshoots');
assert.equal(garden.nursery[0].roots, 100, 'white roots develop on the next simulated day');

const legacy = createGarden();
legacy.starter = 'used';
legacy.pots[0].plant = structuredClone(plant());
legacy.pots[0].plant.tips = [];
delete legacy.pots[0].plant.regrowth;
legacy.pots[0].plant.buds = [{ node: 1, heading: -1, main: true, day: legacy.day + 2 }];
const migrated = changeGarden(legacy, { action: 'next_day' }, '玩家').garden;
assert(migrated.pots[0].plant.tips.length >= 1, 'old pending cuts adapt without resetting the save');
assert.equal(migrated.pots[0].plant.buds, undefined);
console.log('Verified unpruned branching, sag/creep, post-cut side shoots, preserved cutting geometry, root development, and pending old cuts.');
