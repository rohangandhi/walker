'use strict';
const el=id=>document.getElementById(id);
const canUseBluetooth=()=>window.isSecureContext!==false&&Boolean(navigator.bluetooth);
const [connect,off,start,down,up,stop,status,speed,report,copy,hint]=['connect','disconnect','start','down','up','stop','status','speed','log','copy','start-hint'].map(el);
let dev,writer,source,clock,seq=0,session=PadControl.session(),wake,connecting=false,link=false,flight=null,generation=0,locked=false,closing=false,logs=[],lastNote='',lastRead='',lastGate='';
const activity=WalkStats.create();
let trackWalk=false;
const presets=PadControl.PRESETS.map(value=>[value,el('preset-'+value)]);
function log(s){logs.push(s);if(logs.length>60)logs.shift();report.value=logs.join('\n');}
function render(){
 const s=session.snapshot(),go=link&&!!writer,good=session.fresh();
 connect.disabled=link||connecting||locked||!canUseBluetooth();
 off.disabled=!link||s.active||!good||s.reading?.speed!==0||s.reading?.stateBits!==0;
 const gate=!canUseBluetooth()?'unavailable':!go?'not-connected':session.startGate(!document.hidden);
 const explain={
   'unavailable':'Bluetooth unavailable. Open the downloaded file in Chrome.',
   'not-connected':locked?'Use the physical switch now.':'',
   'hidden':'Keep Chrome visible.',
   'fault':'Stop isn’t confirmed. Use the physical switch.',
   'not-idle':'',
   'no-live-status':'Waiting for belt…',
   'checking-zero':'Checking zero: '+Math.min(5,s.qualified)+'/5',
   'ready':''
 };
 const detail=explain[gate];
 if(hint.textContent!==detail)hint.textContent=detail;
 hint.hidden=!detail;
 if(go&&gate!==lastGate){log('Start: '+(explain[gate]||gate));lastGate=gate;}
 start.disabled=gate!=='ready';
 const canAdjust=go&&s.phase==='walking'&&good&&!document.hidden&&s.reading?.stateBits===1&&Math.abs(s.reading.speed-s.target/1000)<=0.12000001;
 up.disabled=!canAdjust||s.target>=PadControl.MAX;
 down.disabled=!canAdjust||s.target<=PadControl.MIN;
 for(const [value,button] of presets){
   const selected=go&&['walking','adjusting'].includes(s.phase)&&s.target===value;
   button.disabled=!canAdjust||selected;
   button.setAttribute('aria-pressed',String(selected));
 }
 stop.disabled=!go;
 speed.textContent=go&&good&&s.reading?s.reading.speed.toFixed(2)+' km/h':'—';
 if(s.note&&s.note!==lastNote){log(s.note);lastNote=s.note;}
 // Presentation only: never emit commands, infer stopped from state bits, or substitute a target for a missing reading.
 const live=!!(go&&good&&s.reading),setting=go&&['starting','walking','adjusting'].includes(s.phase);
 const setText=(id,value)=>{const node=el(id);if(node.textContent!==value)node.textContent=value;};
 const alert=locked||s.phase==='fault', lost=locked||s.phase==='disconnected';
 setText('critical',alert?(s.note||'Use the physical power switch now.'):'');
 connect.hidden=!!go;off.hidden=!go;
 setText('speed-value',live?s.reading.speed.toFixed(2):'—');
 setText('requested',setting?(s.target/1000).toFixed(1)+' km/h':(go&&s.phase==='stopping'?'Stop':'—'));
 el('meter-fill').style?.setProperty('--portion',live?Math.max(0,Math.min(100,s.reading.speed*100000/PadControl.MAX))+'%':'0%');
 const badge=connecting?'Pairing…':alert?(locked?'Link lost':'Check belt'):go?(live?'Connected':'No fresh reading'):lost?'Disconnected':'Not connected';
 setText('link-badge',badge);
 if(el('link-badge').dataset)el('link-badge').dataset.mode=alert?'warn':go&&live?'live':'idle';
 if(status.dataset)status.dataset.mode=alert?'warn':'normal';
 const message=alert?s.note:go&&s.phase==='stopping'?(s.note==='Belt slowing. Waiting for zero.'?'Slowing…':s.note):
   go&&s.phase==='starting'?'Starting…':go&&s.phase==='adjusting'?'Changing speed…':
   !go?status.textContent:'';
 status.hidden=!message;
 setText('status',message);
 const stopHelp=alert?'Use the physical power switch now.':go&&s.phase==='stopping'?'Wait for zero. Use the physical switch if needed.':'Keep the physical switch within reach.';
 setText('stop-help',stopHelp);
}
function pump(heartbeat=false){
 if(!link||!writer)return;
 const now=performance.now(), s=session.snapshot();
 if(flight){
   if(s.stopUnsent&&flight.request?.kind!=='stop'){
     if(now-flight.since>=300)session.urgent('Stop is blocked by a Bluetooth write. Use the physical power switch now.');
     else session.blockedStop();
   }else if(now-flight.since>=1800&&s.active){
     session.urgent('Bluetooth write stalled; Stop is not confirmed. Use the physical power switch now.');
   }
   return;
 }
 const requested=session.next(!document.hidden);
 if(!requested&&!heartbeat)return;
 const kind=requested?.kind||'status', port=writer, owner=session;
 const packet=requested?PadControl.command(kind,seq++,requested.milli):PitPatStatus.heartbeat(seq++);
 const slot={request:requested,since:now};flight=slot;
 if(requested)log('Sending '+kind+(kind==='speed'?' '+(requested.milli/1000).toFixed(1)+' km/h':'')+'.');
 function settled(ok){
   // A write from a prior connection must never clear a new connection's slot
   // or modify its state. A timeout is not proof an in-flight write was canceled.
   if(flight!==slot||session!==owner||!link||writer!==port)return;
   flight=null;owner.writeSettled(requested||{kind:'status'},ok);
   if(!ok)log('A Bluetooth write failed.');
   pump();render();
 }
 try{
   // Dispatch synchronously after the last gate, then serialize all GATT writes.
   Promise.resolve(port.writeValueWithResponse(packet)).then(()=>settled(true),()=>settled(false));
 }catch{settled(false);}
}
function tick(){session.tick(!document.hidden);pump();render();}
function renderActivity(){
 const stats=activity.snapshot();
 for(const [id,row] of [['walk-session',stats.current],['walk-total',stats.total]]){
   const node=el(id),text=WalkStats.time(row.ms)+' · '+WalkStats.distance(row.meters);
   if(node.textContent!==text)node.textContent=text;
 }
}
function endWalk(){trackWalk=false;activity.gap();activity.flush();renderActivity();}
function onFrame(e){
 if(!link||e.target!==source)return;
 const d=PitPatStatus.decode(e.target.value);
 const good=session.observe(d);
 if(good){
   const view=d.speed.toFixed(2)+' km/h; state '+d.stateBits;
   if(lastRead!==view){lastRead=view;log('Status: '+view+'.');}
 }else if(!logs.at(-1)?.startsWith('Ignored status'))log('Ignored status: '+(d.error||'unexpected configuration')+'.');
 tick();if(good)pump(true);
 if(trackWalk){
   if(good&&!document.hidden)activity.sample(performance.now(),d.speed);
   else activity.gap();
   if(!session.snapshot().active)endWalk();
   else renderActivity();
 }
}
async function holdScreen(){
 if(!navigator.wakeLock||document.hidden||!link||wake)return;
 try{const w=await navigator.wakeLock.request('screen');if(!link){await w.release();return;}wake=w;w.addEventListener('release',()=>{if(wake===w)wake=undefined;});}catch{}
}
function onDrop(event){
 if(event?.target&&event.target!==dev)return;
 ++generation;
 const wasActive=session.snapshot().active;
 clearInterval(clock);source?.removeEventListener('characteristicvaluechanged',onFrame);
 dev?.removeEventListener('gattserverdisconnected',onDrop);
 if(wake){void wake.release().catch(()=>{});wake=undefined;}
 if(!closing)session.lost();
 link=false;flight=null;connecting=false;locked=wasActive&&!closing;writer=undefined;source=undefined;
 if(closing)status.textContent='';
 closing=false;render();if(trackWalk)endWalk();
}
async function pair(){
 if(!canUseBluetooth()||link||connecting||locked)return;
 const gen=++generation, current=()=>gen===generation;
 connecting=true;status.textContent='';render();
 session=PadControl.session();seq=0;lastNote='';lastRead='';lastGate='';
 let selected;
 try{
   selected=await navigator.bluetooth.requestDevice({filters:[{name:'PitPat-T01'}],optionalServices:[0xffff]});
   if(!current())return;
   dev=selected;selected.addEventListener('gattserverdisconnected',onDrop,{once:true});
   const server=await selected.gatt.connect();if(!current())return;
   const service=await server.getPrimaryService(0xffff);if(!current())return;
   const newWriter=await service.getCharacteristic(0xff01);if(!current())return;
   const newSource=await service.getCharacteristic(0xff02);if(!current())return;
   if(!newWriter.properties.write||!newSource.properties.notify)throw Error('Unexpected Bluetooth service');
   writer=newWriter;source=newSource;source.addEventListener('characteristicvaluechanged',onFrame);
   await source.startNotifications();if(!current())return;
   if(!selected.gatt.connected)throw Error('Disconnected');
   link=true;log('Connected. No automatic start.');clock=setInterval(tick,150);void holdScreen();
 }catch{
   if(!current())return;
   selected?.removeEventListener('gattserverdisconnected',onDrop);
   source?.removeEventListener('characteristicvaluechanged',onFrame);
   if(selected?.gatt?.connected)selected.gatt.disconnect();
   writer=undefined;source=undefined;dev=undefined;
   status.textContent='Couldn’t connect. Check power and close other treadmill tabs.';
 }finally{if(current()){connecting=false;render();}}
}
connect.addEventListener('click',pair);
off.addEventListener('click',()=>{
 if(off.disabled)return;
 closing=true;
 if(dev?.gatt?.connected)dev.gatt.disconnect();
});
start.addEventListener('click',()=>{
 if(link&&writer&&session.requestStart(!document.hidden)){activity.gap();trackWalk=true;tick();}
});
up.addEventListener('click',()=>{if(link&&session.adjust(1,!document.hidden))tick();});
down.addEventListener('click',()=>{if(link&&session.adjust(-1,!document.hidden))tick();});
for(const [value,button] of presets)button.addEventListener('click',()=>{if(link&&session.preset(value,!document.hidden))tick();});
stop.addEventListener('click',()=>{if(link&&session.stop('Stop pressed.',true))tick();});
document.addEventListener('visibilitychange',()=>{tick();if(document.hidden)activity.gap();else void holdScreen();});
window.addEventListener('pagehide',()=>{if(link&&session.stop('Page hidden or closed. Sending Stop.'))pump();activity.gap();activity.flush();});
copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(report.value);copy.textContent='Copied';}catch{report.focus();report.select();}});
if(!canUseBluetooth())status.textContent='Bluetooth unavailable. Open the downloaded file in Chrome.';
render();
renderActivity();
