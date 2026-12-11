'use strict';

const {setImmediate:resume}=require('node:timers/promises');
const {advanceClock,advanceCuttings}=require('./garden.cjs');

function offlineSeconds(garden,now) {
  const savedAt=garden?.savedAt;
  return garden?.clock?.running && Number.isFinite(savedAt) && savedAt>0
    ? Math.max(0,(now-savedAt)/1000) : 0;
}

async function replayOffline(garden,now) {
  const seconds=offlineSeconds(garden,now);
  if (!seconds) return advanceCuttings(garden,now);
  let cursor=garden.savedAt;
  let next=advanceCuttings(garden,cursor);
  let steps=0;
  while (cursor<now) {
    const daySeconds=86400;
    const elapsed=next.clock.daySeconds===daySeconds && Number.isFinite(next.clock.elapsed)
      ? next.clock.elapsed : 0;
    const nextDay=cursor+Math.max(1,Math.ceil((daySeconds-elapsed)*1000));
    const nextCut=next.cuttings.reduce((deadline,cutting)=>{
      const wall=Number.isFinite(cutting.expiresAt) && cutting.expiresAt>cursor ? cutting.expiresAt : deadline;
      const timeLeft=cutting.expiresInGarden-(next.day*daySeconds+elapsed);
      return Math.min(deadline,wall,timeLeft>0?cursor+Math.ceil(timeLeft*1000):deadline);
    },nextDay);
    const end=Math.min(now,nextCut);
    next=advanceClock(next,(end-cursor)/1000,end);
    cursor=end;
    if (++steps%12===0) await resume();
  }
  return next;
}

module.exports={offlineSeconds,replayOffline};
