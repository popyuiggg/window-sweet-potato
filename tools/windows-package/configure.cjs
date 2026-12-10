'use strict';

const os=require('node:os');
const path=require('node:path');

const localAppData=process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local');
process.env.SWEET_POTATO_TRIAL_DATA_DIR??=path.join(localAppData,'SweetPotatoTrial');
