'use strict';

const { leafScale, leafMaturityDays, leafYellowAge } = require('./leaf-development.cjs');
const { potSpecs } = require('./pot-catalog.cjs');

const sceneWidth=384;
const shelf=177;
const basketX=51;
const foamX=338;
// Reserve the open lid as well as the crate so opening it never moves the vine.
const foamVolume={left:foamX-32,right:foamX+32,top:122,bottom:186};
const sizes=Object.fromEntries(Object.entries(potSpecs).map(([kind,spec])=>[kind,spec.size]));
sizes.section=potSpecs.harvest.size;
sizes.basket=[38,39];
const deskRail={left:74,right:304,gap:7};
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

function potOrigin(kind,x=180) {
  return {x,y:shelf-sizes[kind][1]+7};
}

function deskLimit(row) { return row.some(pot=>pot.kind==='harvest')?3:4; }

function arrangeDesk(row) {
  if (!row.length) return [];
  if (row.length===1) return [{potId:row[0].id,x:180}];
  const {left,right,gap}=deskRail;
  const total=row.reduce((width,pot)=>width+sizes[pot.kind][0],0);
  const spacing=gap+(right-left-total-gap*(row.length-1))/(row.length+1);
  let edge=left+spacing-gap;
  return row.map(pot=>{
    const width=sizes[pot.kind][0];
    const x=Math.round(edge+width/2);
    edge+=width+spacing;
    return {potId:pot.id,x};
  });
}

function deskFits(row) {
  let edge=deskRail.left-deskRail.gap;
  for (const pot of row) {
    const half=sizes[pot.kind][0]/2;
    if (pot.deskX-half<edge+deskRail.gap-.5 || pot.deskX+half>deskRail.right+.5) return false;
    edge=pot.deskX+half;
  }
  return true;
}

function addDeskPot(row,pot) {
  if (!row.length) return arrangeDesk([pot]);
  const half=sizes[pot.kind][0]/2;
  const {left,right,gap}=deskRail;
  let edge=right;
  for (let index=row.length-1;index>=0;index--) {
    const next=row[index];
    const end=next.deskX+sizes[next.kind][0]/2+gap;
    if (edge-end>=half*2) {
      const entry={potId:pot.id,x:Math.floor(edge-half)};
      const positions=row.map(item=>({potId:item.id,x:item.deskX}));
      positions.splice(index+1,0,entry);
      return positions;
    }
    edge=next.deskX-sizes[next.kind][0]/2-gap;
  }
  if (edge-left>=half*2) {
    return [{potId:pot.id,x:Math.floor(edge-half)},...row.map(item=>({potId:item.id,x:item.deskX}))];
  }
  return arrangeDesk([...row,pot]);
}

function deskMove(row,pot,x) {
  const half=sizes[pot.kind][0]/2;
  const center=Math.round(clamp(x,deskRail.left+half,deskRail.right-half));
  const others=row.filter(item=>item.id!==pot.id);
  const over=others.find(item=>Math.abs(item.deskX-center)<=sizes[item.kind][0]/2);
  if (over) {
    others.splice(row.findIndex(item=>item.id===over.id),0,pot);
    return arrangeDesk(others);
  }
  const order=[...others,{...pot,deskX:center}].sort((a,b)=>a.deskX-b.deskX);
  const conflict=others.some(item=>Math.abs(item.deskX-center)<sizes[item.kind][0]/2+half+deskRail.gap);
  return conflict ? arrangeDesk(order) : order.map(item=>({potId:item.id,x:item.deskX}));
}


const poseCache = new WeakMap();
const leafCache = new WeakMap();
const tableLanes = [174, 184, 170, 179, 188, 173];
const branchRise = [0, -.52, -.25, .27, .03, -.64];

function crossesFoam(from,to,margin=0) {
  const {left,right,top,bottom}=foamVolume;
  if (Math.max(from.x,to.x)<left-margin || Math.min(from.x,to.x)>right+margin ||
      Math.max(from.y,to.y)<top-margin || Math.min(from.y,to.y)>bottom+margin) return false;
  let entry=0, exit=1;
  for (const [axis,low,high] of [['x',left-margin,right+margin],['y',top-margin,bottom+margin]]) {
    const travel=to[axis]-from[axis];
    if (!travel) continue;
    const near=(low-from[axis])/travel, far=(high-from[axis])/travel;
    entry=Math.max(entry,Math.min(near,far));
    exit=Math.min(exit,Math.max(near,far));
  }
  return entry<=exit;
}

function leafHitsFoam(point,angle,length,size) {
  const reach=length+20*size;
  if (point.x+reach<foamVolume.left || point.y+reach<foamVolume.top) return false;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const at=distance=>({x:point.x+cos*distance,y:point.y+sin*distance});
  const base=at(length), heart=at(length+5*size), shoulder=at(length+11*size), tip=at(length+17*size);
  return crossesFoam(point,base,1) || crossesFoam(base,heart,4*size) ||
    crossesFoam(heart,shoulder,7*size) || crossesFoam(shoulder,tip,3*size);
}

