'use strict';

const leafMaturityDays=10;
const leafSenescenceDays=5;

function estimatedBirth(node, plant, day) {
  const shoots = Math.min(3, Math.max(1, plant.tips.length));
  return Math.max(plant.since, day - Math.floor((plant.sequence - node.id) / shoots));
}

function leafScale(node, day) {
  const growingUntil=Math.min(day,node.yellowSince ?? day);
  const age=Number.isFinite(node.bornDay)?growingUntil-node.bornDay:leafMaturityDays;
  const progress=Math.max(0,Math.min(1,age/leafMaturityDays));
  return (.36+1.06*(1-(1-progress)**2))*(.76+node.leaf*.49);
}

function stressedLeafIds(plant) {
  const leaves=plant.nodes.slice(1);
  const threshold=Math.max(0,Math.min(1,(plant.stress-14)/47))*Math.max(1,leaves.length-1);
  return new Set(leaves.filter((node,index)=>node.leaf && (plant.stress>=65 || index<threshold)).map(node=>node.id));
}

function leafYellowAge(node,day) {
  return Number.isFinite(node.yellowSince) && day>=node.yellowSince ? day-node.yellowSince : null;
}

module.exports = { estimatedBirth, leafScale, leafMaturityDays, leafSenescenceDays, stressedLeafIds, leafYellowAge };
