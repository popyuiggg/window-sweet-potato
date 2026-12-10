'use strict';

require('./configure.cjs');
const path=require('node:path');

process.env.SWEET_POTATO_DESKTOP_DATA??=path.join(process.env.SWEET_POTATO_TRIAL_DATA_DIR,'desktop');
process.env.SWEET_POTATO_NODE_EXECUTABLE=path.resolve(__dirname,'..','..','runtime','node.exe');
require('./game/desktop/main.cjs');
