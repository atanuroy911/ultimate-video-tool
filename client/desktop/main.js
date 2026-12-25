/* Independent editor client: the local UI, and the helper (helper.js) that keeps Claude and Codex ready for the selected server. */
const {app,BrowserWindow,Menu,ipcMain,shell,session,dialog}=require('electron');
const path=require('path'),fs=require('fs'),os=require('os'),crypto=require('crypto');
// The app's own folder (UVT_DEV_HOME/client when run from source). The helper uses the same one: its servers, its device name and its log live beside the app's.
// Installed on Windows it is inside the folder chosen in the installer (place.js): everything of Video Tool is in that one folder.
const place=require('./place');let at=place.places({packaged:app.isPackaged,exe:app.getPath('exe')});
const home=at.home;
// "--vt-uninstall": the uninstaller runs this before it removes the program. Everything this app put on the computer goes (docs/plans/PLAN-UNINSTALL.MD);
// Electron's own files go to a temporary folder meanwhile, so the app's folder can be removed while this runs.
if(process.argv.includes('--vt-uninstall')){app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'vt-uninstall-')));
  (async()=>{try{await require('./helper-control').stop(home);}catch{}const un=require('./uninstall');const done=un.run(un.plan(process.env,at.library?[home]:[]));
    try{fs.writeFileSync(path.join(os.tmpdir(),'video-tool-uninstall.json'),JSON.stringify(done,null,1));}catch{}app.exit(0);})();return;}
// "--selftest": the release is not published unless the packed app can load every one of its own files (0.6.25 was, with a line that did not parse, and could not start).
if(process.argv.includes('--selftest')){app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'vt-selftest-')));
  app.whenReady().then(()=>{const engine=app.isPackaged?path.join(__dirname,'engine'):path.resolve(__dirname,'../../server/desktop');let n=0;
    for(const dir of [__dirname,engine])for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.js')&&!f.startsWith('test-'))){new (require('vm').Script)(require('module').wrap(fs.readFileSync(path.join(dir,f),'utf8').replace(/^#!.*/,'')),{filename:path.join(dir,f)});n++;}
    for(const m of ['place','handover','app-setup','updates','helper-control','transport','discover','assistants','server-keys','acp-agents','uninstall','window'])require('./'+m);
    for(const m of ['engine','bootstrap','server-manager','setup-films'])require(path.join(engine,m));
    if(app.isPackaged)void require('electron-updater').autoUpdater;     // updates.js loads it at its first check: a package without it would never update again, and not say so
    if(app.isPackaged&&process.platform!=='darwin'){const bin=require('./helper-control').program({});     // the small helper program is in the package and runs
      const said=bin?require('child_process').spawnSync(bin,['--status'],{encoding:'utf8',timeout:20000,env:{...process.env,VT_HELPER_HOME:app.getPath('userData')}}).stdout:'it is missing';if(!/not running/.test(said||''))throw new Error('The helper program: '+said);}
    fs.writeFileSync(path.join(os.tmpdir(),'video-tool-selftest.txt'),`ok ${n}`);app.exit(0);
  }).catch(e=>{try{fs.writeFileSync(path.join(os.tmpdir(),'video-tool-selftest.txt'),String(e.stack||e));}catch{}app.exit(1);});return;}
