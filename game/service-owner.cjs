'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

function alive(pid) {
  if (!Number.isInteger(pid) || pid<=0) return false;
  try { process.kill(pid,0); return true; }
  catch (error) { return error.code!=='ESRCH'; }
}

function removeEmpty(directory) {
  try { fs.rmdirSync(directory); }
  catch (error) { if (!['ENOENT','ENOTEMPTY','EEXIST','EPERM'].includes(error.code)) throw error; }
}

function acquireServiceOwner(dataDir) {
  fs.mkdirSync(dataDir,{recursive:true});
  const lock=path.join(dataDir,'.garden-write-lock');
  const holder=fs.mkdtempSync(path.join(dataDir,'.garden-write-lock-'));
  const ownerName=`${process.pid}-${randomUUID()}`;
  const candidate=path.join(holder,ownerName);
  try {
    fs.writeFileSync(candidate,'');
    for (let attempt=0;attempt<6;attempt++) {
      // Publishing a populated directory prevents another process from claiming a
      // partially created lock. Reclamation only unlinks the previous owner's unique file.
      try {
        fs.renameSync(holder,lock);
        return ()=>{
          try { fs.unlinkSync(path.join(lock,ownerName)); }
          catch (error) { if (error.code==='ENOENT') return; throw error; }
          removeEmpty(lock);
        };
      } catch (error) {
        if (!['ENOTEMPTY','EEXIST','EPERM','EACCES'].includes(error.code) || !fs.existsSync(lock)) throw error;
      }
      let owners;
      try { owners=fs.readdirSync(lock); }
      catch (error) { if (error.code==='ENOENT') continue; throw error; }
      if (owners.some(owner=>!/^\d+-[0-9a-f-]+$/.test(owner) || alive(Number(owner.split('-')[0])))) {
        throw new Error('这个存档目录已由一个种植服务使用。');
      }
      for (const owner of owners) {
        try { fs.unlinkSync(path.join(lock,owner)); }
        catch (error) { if (error.code!=='ENOENT') throw error; }
      }
      removeEmpty(lock);
    }
    throw new Error('暂时无法取得存档目录的写入权。');
  } finally {
    if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
    removeEmpty(holder);
  }
}

module.exports={acquireServiceOwner};
