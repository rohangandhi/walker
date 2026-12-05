'use strict';
const el=id=>document.getElementById(id);
const [connect,start,stop,armed,status,report,copy]=['connect','start','stop','armed','status','log','copy'].map(el);
const probe=BeltProbe.session(()=>performance.now());
let dev,writer,notify,connected=false,connecting=false,locked=false,busy=false,seq=0,loop;
let lastPacket, startPending=false, testAttempted=false, lastPhase='', logLines=[];
const active=s=>['starting','moving','stopping'].includes(s.phase);
function log(s){
 logLines.push(s);
 if(logLines.length>45)logLines.shift();
 report.value=logLines.join('\n');
}
function render(){
 const s=probe.snapshot(),can=connected&&!!writer;
 connect.disabled=connecting||connected||locked||!navigator.bluetooth;
 start.disabled=!can||testAttempted||!armed.checked||document.hidden||!probe.canStart();
 stop.disabled=!can||!active(s);
 if(s.phase!==lastPhase){
   if(s.alert)log(s.alert);
   lastPhase=s.phase;
 }
 if(s.phase==='fault'||s.phase==='stopping'||s.phase==='verified')status.textContent=s.alert;
 else if(s.phase==='moving')status.textContent='Motion detected. About to send Stop.';
 else if(s.phase==='starting')status.textContent='Start requested. Stand beside the switch.';
 else if(can)status.textContent=probe.canStart()?'Idle verified. Ready for the empty-belt test.':'Waiting for four consecutive idle readings…';
}
function pump(heartbeat=false){
 if(!connected||!writer||busy)return;
 let kind;
 const s=probe.snapshot();
 if(probe.nextStop())kind='stop';
 else if(startPending&&s.phase==='starting'&&!document.hidden&&performance.now()-s.last<1600){kind='start';startPending=false;}
 else if(heartbeat&&s.phase!=='fault'&&s.phase!=='verified')kind='heartbeat';
 if(!kind)return;
 busy=true;
 const out=kind==='heartbeat'?PitPatStatus.heartbeat(seq++):BeltProbe.frame(kind,seq++);
 if(kind!=='heartbeat')log(kind==='start'?'Sending 1.0 km/h Start.':'Sending Stop.');
 void writer.writeValueWithResponse(out).then(()=>{
   if(kind!=='heartbeat')log(kind+' accepted over Bluetooth (not proof of belt response).');
 }).catch(e=>{
   log(kind+' write failed ('+(e?.name||'BluetoothError')+').');
   if(active(probe.snapshot())){probe.stop('Bluetooth write failed. Use the red power switch if moving.');status.textContent='Bluetooth write failed. Use the red power switch if moving.';}
 }).finally(()=>{busy=false;render();});
}
function tick(){
 probe.tick(!document.hidden);
 if(probe.snapshot().phase!=='starting')startPending=false;
 pump();
 render();
}
function onFrame(e){
 const d=PitPatStatus.decode(e.target.value);
 if(d.error)log('Rejected status: '+d.error+'.');
 else {
   const tag=d.speed.toFixed(2)+' km/h, state '+d.stateBits;
   if(tag!==lastPacket){log('Verified packet: '+tag+'.');lastPacket=tag;}
 }
 probe.observe(d);
 tick();
 if(!d.error)pump(true);
}
function onDrop(){
 connected=false;connecting=false;locked=true;startPending=false;clearInterval(loop);
 notify?.removeEventListener('characteristicvaluechanged',onFrame);
 probe.lost();render();
}
async function pair(){
 if(connected||connecting||locked)return;
 connecting=true;status.textContent='Choose PitPat-T01.';render();
 try{
   dev=await navigator.bluetooth.requestDevice({filters:[{name:'PitPat-T01'}],optionalServices:[0xffff]});
   const server=await dev.gatt.connect();
   const svc=await server.getPrimaryService(0xffff);
   writer=await svc.getCharacteristic(0xff01);
   notify=await svc.getCharacteristic(0xff02);
   if(!writer.properties.write||!notify.properties.notify)throw Error('No expected Bluetooth characteristics');
   dev.addEventListener('gattserverdisconnected',onDrop,{once:true});
   notify.addEventListener('characteristicvaluechanged',onFrame);
   await notify.startNotifications();
   if(!dev.gatt.connected||locked)throw Error('Bluetooth disconnected during setup');
   connected=true;
   log('Connected to expected Bluetooth service; test only.');
   loop=setInterval(tick,150);
 }catch(e){
   notify?.removeEventListener('characteristicvaluechanged',onFrame);
   dev?.removeEventListener('gattserverdisconnected',onDrop);
   if(dev?.gatt?.connected) dev.gatt.disconnect();
   status.textContent='Connection failed. Confirm the pad is on and other controller tabs are closed.';
   log('Connection failed ('+(e?.name||'BluetoothError')+').');
 }finally{connecting=false;render();}
}
connect.addEventListener('click',pair);
armed.addEventListener('change',render);
start.addEventListener('click',()=>{
 if(!connected||!writer||testAttempted||!probe.requestStart(armed.checked,!document.hidden))return;
 testAttempted=true;startPending=true;tick();
});
stop.addEventListener('click',()=>{startPending=false;if(probe.stop('Manual Stop requested.'))tick();});
document.addEventListener('visibilitychange',tick);
window.addEventListener('pagehide',()=>{startPending=false;if(probe.stop('Page closed. Stop requested.'))pump();});
copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(report.value);}catch{report.focus();report.select();}});
if(!navigator.bluetooth)status.textContent='Open directly in Android Chrome for Bluetooth.';
render();