if(app.isPackaged&&place.updating()){if(!process.argv.includes('--helper'))app.whenReady().then(()=>dialog.showMessageBox({type:'info',title:'Ultimate Video Tool',message:'An update is being installed.',detail:'The app opens by itself when it is done.',buttons:['OK']})).finally(()=>app.exit(0));else app.exit(0);return;}
at=place.adopt(at);app.setPath('userData',home);fs.mkdirSync(home,{recursive:true});
const helper=require('./helper-control'),helperPath=path.join(__dirname,'helper.js'),version=app.getVersion();
const ensureHelper=()=>helper.ensure({home,helperPath,version,told:log});let stopWatching=()=>{};
// "--helper" is what the start-with-the-computer entry runs: make sure the helper runs, then leave, before anything else loads (no window, no server connection).
if(process.argv.includes('--helper')){app.whenReady().then(ensureHelper).catch(()=>{}).finally(()=>app.quit());return;}
const discover=require('./discover'),assistants=require('./assistants'),keys=require('./server-keys'),acpAgents=require('./acp-agents');
const {createTransport,serverURL}=require('./transport');
const {createWindowCare,frame,showWhenReady}=require('./window');let care=null;
let win=null,chooser=null,transport=null,selected='',selectedSession=null,changing=false,setup=null;
const connectionFile=path.join(home,'connection.json'),keysFile=path.join(home,'keys.json'),portsFile=path.join(home,'page-ports.json');
const log=message=>place.addLine(path.join(home,'desktop.log'),message);
if(!app.requestSingleInstanceLock()){app.quit();process.exit(0);}
// Command line, the same thing the connect window does:  "Ultimate Video Tool.exe" --server 192.168.1.20
// (the address is all a server on the person's network needs). Works when the app is already running too: the second launch hands its arguments to the first.
function cliOptions(argv){const o={};for(let i=0;i<argv.length;i++){const m=/^--(server)(?:=(.*))?$/.exec(argv[i]);if(m)o[m[1]]=m[2]!==undefined?m[2]:argv[i+1];}return o;}
async function applyCli(argv){const o=cliOptions(argv);if(!o.server)return false;log('Command line: server '+o.server);const r=await connect(o.server);if(r&&r.needsKey)chooseServer();return true;}
app.on('second-instance',(_event,argv)=>{if(cliOptions(argv||[]).server){applyCli(argv).catch(e=>{log(e.message);dialog.showErrorBox('Could not connect',e.message);});return;}if(setup?.serving()){setup.showManager();return;}const window=win||chooser;if(window){window.show();window.focus();}});
function chooseServer(){
  if(chooser&&!chooser.isDestroyed()){chooser.show();chooser.focus();return;}
  chooser=new BrowserWindow({width:580,height:700,resizable:true,minWidth:500,minHeight:580,title:'Choose a server',icon:appIcon(),...frame(care.dark()),webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,sandbox:true}});
  chooser.setMenu(null);showWhenReady(chooser);chooser.loadFile(path.join(__dirname,'connect.html'));chooser.on('closed',()=>{chooser=null;if(!win&&!changing)app.quit();});
}
function appIcon(){const f=app.isPackaged?path.join(process.resourcesPath,'icon.png'):path.join(__dirname,'build','icon.png');return require('fs').existsSync(f)?f:undefined;}
// ---- the helper: it calls the server itself, so the app only tells it which servers to reach
async function attach(){
  if(!selected)return;
  try{await ensureHelper();await helper.request(home,'POST','/servers',{server:selected,token:keys.keyFor(keysFile,selected)});}   // the key only when the server asked for one
  catch(e){log('The helper could not be set up: '+e.message);}
}
// ---- start with the computer: the entry runs this app with --helper, which starts the helper and leaves
const launcher=process.env.APPIMAGE||app.getPath('exe'),entry=path.join(os.homedir(),'.config','autostart','video-tool-helper.desktop');
function runEntry(name){try{return require('child_process').execFileSync('reg',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','/v',name],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']});}catch{return '';}}
// Windows: read the Run entry itself. Electron's own check compares a quoted path and reported an existing entry as off (2026-11-08).
function autostartOn(){if(process.platform==='linux')return fs.existsSync(entry);if(process.platform==='win32')return runEntry('Ultimate Video Tool Helper').toLowerCase().includes(launcher.toLowerCase());return app.getLoginItemSettings({name:'Ultimate Video Tool Helper',path:launcher,args:['--helper']}).openAtLogin;}
function setAutostart(on){
  if(process.platform==='linux'){
    if(on){fs.mkdirSync(path.dirname(entry),{recursive:true});fs.writeFileSync(entry,`[Desktop Entry]\nType=Application\nName=Video Tool helper\nExec="${launcher.replace(/[%"`$\\]/g,c=>'\\'+c)}" --helper\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`);}
    else fs.rmSync(entry,{force:true});
    return;
  }
  app.setLoginItemSettings({openAtLogin:on,name:'Ultimate Video Tool Helper',path:launcher,args:['--helper']});
  const off=path.join(home,'login-item-off');          // the person's choice, kept apart from the entry: a reinstall elsewhere must not lose it
  if(on)fs.rmSync(off,{force:true});else fs.writeFileSync(off,'The person turned off starting the helper with the computer.');
}
async function helperState(){const have=await helper.status(home);return {running:!!have,...(have?have.info:{}),autostart:autostartOn(),installed:app.isPackaged};}
/** starting: the server on this computer, which is only just starting ({address, ready}). Its window opens at once and fills in when the server answers. */
async function connect(address,typedKey,starting){
  const found=starting?{url:address,needsKey:false}:await discover.probe(address);if(!found)throw new Error('No server answers at that address. Check the address, and that the server is running.');
  const target=serverURL(found.url);
  // A server asks another computer for its key by default. The key typed now, or the one kept from before; none is needed when the server does not ask.
  let key='';
  if(found.needsKey){
    key=typedKey?keys.clean(typedKey):keys.keyFor(keysFile,target);
    const verdict=key?await keys.check(target,key):'refused';
    if(verdict==='refused'&&!typedKey&&!key)return {needsKey:true,name:found.name,url:target};
    if(verdict==='refused'){if(key&&!typedKey)keys.saveKey(keysFile,target,'');return {needsKey:true,wrong:!!typedKey||!!key,name:found.name,url:target};}
    if(verdict==='unreachable')throw new Error('The server did not answer. Check that it is running.');
    keys.saveKey(keysFile,target,key);
  }
  const dist=app.isPackaged?path.join(process.resourcesPath,'studio'):path.resolve(__dirname,'../studio/dist');
  if(!fs.existsSync(path.join(dist,'index.html')))throw new Error('Build the client UI first: npm --prefix client/studio run build.');
  changing=true;
  try{
    if(win&&!win.isDestroyed()){win.destroy();win=null;}await transport?.close();
    selected=target;const partition='persist:processing-'+crypto.createHash('sha256').update(target).digest('hex').slice(0,20);
    selectedSession=session.fromPartition(partition);
    // The page keeps one address from start to start: what it remembers and its compiled code belong to that address. A new one leaves the old one's files behind, so they go.
    const pagePorts=(()=>{try{return JSON.parse(fs.readFileSync(portsFile,'utf8'))||{};}catch{return {};}})(),portBefore=Number(pagePorts[partition])||0;
    transport=await createTransport({server:target,dist,key,ready:starting?.ready,port:portBefore});
    const pagePort=Number(new URL(transport.origin).port);
    if(pagePort!==portBefore){await selectedSession.clearStorageData({storages:['serviceworkers','cachestorage','localstorage','indexdb']}).catch(()=>{});try{fs.writeFileSync(portsFile,JSON.stringify({...pagePorts,[partition]:pagePort}));}catch(e){log('Could not keep the page address: '+e.message);}}
    // O5: the HyperFrames Studio that the processing server started on this computer sits inside the editor. It forbids framing by any other page
    // (X-Frame-Options, frame-ancestors); that is lifted only for a frame on 127.0.0.1 whose parent is this app's own page.
    // A server on another computer offers its Studio through its gateway (the server's host, another port); the app sends the key there itself.
    const serverUrl=(()=>{try{return new URL(target);}catch{return null;}})();
    const isStudio=(u)=>{try{const x=new URL(String(u||''));if(x.origin===transport.origin)return false;if(/^http:\/\/127\.0\.0\.1:\d{2,5}\//.test(x.href))return true;return !!serverUrl&&x.protocol==='http:'&&x.hostname===serverUrl.hostname&&x.port!==serverUrl.port&&!/^(127\.0\.0\.1|localhost)$/.test(serverUrl.hostname);}catch{return false;}};
    const isGateway=(u)=>isStudio(u)&&!/^http:\/\/127\.0\.0\.1:/.test(String(u));
    if(key)selectedSession.webRequest.onBeforeSendHeaders((details,callback)=>{if(!isGateway(details.url))return callback({});callback({requestHeaders:{...details.requestHeaders,Authorization:'Bearer '+key}});});
    selectedSession.webRequest.onHeadersReceived((details,callback)=>{
      const own=details.resourceType==='subFrame'&&isStudio(details.url)&&details.frame&&details.frame.parent&&String(details.frame.parent.url||'').startsWith(transport.origin+'/');
      if(!own)return callback({});
      const h={};for(const [k,v] of Object.entries(details.responseHeaders||{})){const n=k.toLowerCase();if(n==='x-frame-options')continue;if(n==='content-security-policy'){const kept=v.map(x=>x.split(';').filter(d=>!/^\s*frame-ancestors\b/i.test(d)).join(';')).filter(x=>x.trim());if(kept.length)h[k]=kept;continue;}h[k]=v;}
      callback({responseHeaders:h});
    });
    // The Studio inside the editor talks only to this computer: anything it would fetch from the internet (analytics, cloud) is refused.
    selectedSession.webRequest.onBeforeRequest((details,callback)=>{
      const fromStudio=details.frame&&isStudio(details.frame.url);
      const local=/^(http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/|data:|blob:|devtools:)/.test(details.url)||isGateway(details.url);
      if(fromStudio&&!local){log('Studio request kept on this computer (refused): '+details.url.slice(0,120));return callback({cancel:true});}
      callback({});
    });
    // Inside the editor the Studio's own product buttons are hidden: Share (HeyGen's cloud: the video would leave this computer), Install the desktop
    // app, and its Export (Video Tool's Export is the one that mixes the voice and music).
    const studioTidy=`(()=>{if(window.__vtTidy)return;window.__vtTidy=1;const hide=()=>document.querySelectorAll('button,a').forEach(b=>{const t=(b.textContent||'').trim();if(t==='Share'||t==='Install the desktop app'||t==='Export'){b.style.display='none';b.setAttribute('aria-hidden','true');}});hide();new MutationObserver(hide).observe(document.documentElement,{childList:true,subtree:true});const ask=()=>window.parent.postMessage({vt:'studio-ask'},'*');const isAsk=n=>{for(let i=0;n&&i<5;i++,n=n.parentElement){const t=(n.textContent||'').trim();if(t.length<60&&/^[^A-Za-z]*(Ask agent about this element|Describe a change to the agent)/.test(t))return true;}return false;};['pointerdown','mousedown','click'].forEach(k=>document.addEventListener(k,e=>{if(isAsk(e.target)){e.preventDefault();e.stopImmediatePropagation();if(k==='click')ask();}},true));document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopImmediatePropagation();ask();}},true);})();`; /* O6: the Studio's own agent box opens the docked Claude Code instead */
    const tidyFrames=(contents)=>contents.on('did-frame-finish-load',(_e,isMain,pid,rid)=>{if(isMain)return;try{const f=require('electron').webFrameMain.fromId(pid,rid);if(f&&isStudio(f.url)&&f.parent&&String(f.parent.url||'').startsWith(transport.origin+'/'))f.executeJavaScript(studioTidy).catch(()=>{});}catch{}});
    await selectedSession.cookies.set({url:transport.origin,name:'uvt_local_session',value:transport.secret,httpOnly:true,sameSite:'strict',path:'/'});
    win=new BrowserWindow({...care.options(),title:'Ultimate Video Tool',icon:appIcon(),webPreferences:{partition,preload:path.join(__dirname,'main-preload.js'),contextIsolation:true,sandbox:true,additionalArguments:[...(care.material()?['--vt-material']:[]),...(starting?['--vt-starting']:[])]}});
    win.setMenuBarVisibility(false);care.care(win,{appMenu});
    changing=false;const current=win;current.on('closed',()=>{if(win===current)win=null;});setup?.guard(current);tidyFrames(current.webContents);
    current.webContents.setWindowOpenHandler(({url})=>{if(isStudio(url)&&/\/(\?vt_ticket=[\w-]+)?#project\/(studio(-(9x16|1x1|16x9))?|[\w-]+)$/.test(url))return {action:'allow',overrideBrowserWindowOptions:{width:1560,height:980,title:'HyperFrames Studio',autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}}};/* O2: the HyperFrames Studio the server started on this computer opens as an app window */if(/^https?:/.test(url)&&!url.startsWith(transport.origin+'/'))shell.openExternal(url);return {action:'deny'};});
    current.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==transport.origin){event.preventDefault();if(/^https?:/.test(url))shell.openExternal(url);}});
    selectedSession.setPermissionRequestHandler((contents,permission,callback)=>callback(contents===current.webContents&&contents.getURL().startsWith(transport.origin+'/')&&['media','audioCapture','fullscreen','clipboard-sanitized-write'].includes(permission)));
    const shown=current.loadURL(transport.origin+'/');
    if(starting){shown.catch(()=>{});selected=await starting.ready;if(win!==current)return;}else await shown;
    fs.writeFileSync(connectionFile,JSON.stringify({server:selected}));if(chooser&&!chooser.isDestroyed())chooser.close();
    await attach();buildMenu();log('Client UI is local; processing server: '+selected);
  }finally{changing=false;}
}
// The window has no menu row. Its bar has one button that opens this menu; the keys (Ctrl+N, F11, copy and paste) come from the application menu, which stays unseen.
function appMenu(){return [{label:'New video',accelerator:'CmdOrCtrl+N',click:()=>win?.webContents.send('vt-window:go','/new')},{type:'separator'},
  {label:'Switch server…',click:chooseServer},{label:'What this computer does…',click:()=>setup?.change()},{type:'separator'},
  ...(at.library?[{label:'Show the Video Tool folder',click:()=>shell.openPath(at.library)}]:[]),{label:'Logs',submenu:[{label:'App log',click:()=>shell.openPath(path.join(home,'desktop.log'))},{label:'Helper log',click:()=>shell.openPath(path.join(home,'helper.log'))}]},
  {label:'Check for updates…',click:checkUpdatesFromMenu},{type:'separator'},{role:'togglefullscreen',label:'Full screen'},{role:'quit',label:'Quit'}];}
function buildMenu(){Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'File',submenu:appMenu()},{role:'editMenu'},{label:'View',submenu:[{role:'reload'},...(app.isPackaged?[]:[{role:'forceReload'},{role:'toggleDevTools'}])]}]));}
// only the app's own window may use these
const fromApp=event=>!!win&&!win.isDestroyed()&&event.sender===win.webContents;
const onlyApp=handler=>async(event,...args)=>{if(!fromApp(event))throw new Error('Only the app window can use the helper.');return handler(...args);};
const stopped=async()=>{for(let i=0;i<25&&await helper.status(home);i++)await new Promise(r=>setTimeout(r,120));};
// ---- updates from the GitHub releases (updates.js): checked after start and every few hours, downloaded in the background, installed on "Restart to update" or quit
const updates=require('./updates').createUpdates({app,log,channel:'latest',notify:s=>{if(win&&!win.isDestroyed())win.webContents.send('vt-updates',s);setup?.notify(s);},prepare:async next=>{
  if(setup&&!await setup.readyToUpdate(next))return false;
  try{agents?.closeAll();}catch{}
  await helper.stop(home).catch(()=>{});                    // it runs from the program's own files
  fs.writeFileSync(attemptFile,JSON.stringify({from:version,to:next}));return true;}});
