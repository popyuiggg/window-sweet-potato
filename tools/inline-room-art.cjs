const fs = require('node:fs');
const path = require('node:path');

const app = path.resolve(__dirname, '../game');
const cache = path.resolve(__dirname, '../.cache/room-art');
const stylesheet = path.join(app, 'style.css');
const marker = '/* Bundled room artwork for the live local preview. */';
const source = fs.readFileSync(stylesheet, 'utf8').split(marker, 1)[0].trimEnd();
function imageParts(name, prefix) {
  const base64 = fs.readFileSync(path.join(cache, name)).toString('base64');
  return base64.match(/.{1,280000}/g).map((part, index) => `  --${prefix}-part-${index}: "${part}";`).join('\n');
}
const artwork = [
  ['pixel-room.png', 'pixel-room'], ['seasons-atlas.png', 'seasons'],
  ['large-pot-cutaway.png', 'section'], ['parcel-states.png', 'parcel'], ['foam-box-states.png', 'foam'],
  ['terracotta-pot-v2.png', 'clay-v2'], ['painted-terracotta-pot-v2.png', 'painted-v2'], ['large-terracotta-states-v2.png', 'harvest-v2'],
  ['transparent-water-basket-v2.png', 'basket-v2'],
  ['hanging-lamp-states.png', 'hanging-lamp'], ['small-pots-glazes.png', 'small-glazes'], ['small-pots-clays.png', 'small-clays'],
  ['wall-paintings-jan-jun.png', 'wall-art-early'], ['wall-paintings-jul-dec.png', 'wall-art-late'],
  ['gold-sweet-potato.png', 'gold-trophy'], ['gardening-tool-icons.png', 'gardening-tools'],
  ['drying-net-states-v3.png', 'drying-net'],
];
fs.writeFileSync(stylesheet, `${source}\n\n${marker}\n:root {\n${artwork.map(([name,prefix]) => imageParts(name,prefix)).join('\n')}\n}\n`, 'utf8');
