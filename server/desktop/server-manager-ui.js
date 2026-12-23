const api=window.serverManager;
const $=id=>document.getElementById(id);
let pending=false,refreshing=false,current=null,asked=false;
function showError(message){$('error').textContent=message;$('error').hidden=!message;}
function overview(){$('engine-screen').hidden=true;$('log-screen').hidden=true;$('overview').hidden=false;}
async function refresh(){
  if(refreshing)return;refreshing=true;
  try{current=await api.state();const running=current.running;
    $('computer').textContent=current.computer;$('last').hidden=!current.last;
    $('status').textContent=current.operation? current.operation+'…' : (running?'Running':'Stopped');$('status').classList.toggle('on',running&&!current.operation);if($('dot'))$('dot').classList.toggle('on',running&&!current.operation);
    $('description').textContent=running?'Ready to make videos.':'Start it to make videos. Connected computers reconnect by themselves.';
    const lan=(current.addresses||[]).filter(a=>!/\/\/(127\.|localhost|\[::1\])/.test(a)).map(a=>a.replace(/^https?:\/\//,''));$('address').textContent=!running?'Start the server to see its address.':lan.length?lan.join('\n'):'Other computers can\'t reach it yet. Check that this computer is on your network.';
    for(const id of ['workspace','copy','copy-key','stop','restart'])$(id).disabled=pending||!!current.operation||!running;
    $('trust').checked=!!current.trust;$('trust').disabled=pending||!running;if(current.trust)$('trust-confirm').hidden=true;
    $('trust-note').textContent=current.trust?'On. Anyone on this network can use this server.':'Off. Recommended.';
    const many=!!(running&&current.gpu&&current.gpu.cards>=2);$('gpu-card').hidden=!many;
    if(many){$('gpu-text').textContent=current.gpu.needs_choice?'Choose which cards Video Tool may use. Until then it uses one.':'Video Tool uses '+(current.gpu.allowed.join(', ')||'no card, only the processor')+'.';$('gpu-choose').disabled=pending||!!current.operation;
      if(current.askGpu&&!asked){asked=true;act('gpu-settings');}}
    $('start').hidden=running;$('stop').hidden=!running;$('restart').hidden=!running;$('start').disabled=pending||!!current.operation;
    $('autostart').checked=current.autostart;$('autostart').disabled=pending;
    const u=current.update||{status:'off',message:''};                 // a newer server from the releases (updates.js)
    $('update-note').textContent=u.status==='ready'?`Version ${u.next} is ready. It installs when the server restarts.`:u.status==='downloading'?`Downloading version ${u.next}… ${u.percent||0} %`:u.status==='current'?`Version ${u.version} is the newest.`:u.status==='checking'?'Checking…':u.status==='error'?u.message:u.status==='off'?(u.message||'Off.'):`Version ${u.version}. Checked by itself every few hours.`;
    $('update-act').textContent=u.status==='ready'?'Restart to update':'Check now';$('update-act').disabled=pending||u.status==='off'||u.status==='checking'||u.status==='downloading';
    $('tray-note').textContent=current.tray?'Closing this window keeps the server running in the tray.':'Keep this window open while you use the server.';
    $('progress').textContent=current.progress?.error?current.progress.step||'':current.operation?current.progress?.step||'':'';
    const inSetup=window.SetupView?window.SetupView.render(current.progress&&current.progress.setup,document):false;
    if(current.error&&!inSetup)showError(current.error);
    if(!$('engine-screen').hidden){if(!running)overview();else {const url=current.url+'/manage?embedded=1';if(!$('engine-frame').src.startsWith(url))$('engine-frame').src=url;}}
  }catch(e){showError(e.message);}finally{refreshing=false;}
}
async function act(action){
  if(pending)return;pending=true;showError('');
  for(const b of document.querySelectorAll('button'))if(!String(b.id).startsWith('setup-'))b.disabled=true;
  try{const result=await api.act(action);
    if(action==='engine-settings'||action==='gpu-settings'){$('engine-frame').src=result.url;$('overview').hidden=true;$('log-screen').hidden=true;$('engine-screen').hidden=false;}
    if(action==='open-log'){const first=$('log-screen').hidden;showLog(result.log||'',first);$('overview').hidden=true;$('engine-screen').hidden=true;$('log-screen').hidden=false;}}
  catch(e){showError(e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''));}
  finally{pending=false;for(const b of document.querySelectorAll('button'))b.disabled=false;await refresh();}
}
for(const [id,action] of Object.entries({workspace:'engine-settings','gpu-choose':'gpu-settings',start:'start',stop:'stop',restart:'restart',copy:'copy-address','copy-key':'copy-key','trust-yes':'trust-on',log:'open-log',quit:'quit',successor:'successor'}))$(id).onclick=()=>act(action);
$('trust').onchange=()=>{if($('trust').checked){$('trust-confirm').hidden=false;$('trust').checked=false;}else act('trust-off');};
$('trust-no').onclick=()=>{$('trust-confirm').hidden=true;};
$('refresh').onclick=refresh;
$('update-act').onclick=()=>act($('update-act').textContent==='Restart to update'?'update-install':'update-check');
$('autostart').onchange=()=>act($('autostart').checked?'autostart-on':'autostart-off');
$('engine-back').onclick=overview;
if($('setup-more')){
  $('setup-stop').onclick=()=>api.act('setup-cancel').catch(e=>showError(e.message));
  $('setup-again').onclick=()=>act('start');
  $('setup-more').onclick=()=>{const open=$('setup-details').hidden;$('setup-details').hidden=!open;$('setup-more').setAttribute('aria-expanded',String(open));$('setup-more').textContent=open?'Hide details':'Show details';};
  $('setup-report').onclick=async()=>{try{await api.act('setup-report');$('setup-report').textContent='Copied';setTimeout(()=>{$('setup-report').textContent='Copy report';},1500);}catch(e){showError(e.message);}};
}$('log-back').onclick=overview;

// The log screen: Important (no routine requests, installs folded), Problems, Everything; search; the newest at the bottom, older on request; live while open.
const LOG_STEP=300;let logEntries=[],logView='important',logLimit=LOG_STEP,logRaw='';
function drawLog(scrollToEnd){
  const lv=window.LogView;if(!lv){$('log-content').textContent=logRaw||'No log entries yet.';return;}
  const sel=lv.renderLog($('log-content'),logEntries,{view:logView,query:($('log-search').value||'').trim(),limit:logLimit,step:LOG_STEP,scrollToEnd,onMore:()=>{logLimit+=LOG_STEP;drawLog(false);}});
  const n=$('log-problem-count');n.hidden=!sel.problems;n.textContent=String(sel.problems);
  $('log-note').textContent=logView==='important'&&sel.hiddenRequests?`${sel.hiddenRequests} routine requests are hidden. Choose Everything to see them.`:'';
}
function showLog(raw,first){logRaw=raw;logEntries=window.LogView?window.LogView.parseLog(raw):[];if(first)logLimit=LOG_STEP;drawLog(first);}
function setView(v){logView=v;logLimit=LOG_STEP;for(const [id,name] of [['log-important','important'],['log-problems','problems'],['log-everything','everything']]){const b=$(id);if(!b)continue;b.classList.toggle('on',name===v);b.setAttribute&&b.setAttribute('aria-selected',String(name===v));}drawLog(true);}
if($('log-important')){$('log-important').onclick=()=>setView('important');$('log-problems').onclick=()=>setView('problems');$('log-everything').onclick=()=>setView('everything');
  $('log-search').oninput=()=>{logLimit=LOG_STEP;drawLog(true);};
  $('log-copy').onclick=async()=>{try{await navigator.clipboard.writeText(logRaw);$('log-copy').textContent='Copied';setTimeout(()=>{$('log-copy').textContent='Copy';},1500);}catch{}};}
setInterval(async()=>{if($('log-screen').hidden||pending)return;try{const r=await api.act('open-log');if((r.log||'')!==logRaw)showLog(r.log||'',false);}catch{}},3000);
api.onProgress(value=>{if(value.engines){act('engine-settings');return;}if(value.gpu){act('gpu-settings');return;}if(value.setup&&window.SetupView){window.SetupView.render(value.setup,document);return;}if(value.step)$('progress').textContent=value.step;refresh();});
refresh();setInterval(refresh,4000);