// the version that was to be installed, written before the app closes: when the old one starts instead, the person is told and can try again
const attemptFile=path.join(home,'update-attempt.json');
async function lastUpdate(){let a=null;try{a=JSON.parse(fs.readFileSync(attemptFile,'utf8'));}catch{return;}
  fs.rmSync(attemptFile,{force:true});if(a.from!==version||a.to===version)return;
  log(`The update to ${a.to} was not installed.`);
  const r=await dialog.showMessageBox({type:'warning',title:'Ultimate Video Tool',message:`Version ${a.to} was not installed.`,detail:'This version still works, and your videos are untouched. Another program was using the app\'s files. Close other programs that use Video Tool, such as Claude Code, and try again.',buttons:['Try again','Later'],defaultId:0,cancelId:1});
  if(r.response!==0)return;
  await updates.check();for(let i=0;i<600&&updates.state().status==='downloading';i++)await new Promise(done=>setTimeout(done,1000));
  updates.install();}
async function checkUpdatesFromMenu(){const s=await updates.check();const opts={type:'info',buttons:['OK'],title:'Updates'};
  if(s.status==='ready'){const r=await dialog.showMessageBox({...opts,buttons:['Restart to update','Later'],message:`Version ${s.next} is ready.`,detail:'It installs when the app restarts.'});if(r.response===0)updates.install();return;}
  dialog.showMessageBox({...opts,message:s.status==='downloading'?`Version ${s.next} is downloading (${s.percent} %).`:s.status==='current'?`Ultimate Video Tool ${s.version} is the newest version.`:s.status==='off'?s.message:(s.message||'Checking…')});}