function vineRoutes(pot) {
  const routes = new Map();
  const primarySide = [...(pot.id || 'pot-1')].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 2 ? 1 : -1;
  const primary = { order: 0, side: primarySide, length: 0 };
  const continued = new Set();
  let branches = 0;
  for (const node of pot.plant.nodes) {
    if (node.parent === null) { routes.set(node.id, { route: primary, step: 0 }); continue; }
    const previous = routes.get(node.parent);
    const sideShoot = continued.has(node.parent);
    const order = sideShoot ? ++branches : previous.route.order;
    const route = sideShoot ? { order, side: order % 2 ? -primarySide : primarySide, length: 0 } : previous.route;
    const step = sideShoot ? 1 : previous.step + 1;
    route.length = Math.max(route.length, step);
    routes.set(node.id, { route, step });
    continued.add(node.parent);
  }
  return routes;
}

function placeJoint(ideal, prior, layout, parent, grandparent, onTable) {
  let best = ideal, bestCost = Infinity;
  const offsets = onTable ? [0, .31, -.31] : [0, -.30, .30, -.58, .58];
  if (crossesFoam(prior,ideal,4)) offsets.push(-.94,.94,-1.57,1.57,-2.18,2.18,Math.PI);
  const dx = ideal.x - prior.x, dy = ideal.y - prior.y;
  for (const a of offsets) {
    const x = clamp(prior.x + dx * Math.cos(a) - dy * Math.sin(a), 14, 366);
    const y = clamp(prior.y + dx * Math.sin(a) + dy * Math.cos(a), 13, 188);
    if (crossesFoam(prior,{x,y},3)) continue;
    let cost = Math.abs(a) * 9 + (onTable ? Math.abs(y - ideal.y) * 1.4 : 0);
    for (const [id, point] of layout) {
      if (id === parent || id === grandparent) continue;
      const distance = Math.hypot(x - point.x, y - point.y);
      cost += Math.max(0, 10 - distance) ** 2 * .58;
    }
    if (cost < bestCost) { bestCost = cost; best = { x, y }; }
  }
  return bestCost===Infinity?{x:prior.x,y:prior.y}:best;
}

function vinePose(pot) {
  if (poseCache.has(pot)) return poseCache.get(pot);
  const base = potOrigin(pot.kind,pot.deskX ?? 180);
  const layout = new Map();
  if (!pot.plant) return layout;
  const routes = vineRoutes(pot);
  const joints = new Map();
  for (const node of pot.plant.nodes) {
    joints.set(node.id, node);
    const { route, step } = routes.get(node.id);
    const lane = tableLanes[route.order % tableLanes.length];
    if (node.parent === null) { layout.set(node.id, { ...base, side: route.side, order: 0, lane }); continue; }
    const parent = joints.get(node.parent);
    const prior = layout.get(node.parent);
    const dx = node.x - parent.x, dy = node.y - parent.y;
    const length = Math.max(4, Math.hypot(dx, dy));
    const sameRoute = prior.order === route.order;
    let side = sameRoute ? prior.side : route.side;
    let ground = sameRoute ? prior.lane : lane;
    const gravity = clamp((route.length - 4) / 6, 0, 1) * clamp((step - 1) / 4, 0, 1);
    const spread = route.order ? (step <= 5 ? .80 : .55) : (step <= 2 ? 0 : .10);
    const low = (sameRoute && prior.grounded) || (prior.y >= ground - 2 && gravity > .55);
    let stepX = low ? side * length : dx * (1 - gravity) * (1 - spread) + side * length * (gravity * .76 + (1 - gravity) * spread);
    if (prior.x + stepX > 366 || prior.x + stepX < 14 ||
        (low && crossesFoam(prior,{x:prior.x+stepX,y:ground},5))) {
      side = -side;
      stepX = Math.sign(side) * Math.max(length * .75, Math.abs(stepX));
      ground = ground < 181 ? ground + 8 : ground - 9;
    }
    const lift = route.order ? branchRise[route.order % branchRise.length] * spread : 0;
    const stepY = (dy * (route.order ? .64 : 1) + length * lift) * (1 - gravity) + length * .70 * gravity;
    const ideal = { x: prior.x + stepX, y: low ? prior.y + clamp(ground - prior.y, -5, 5) : Math.min(ground, prior.y + stepY) };
    const point = placeJoint(ideal, prior, layout, node.parent, parent.parent, low);
    const heading = Math.atan2(point.y - prior.y, point.x - prior.x);
    layout.set(node.id, { ...point, side, lane: ground, grounded: low, order: route.order, step, heading });
  }
  poseCache.set(pot, layout);
  return layout;
}

