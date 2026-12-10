const path = require('node:path');
const esbuild = require('esbuild');

const app = path.resolve(__dirname, '../game');
esbuild.build({
  entryPoints: [path.join(app, 'graphics/pixel-source.js')],
  outfile: path.join(app, 'pixel.js'),
  bundle: true,
  platform: 'browser',
  loader: { '.png': 'dataurl' },
  format: 'esm',
  target: 'chrome120',
  minify: true,
  legalComments: 'eof',
  banner: { js: '/* Built from graphics/pixel-source.js and graphics/window-scene.js. */' },
}).catch(error => { console.error(error); process.exitCode = 1; });
