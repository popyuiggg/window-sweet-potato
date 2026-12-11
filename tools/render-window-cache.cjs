'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');
const artwork = require('../game/room-art.json');

const game = path.resolve(__dirname, '../game');
const cache = path.join(game, 'room-art');
fs.mkdirSync(cache, { recursive: true });

for (const [name, { file, width, height }] of Object.entries(artwork)) {
  const source = PNG.sync.read(fs.readFileSync(path.join(game, 'assets', file)));
  const rows = height ?? Math.round(source.height * width / source.width);
  const resized = new PNG({ width, height: rows });

  // Sample at destination pixel centers so downscaled sprites retain hard edges.
  for (let y = 0; y < rows; y++) {
    const sourceY = Math.floor((y + 0.5) * source.height / rows);
    for (let x = 0; x < width; x++) {
      const sourceX = Math.floor((x + 0.5) * source.width / width);
      const from = (sourceY * source.width + sourceX) * 4;
      const to = (y * width + x) * 4;
      source.data.copy(resized.data, to, from, from + 4);
    }
  }

  const destination = path.join(cache, `${name}.png`);
  fs.writeFileSync(destination, PNG.sync.write(resized));
}
