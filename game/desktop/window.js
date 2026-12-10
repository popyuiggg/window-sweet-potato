import {loadDesktopArt,createDesktopPotView} from '/pixel.js';

const canvas=document.querySelector('#pot');
const status=document.querySelector('#status');
const careBubble=document.querySelector('#care-bubble');
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const durations={water:650,fertilize:650,loosen:690,cut:330,shovel:700};
const carePhrases=new Map([
  ['water','给你浇水了'],['fertilize','给你施肥了'],['loosen','给你松土了'],
  ['cut','帮你修剪了藤'],['shovel','帮你清理了花盆'],['spray_pesticide','帮你喷了杀虫剂'],
  ['remove_pests','帮你处理了虫害'],['transplant','帮你移植了番薯苗'],
  ['plant_starter','帮你种下了番薯'],['plant_harvest','帮你种下了发芽的番薯'],
]);
const queue=[];
let pot,day,playing,lastEffect,bubbleTimer;

function hideCareBubble() {
  clearTimeout(bubbleTimer);
  careBubble.hidden=true;
  careBubble.textContent='';
}

function showCareBubble(effect) {
  const phrase=carePhrases.get(effect.action);
  if (effect.actor!=='AI' || !phrase || !status.hidden) return;
  clearTimeout(bubbleTimer);
  careBubble.textContent=`${effect.actorName||'AI'} ${phrase}`;
  careBubble.hidden=false;
  bubbleTimer=setTimeout(hideCareBubble,3600);
}

if (window.desktopWidget) {
  const desktop=window.desktopWidget;
  const draw=createDesktopPotView(canvas);
  await loadDesktopArt();
  let dragPointer;

  function endDrag(event) {
    if (event.pointerId!==dragPointer) return;
    dragPointer=undefined;
    canvas.classList.remove('dragging');
    desktop.endDrag();
  }

  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0 || !event.isPrimary || dragPointer!==undefined) return;
    canvas.setPointerCapture(event.pointerId);
    dragPointer=event.pointerId;
    canvas.classList.add('dragging');
    desktop.startDrag(event.screenX,event.screenY);
  });
  canvas.addEventListener('pointermove',event=>{
    if (event.pointerId!==dragPointer) return;
    if ((event.buttons&1)===0) { endDrag(event); return; }
    desktop.moveDrag(event.screenX,event.screenY);
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,endDrag);
  function animate() {
    if (playing || queue.length===0) return;
    const effect=queue.shift();
    const started=performance.now();
    playing=effect;
    canvas.dataset.action=effect.action;
    function step(now) {
      if (playing!==effect) return;
      const progress=Math.min(1,(now-started)/durations[effect.action]);
      draw(pot,day,effect,progress);
      if (progress<1) requestAnimationFrame(step);
      else {
        delete canvas.dataset.action;
        playing=undefined;
        showCareBubble(effect);
        animate();
      }
    }
    requestAnimationFrame(step);
  }

  desktop.connect(frame=>{
    status.textContent=frame.connectionStatus;
    status.hidden=!frame.connectionStatus;
    if (pot?.id!==frame.pot.id) {
      queue.length=0;
      playing=undefined;
      delete canvas.dataset.action;
      hideCareBubble();
    }
    if (!status.hidden) hideCareBubble();
    const before=pot;
    pot=frame.pot;
    day=frame.day+frame.clock.elapsed/frame.clock.daySeconds;
    canvas.hidden=false;
    canvas.setAttribute('aria-label',pot.name);
    Object.assign(canvas.dataset,{
      potId:pot.id,day:frame.day,revision:frame.revision,elapsed:frame.clock.elapsed,nodes:pot.plant?.nodes.length??0,
    });
    if (!playing) draw(pot,day);
    const effect=frame.effect;
    if (!effect || effect.id===lastEffect || !carePhrases.has(effect.action)) return;
    lastEffect=effect.id;
    canvas.dataset.lastAction=effect.action;
    canvas.dataset.lastActor=effect.actor;
    if (motion.matches || !durations[effect.action]) { showCareBubble(effect); return; }
    queue.push({...effect,before});
    animate();
  });
}
