'use strict';

const path = require('node:path');

process.env.SWEET_POTATO_NODE_EXECUTABLE = path.join(process.resourcesPath, 'runtime', 'node');
require('./game/desktop/main.cjs');
