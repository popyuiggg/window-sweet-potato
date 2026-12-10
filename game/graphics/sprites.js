export async function spriteCells(source, columns=1, rows=1) {
  if (!source) return [];
  const sprite=new Image();
  sprite.src=source;
  try { await sprite.decode(); }
  finally { if (source.startsWith('blob:')) URL.revokeObjectURL(source); }

  const buffer=document.createElement('canvas');
  buffer.width=sprite.width;
  buffer.height=sprite.height;
  const ctx=buffer.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(sprite,0,0);
  const pixels=ctx.getImageData(0,0,sprite.width,sprite.height).data;
  const result=[];
  for (let row=0;row<rows;row++) for (let col=0;col<columns;col++) {
    const left=Math.floor(sprite.width*col/columns),right=Math.floor(sprite.width*(col+1)/columns);
    const top=Math.floor(sprite.height*row/rows),bottom=Math.floor(sprite.height*(row+1)/rows);
    let x0=right,y0=bottom,x1=-1,y1=-1;
    for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
      if (pixels[(y*sprite.width+x)*4+3]<125) continue;
      x0=Math.min(x0,x);y0=Math.min(y0,y);
      x1=Math.max(x1,x);y1=Math.max(y1,y);
    }
    result.push(x1>=x0 ? {sprite,box:[x0,y0,x1-x0+1,y1-y0+1]} : null);
  }
  return result;
}
