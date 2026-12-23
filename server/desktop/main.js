/* The server-only edition: the engine (engine.js) and its own control window. Retired 2026-12-24: the one app (client/desktop) does the same when
 * this computer is set up to make videos for others, and takes this one's folder over (client/desktop/handover.js). This is its last version. */
const {app}=require('electron'),path=require('path'),fs=require('fs');
const {createEngine}=require('./engine'),{createServerManager}=require('./server-manager');
app.setName('Ultimate Video Tool Server');app.setPath('userData',(!app.isPackaged&&process.env.UVT_DEV_HOME)?path.join(process.env.UVT_DEV_HOME,'server'):path.join(app.getPath('appData'),'Ultimate Video Tool Server'));
const home=app.getPath('userData');fs.mkdirSync(home,{recursive:true});const logFile=path.join(home,'desktop.log');
const log=line=>fs.appendFileSync(logFile,`[${new Date().toISOString()}] ${line}\n`);
let manager;
// updates from the GitHub releases (updates.js): the server edition reads server.yml
const updates=require('./updates').createUpdates({app,log,channel:'server',notify:s=>manager?.progress({update:s.status})});
if(!app.requestSingleInstanceLock()){app.quit();process.exit(0);}app.on('second-instance',()=>manager?.show());
const engine=createEngine({home,source:app.isPackaged?path.join(process.resourcesPath,'app-src'):path.resolve(__dirname,'..'),version:app.getVersion(),host:'0.0.0.0',
  log,progress:value=>manager?.progress(value),onReady:()=>manager?.ready()});
app.whenReady().then(async()=>{updates.start();manager=createServerManager({updates,last:true,url:engine.url,start:engine.start,stop:engine.stop,cancelSetup:engine.cancel,readLog:async()=>(await fs.promises.readFile(logFile,'utf8').catch(()=>'' )).slice(-2000000)});const marker=path.join(home,'server-manager-initialized.json');if(!process.env.UVT_DEV_HOME&&!fs.existsSync(marker)){manager.enableAutoStart();fs.writeFileSync(marker,'{}');}try{await manager.start();}catch(e){log(e.stack||e);manager.progress({error:true,step:e.message});}});
app.on('before-quit',()=>engine.stopNow());app.on('window-all-closed',()=>{});app.on('activate',()=>manager?.show());