ipcMain.handle('updates-state',onlyApp(()=>updates.state()));
ipcMain.handle('updates-check',onlyApp(()=>updates.check()));
ipcMain.handle('updates-install',onlyApp(()=>updates.install()));
ipcMain.handle('find-servers',()=>discover.find(2000));
ipcMain.handle('connect',async(_event,address,key)=>{try{const r=await connect(address,key);return r&&r.needsKey?r:{ok:true};}catch(e){return {error:e.message};}});
ipcMain.on('use-this-computer',async()=>{for(const port of [8790,8765,8791,8792]){const found=await discover.probe(`http://127.0.0.1:${port}`,1000);if(found){await connect(found.url);return;}}dialog.showMessageBox(chooser,{type:'info',title:'No server on this computer',message:'Ultimate Video Tool Server isn\'t running on this computer.',detail:'Open it (or install it) on this computer, then choose This computer again. Or choose a server on your network.',buttons:['OK']});});
ipcMain.handle('choose-processing-server',()=>chooseServer());
ipcMain.handle('assistants-status',()=>assistants.status());
ipcMain.handle('assistants-connect',(event,id,remote)=>{if(!win||event.sender!==win.webContents||!remote||!String(remote.url||'').startsWith(selected+'/'))throw new Error('That is not the selected processing server.');return assistants.connect(id,remote,{command:process.execPath,args:[path.join(__dirname,'mcp-bridge.js').replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep)]});});
// ---- Claude Code and Codex in the Assistant pane, over ACP (acp-agents.js). The window gets events, never a path or a key.
let agents=null;
const getAgents=()=>agents||(agents=acpAgents.createAgents({home,version,log,
  emit:(conversationId,event)=>{if(win&&!win.isDestroyed())win.webContents.send('vt-agent:event',{conversationId,event});},
  getServer:()=>selected,getKey:server=>keys.keyFor(keysFile,server),
  bridge:path.join(__dirname,'mcp-bridge.js').replace(/app\.asar([\\/])/,'app.asar.unpacked$1'),
  fake:(!app.isPackaged&&process.env.VT_ACP_FAKE)||''}));