function leafSlots(pot, pose = vinePose(pot)) {
  if (leafCache.has(pot)) return leafCache.get(pot);
  const slots = [];
  for (const node of pot.plant?.nodes ?? []) {
    if (!node.leaf) continue;
    const point = pose.get(node.id);
    const spread = point.step % 2 ? -1 : 1;
    const size=leafScale(node,(node.bornDay ?? 0)+leafMaturityDays);
    const radius=7*size;
    let best, lowest = Infinity;
    for (const offset of [spread * 1.12, spread * 1.85, spread * .60, -spread * 1.3, -spread * 1.92]) {
      let angle = point.heading + offset;
      if (point.y+Math.sin(angle)*(5+17*size)>196) angle=-angle;
      const reach=7.5*size;
      for (const length of [3, 7, 11]) {
        if (leafHitsFoam(point,angle,length,size)) continue;
        const x = point.x + Math.cos(angle) * (reach + length);
        const y = point.y + Math.sin(angle) * (reach + length);
        let cost = Math.abs(offset - spread * 1.12) * 1.1 + length * .15;
        if (x < 12 || x > 374 || y < 10 || y > 188) cost += 40;
        for (const leaf of slots) cost += Math.max(0, radius+leaf.radius+3-Math.hypot(x-leaf.x,y-leaf.y)) ** 2 * .42;
        for (const [id, joint] of pose) {
          if (id === node.id || id === node.parent) continue;
          cost += Math.max(0, 9 - Math.hypot(x - joint.x, y - joint.y)) * .7;
        }
        if (cost < lowest) { lowest = cost; best = { node, x, y, angle, length, radius, layer: point.lane, back: point.order % 3 === 1 }; }
      }
    }
    if (!best) {
      const angle=[Math.PI,-Math.PI/2,0,Math.PI/2].find(candidate=>!leafHitsFoam(point,candidate,2,size)) ?? Math.PI;
      best={node,x:point.x+Math.cos(angle)*10,y:point.y+Math.sin(angle)*10,angle,length:2,radius,layer:point.lane,back:point.order%3===1};
    }
    slots.push(best);
  }
  slots.sort((a, b) => a.layer - b.layer || a.y - b.y);
  leafCache.set(pot, slots);
  return slots;
}

function ageTone(node, day, back = false) {
  const age = day - (node.bornDay ?? (day - 5));
  return age<3?1:age>=leafMaturityDays?-2:back?-1:0;
}

function vineStemWidth(node,joint) {
  return node.stemWidth ?? (joint ? (joint.step<3?2.35:joint.grounded?1.65:1.35) : 1.85);
}

function vineStemTone(joint,stress) {
  return stress>=54?'dry':joint.order%3===1?'shade':'green';
}

function detachedLayout(cutting, x, y, inWater, place, day) {
  const {shape} = cutting;
  if (!shape?.length) {
    return [{id:0,parent:null,x,y},{id:1,parent:0,x:x+(inWater?-2:16),y:y-(inWater?13:2),facing:inWater?-2.6:-.5,size:leafScale({leaf:.75},day),stemWidth:1.85}];
  }
  const farthest = shape.reduce((best, node) => Math.hypot(node.x, node.y) > Math.hypot(best.x, best.y) ? node : best);
  const length = Math.max(1, Math.hypot(farthest.x, farthest.y));
  const posture = inWater ? -1.56 + (place-1)*.43 + (cutting.stress >= 38 ? .28 : 0) : -.04;
  const angle = posture - Math.atan2(farthest.y, farthest.x);
  // Fit the stem's posture to the shelf or glass. Its leaves use their own growth sizes.
  const fit = Math.min(1, (inWater ? 83 + place * 3 : 72) / length);
  const cs = Math.cos(angle) * fit, sn = Math.sin(angle) * fit;
  const leafDay=inWater?Math.min(day,cutting.leafStopDay ?? day):cutting.cutLeafDay ?? cutting.cutDay ?? day;
  return shape.map(node => {
    const rise = node.x*sn+node.y*cs;
    const px = x+node.x*cs-node.y*sn;
    const py = y+(inWater ? rise : Math.min(3,rise*.26));
    return {id:node.id,parent:node.parent,x:clamp(px,12,sceneWidth-17),y:clamp(py,12,195),
      facing: inWater ? (node.direction ?? 0)+angle : node.id%2 ? -.42 : -1.88,
      size: node.leaf ? leafScale(node,leafDay) : 0, tone:ageTone(node,leafDay,node.cutBack),pestDamage:node.pestDamage,
      stemWidth:vineStemWidth(node),stemTone:node.cutStemTone,dry:node.cutDry,yellowAge:leafYellowAge(node,leafDay)};
  });
}

function cuttingLayout(cutting, index, day) {
  return detachedLayout(cutting,94+index*48,shelf+8+index*4,false,index,day);
}

module.exports={sceneWidth,shelf,basketX,foamX,foamVolume,crossesFoam,leafHitsFoam,sizes,deskRail,clamp,potOrigin,deskLimit,arrangeDesk,deskFits,addDeskPot,deskMove,vinePose,leafSlots,ageTone,vineStemWidth,vineStemTone,detachedLayout,cuttingLayout};
