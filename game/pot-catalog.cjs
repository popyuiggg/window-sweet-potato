'use strict';

const smallPots = {
  clay: '素面陶盆',
  painted: '彩绘陶盆',
  celadon: '青釉盆',
  porcelain: '白瓷盆',
  indigo: '靛纹盆',
  sand: '砂纹盆',
  vermilion: '朱陶盆',
  stoneware: '灰泥盆',
  honey: '蜜釉盆',
  charcoal: '黑陶盆',
};

const potSpecs = Object.fromEntries(Object.entries(smallPots).map(([kind,name])=>[
  kind,{name,capacity:25,size:[35,25],small:true},
]));
potSpecs.harvest={name:'大陶盆',capacity:54,size:[72,48],small:false};

module.exports={potSpecs};