ipcMain.handle('vt-agent:status',onlyApp(kind=>getAgents().status(kind)));
ipcMain.handle('vt-agent:open',onlyApp((kind,projectId,o)=>getAgents().open(kind,projectId,{resume:o&&o.resume,model:o&&o.model,title:o&&typeof o.title==='string'?o.title.slice(0,120):undefined})));
ipcMain.handle('vt-agent:send',onlyApp((id,text,refs,images)=>getAgents().send(id,text,refs,images)));
ipcMain.handle('vt-agent:stop',onlyApp(id=>getAgents().stop(id)));
ipcMain.handle('vt-agent:permission',onlyApp((id,requestId,choice)=>getAgents().permission(id,requestId,choice)));
ipcMain.handle('vt-agent:list',onlyApp(projectId=>getAgents().list(projectId)));
ipcMain.handle('vt-agent:open-in-code',onlyApp(projectId=>getAgents().openInCode(projectId)));
ipcMain.handle('vt-agent:signin',onlyApp(kind=>getAgents().signIn(kind)));
ipcMain.handle('helper-status',onlyApp(helperState));
ipcMain.handle('helper-start',onlyApp(async()=>{await ensureHelper();return helperState();}));
ipcMain.handle('helper-stop',onlyApp(async()=>{await helper.request(home,'POST','/stop',{}).catch(()=>{});await stopped();return helperState();}));
ipcMain.handle('helper-refresh',onlyApp(async()=>{await helper.request(home,'POST','/refresh',{});return helperState();}));
ipcMain.handle('helper-remove-server',onlyApp(async address=>{await helper.request(home,'DELETE','/servers',{server:String(address)});return helperState();}));
ipcMain.handle('helper-autostart',onlyApp(async on=>{setAutostart(!!on);return helperState();}));
app.whenReady().then(async()=>{
  if(process.platform==='win32')app.setAppUserModelId('app.videotool.studio');     // the name and icon on its notifications
  care=createWindowCare({home,log});buildMenu();
  stopWatching=helper.watch({home,helperPath,version},log);
  updates.start();lastUpdate().catch(e=>log(e.message));
  const decided=path.join(home,'login-item-decided');      // an installed app starts its helper with the computer unless the person turns that off (Settings)
  // installed again in another folder (C: to E:, 2026-11-08): the entry still started the old, removed program. Point it at this one.
  if(app.isPackaged&&fs.existsSync(decided)&&!fs.existsSync(path.join(home,'login-item-off'))&&!autostartOn()){try{setAutostart(true);log('The helper start-with-computer entry now points at this copy of the app.');}catch(e){log('Could not update the start-with-computer entry: '+e.message);}}
  if(app.isPackaged&&!fs.existsSync(decided)){try{setAutostart(true);fs.writeFileSync(decided,'The helper starts with the computer by default; the person can turn it off in Settings.');log('The helper will start with this computer.');}catch(e){log('Could not set the helper to start with the computer: '+e.message);}}
  setup=require('./app-setup').createAppSetup({home,engineHome:at.engineHome,folder:at.library?path.dirname(at.library):'',log,connect,chooseServer,closeEditor:()=>{if(win&&!win.isDestroyed())win.destroy();win=null;},updates,hasEditor:()=>!!(win||chooser)});
  try{if(await applyCli(process.argv))return;}catch(e){log(e.message);dialog.showErrorBox('Could not connect',e.message);}
  const role=setup.role();                             // one app, three jobs (app-setup.js): asked once, on the first start
  if(role==='server'){await setup.serve();return;}
  if(role==='all'){try{await setup.local();}catch(e){log(e.stack||e.message);}return;}     // a failed install stays on screen with Try again
  if(!role){setup.ask();return;}
  let saved='';try{saved=JSON.parse(fs.readFileSync(connectionFile,'utf8')).server;}catch{}
  if(saved&&saved!=='here'){try{const r=await connect(saved);if(!(r&&r.needsKey))return;log('The saved server now asks for its key.');}catch(e){log(e.message);}}
  chooseServer();
}).catch(e=>{log(e.stack||e);dialog.showErrorBox('Client could not start',e.message);app.quit();});
app.on('before-quit',()=>{stopWatching();transport?.close();agents?.closeAll();setup?.stop();});     // the helper is not stopped: it keeps Claude and Codex ready when the window is closed
process.once('exit',()=>{try{agents?.closeAll();}catch{}});
app.on('window-all-closed',()=>{if(!changing&&!setup?.serving())app.quit();});
